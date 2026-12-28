import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { decrypt, decryptOpt } from "@/lib/crypto";
import { ctx } from "@/lib/data";
import { appUrl } from "@/lib/env";
import { formatTaskKey } from "@/lib/key-format";
import { plainText } from "@/components/mentions/format";
import type { ActivityEvent } from "@/lib/activity";
import { anyActiveHook, dispatch, emitEvent, later } from "./emit";

/*
 * Builds webhook event data from app events. Privacy: data carries the task key,
 * title, status, priority, size, due date, cadence, URL, project (id, key, name)
 * and people (id, name; never email). Task notes (`task.notes`) and comment text
 * (`comment.body`) are stripped by emit.ts unless the webhook opted into content.
 */

const safe = (v: string | null, c: string) => {
  try {
    return decryptOpt(v, c);
  } catch {
    return null;
  }
};

type TaskSnap = { projectId: string | null; task: Record<string, unknown> };

async function taskSnaps(ids: string[]): Promise<Map<string, TaskSnap>> {
  const out = new Map<string, TaskSnap>();
  if (!ids.length) return out;
  const rows = await db
    .select({ t: schema.tasks, projectKey: schema.projects.key, projectName: schema.projects.name, assigneeName: schema.users.name })
    .from(schema.tasks)
    .leftJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
    .leftJoin(schema.users, eq(schema.users.id, schema.tasks.assigneeId))
    .where(inArray(schema.tasks.id, ids));
  for (const r of rows) {
    const t = r.t;
    const key = formatTaskKey(t.projectId ? r.projectKey : null, t.number);
    out.set(t.id, {
      projectId: t.projectId,
      task: {
        id: t.id,
        key,
        title: safe(t.title, ctx.taskTitle(t.id)) ?? "",
        notes: safe(t.notes, ctx.taskNotes(t.id)),
        status: t.status,
        priority: t.priority,
        cadence: t.cadence,
        size: t.size,
        due_date: t.dueDate,
        assignee: t.assigneeId ? { id: t.assigneeId, name: r.assigneeName } : null,
        project:
          t.projectId && r.projectName
            ? { id: t.projectId, key: r.projectKey, name: safe(r.projectName, ctx.projectName(t.projectId)) }
            : null,
        url: `${appUrl()}/t/${encodeURIComponent(key)}`,
        created_at: t.createdAt.toISOString(),
        updated_at: t.updatedAt.toISOString(),
      },
    });
  }
  return out;
}

async function actorOf(id: string | null) {
  if (!id) return null;
  const [u] = await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(eq(schema.users.id, id));
  return u ?? null;
}

const FIELD: Partial<Record<ActivityEvent["kind"], string>> = {
  priority: "priority",
  due: "due_date",
  title: "title",
  size: "size",
  type: "type",
  points: "points",
  estimate: "estimate_minutes",
  remaining: "remaining_minutes",
  parent: "parent",
  goal: "goal",
  cycle: "cycle",
  release: "release",
  field: "custom_field",
  moved: "board_column",
  label_added: "labels",
  label_removed: "labels",
};

function eventsFor(e: ActivityEvent): [string, Record<string, unknown>][] {
  const d = e.data;
  switch (e.kind) {
    case "created":
      return [["task.created", {}]];
    case "status": {
      const changes = { status: { from: d.from ?? null, to: d.to ?? null } };
      return [
        ["task.status_changed", { changes }],
        ["task.updated", { changes }],
      ];
    }
    case "assignee": {
      const changes = { assignee: { from: d.from ?? null, to: d.to ?? null } };
      return [...(d.to ? ([["task.assigned", { changes }]] as [string, Record<string, unknown>][]) : []), ["task.updated", { changes }]];
    }
    case "notes":
      return [["task.updated", { changes: { notes: { changed: true } } }]];
    case "label_added":
      return [["task.updated", { changes: { labels: { added: d.name ?? null } } }]];
    case "label_removed":
      return [["task.updated", { changes: { labels: { removed: d.name ?? null } } }]];
    case "comment":
      return d.action === "edit" ? [] : [["comment.created", {}]];
    default: {
      const field = FIELD[e.kind];
      return field ? [["task.updated", { changes: { [field]: { from: d.from ?? null, to: d.to ?? null } } }]] : [];
    }
  }
}

async function commentData(commentId: unknown) {
  if (typeof commentId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(commentId)) return null;
  const [c] = await db
    .select({ id: schema.taskComments.id, body: schema.taskComments.body, authorId: schema.taskComments.authorId, createdAt: schema.taskComments.createdAt })
    .from(schema.taskComments)
    .where(eq(schema.taskComments.id, commentId));
  if (!c) return null;
  let body = "";
  try {
    body = plainText(decrypt(c.body, `comment:${c.id}:body`));
  } catch {}
  return { id: c.id, author: await actorOf(c.authorId), body, created_at: c.createdAt.toISOString() };
}

/** Called by recordActivity for every activity row. Fire-and-forget; all work happens after the response. */
export function emitActivityWebhooks(event: ActivityEvent): void {
  const list = eventsFor(event);
  if (!list.length) return;
  later(async () => {
    if (!(await anyActiveHook())) return;
    const snap = (await taskSnaps([event.taskId])).get(event.taskId);
    if (!snap) return;
    const actor = await actorOf(event.actorId);
    const comment = event.kind === "comment" ? await commentData(event.data.commentId) : null;
    if (event.kind === "comment" && !comment) return;
    for (const [name, extra] of list) {
      await dispatch(name, { task: snap.task, ...(comment ? { comment } : {}), actor, ...extra }, snap.projectId, event.createdAt);
    }
  });
}

/** `task.deleted`: call BEFORE deleting (the snapshot is taken now, delivery happens after the response). */
export async function emitTasksDeleted(taskIds: string[], actorId: string | null): Promise<void> {
  try {
    if (!taskIds.length || !(await anyActiveHook())) return;
    const [snaps, actor] = await Promise.all([taskSnaps(taskIds), actorOf(actorId)]);
    for (const snap of snaps.values()) emitEvent("task.deleted", { task: snap.task, actor }, { projectId: snap.projectId });
  } catch (err) {
    console.error("[webhooks] task.deleted snapshot failed", err instanceof Error ? err.message : err);
  }
}

/** `project.created`. Fire-and-forget. */
export function emitProjectCreated(projectId: string, actorId: string | null): void {
  later(async () => {
    if (!(await anyActiveHook())) return;
    const [p] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId));
    if (!p) return;
    const project = {
      id: p.id,
      key: p.key,
      name: safe(p.name, ctx.projectName(p.id)),
      status: p.status,
      start_date: p.startDate,
      target_date: p.targetDate,
      url: `${appUrl()}/projects/${p.id}`,
      created_at: p.createdAt.toISOString(),
    };
    await dispatch("project.created", { project, actor: await actorOf(actorId) }, p.id);
  });
}
