import "server-only";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { appUrl } from "@/lib/env";
import type { ProjectView, TaskView } from "@/lib/data";
import type { CommentView } from "@/app/actions/comments";
import { parseMentionIds, plainText } from "@/components/mentions/format";

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
export const taskUrl = (key: string) => `${appUrl()}/t/${encodeURIComponent(key)}`;

/** Label id → name (labels are workspace-wide; names are encrypted). */
export async function labelNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db.select().from(schema.labels).where(inArray(schema.labels.id, unique));
  return new Map(
    rows.map((r) => {
      let name = "";
      try {
        name = decrypt(r.name, `label:${r.id}:name`);
      } catch {}
      return [r.id, name];
    }),
  );
}

export function serializeTask(t: TaskView, labels: Map<string, string>) {
  return {
    id: t.id,
    key: t.key,
    number: t.number,
    title: t.title,
    notes: t.notes,
    status: t.status,
    priority: t.priority,
    cadence: t.cadence,
    paused: t.paused,
    due_date: t.dueDate,
    size: t.size,
    type: t.type,
    points: t.points,
    estimate_hours: t.estimateMinutes === null ? null : Math.round((t.estimateMinutes / 60) * 100) / 100,
    remaining_hours: t.remainingMinutes === null ? null : Math.round((t.remainingMinutes / 60) * 100) / 100,
    parent_id: t.parentId,
    release_id: t.releaseId,
    project: t.projectId ? { id: t.projectId, key: t.key.slice(0, t.key.lastIndexOf("-")), name: t.projectName } : null,
    assignee: t.assigneeId ? { id: t.assigneeId, name: t.assigneeName } : null,
    created_by_id: t.createdById,
    labels: t.labelIds.map((id) => ({ id, name: labels.get(id) ?? "" })),
    completed_at: iso(t.completedAt),
    created_at: iso(t.createdAt),
    updated_at: iso(t.updatedAt),
    url: taskUrl(t.key),
  };
}

export async function serializeTasks(tasks: TaskView[]) {
  const labels = await labelNames(tasks.flatMap((t) => t.labelIds));
  return tasks.map((t) => serializeTask(t, labels));
}

export function serializeProject(p: ProjectView) {
  return {
    id: p.id,
    key: p.key,
    name: p.name,
    description: p.description,
    color: p.color,
    status: p.status,
    owner_id: p.ownerId,
    member_ids: p.memberIds,
    start_date: p.startDate,
    target_date: p.targetDate,
    task_count: p.taskCount,
    done_count: p.doneCount,
    can_manage: p.canManage,
    created_at: iso(p.createdAt),
  };
}

export function serializeComment(c: CommentView, taskId: string) {
  return {
    id: c.id,
    task_id: taskId,
    author: c.authorId ? { id: c.authorId, name: c.authorName } : null,
    /** Plain text; mentions appear as "@Name". */
    body: plainText(c.body),
    /** Stored form, with `@[Name](userId)` mention tokens. */
    body_raw: c.body,
    mentions: parseMentionIds(c.body),
    created_at: iso(c.createdAt),
    edited_at: iso(c.editedAt),
  };
}

export type ApiUser = { id: string; name: string; email: string };
