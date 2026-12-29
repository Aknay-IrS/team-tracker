"use server";

import { checkStatusChange } from "@/lib/workflow";
import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { decrypt } from "@/lib/crypto";
import { canAccessProject, canAccessTask, canManageProject, listTasks } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import type { TaskStatus } from "@/lib/db/schema";
import type { ActionResult } from "./work";

/* ─── Shared types (exported as types only: "use server" files export async functions) ─── */

export type LabelOption = { id: string; name: string; color: string };

export type BoardStatus = { id: string; name: string; category: TaskStatus; position: number; onTaskboard: boolean };

export type TaskMeta = {
  /** Checklist progress, null when the task has no checklist. */
  checklist: { done: number; total: number } | null;
  /** Number of tasks this one waits on that are not done yet. */
  waiting: number;
};

export type TaskMetaResult = {
  ok: true;
  labels: LabelOption[];
  meta: Record<string, TaskMeta>;
};

export type BoardData = {
  ok: true;
  statuses: BoardStatus[];
  labels: LabelOption[];
  meta: Record<string, TaskMeta>;
  /** Kanban work-in-progress limits by column id (base status or custom column). */
  wip: Record<string, number>;
  /** Owner or admin: may change limits. */
  canManage: boolean;
};

const STATUS = z.enum(["todo", "in_progress", "blocked", "done"]);
const UUID = z.string().uuid();
const fail = (error: string) => ({ ok: false as const, error });

/** Encryption contexts used by this module (labels are owned by the Details agent, statuses by this module). */
const bctx = {
  labelName: (id: string) => `label:${id}:name`,
  statusName: (id: string) => `project_status:${id}:name`,
};

function safeDecrypt(value: string, context: string, fallback: string) {
  try {
    return decrypt(value, context);
  } catch {
    return fallback;
  }
}

/* ─── Loaders ─────────────────────────────────────────────────────────────── */

async function loadLabels(ids?: string[]): Promise<LabelOption[]> {
  if (ids && !ids.length) return [];
  const rows = await db
    .select()
    .from(schema.labels)
    .where(ids ? inArray(schema.labels.id, ids) : undefined)
    .orderBy(asc(schema.labels.createdAt));
  return rows
    .map((l) => ({ id: l.id, name: safeDecrypt(l.name, bctx.labelName(l.id), "Label"), color: l.color }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function loadStatuses(projectId: string): Promise<BoardStatus[]> {
  const rows = await db
    .select()
    .from(schema.projectStatuses)
    .where(eq(schema.projectStatuses.projectId, projectId))
    .orderBy(asc(schema.projectStatuses.position), asc(schema.projectStatuses.createdAt));
  return rows.map((s) => ({
    id: s.id,
    name: safeDecrypt(s.name, bctx.statusName(s.id), "Status"),
    category: s.category,
    position: s.position,
    onTaskboard: s.onTaskboard,
  }));
}

/**
 * A task's project statuses, for its Status menu: the project's own statuses (like QA or Won't fix)
 * and the one the task is in. Empty when the project uses the four standard statuses.
 */
export async function getTaskStatuses(
  taskId: string,
): Promise<{ ok: true; statuses: BoardStatus[]; current: string | null } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!UUID.safeParse(taskId).success) return fail("Invalid task.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  const [task] = await db
    .select({ projectId: schema.tasks.projectId, status: schema.tasks.status, customStatusId: schema.tasks.customStatusId })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  if (!task?.projectId) return { ok: true, statuses: [], current: null };
  const statuses = await loadStatuses(task.projectId);
  return { ok: true, statuses, current: statuses.length ? columnOf(task, statuses) : null };
}

/** Checklist progress + open dependency counts for tasks the caller already verified access to. */
async function loadMeta(taskIds: string[]): Promise<Record<string, TaskMeta>> {
  const out: Record<string, TaskMeta> = {};
  if (!taskIds.length) return out;
  for (const id of taskIds) out[id] = { checklist: null, waiting: 0 };
  const [checklist, waiting] = await Promise.all([
    db
      .select({
        taskId: schema.checklistItems.taskId,
        total: sql<number>`count(*)::int`,
        done: sql<number>`count(*) filter (where ${schema.checklistItems.done})::int`,
      })
      .from(schema.checklistItems)
      .where(inArray(schema.checklistItems.taskId, taskIds))
      .groupBy(schema.checklistItems.taskId),
    db
      .select({ taskId: schema.taskDependencies.taskId, open: sql<number>`count(*)::int` })
      .from(schema.taskDependencies)
      .innerJoin(schema.tasks, eq(schema.taskDependencies.dependsOnId, schema.tasks.id))
      .where(and(inArray(schema.taskDependencies.taskId, taskIds), ne(schema.tasks.status, "done")))
      .groupBy(schema.taskDependencies.taskId),
  ]);
  for (const c of checklist) if (out[c.taskId] && c.total > 0) out[c.taskId].checklist = { done: c.done, total: c.total };
  for (const w of waiting) if (out[w.taskId]) out[w.taskId].waiting = w.open;
  return out;
}

/** Ids from the client, reduced to tasks the user may see. */
async function visibleTaskIds(user: CurrentUser, ids: string[]) {
  if (!ids.length) return { ids: [] as string[], labelIds: [] as string[] };
  const tasks = await listTasks(user, { ids, includePaused: true });
  return { ids: tasks.map((t) => t.id), labelIds: [...new Set(tasks.flatMap((t) => t.labelIds))] };
}

/** All labels in the workspace (labels are global), for pickers and the label filter. */
export async function listLabelOptions(): Promise<{ ok: true; labels: LabelOption[] } | { ok: false; error: string }> {
  await requireUser();
  return { ok: true, labels: await loadLabels() };
}

/** Labels, checklist progress and "waiting" counts for task rows/cards. */
export async function getTaskMeta(taskIds: string[]): Promise<TaskMetaResult | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = z.array(UUID).max(1000).safeParse(taskIds);
  if (!parsed.success) return fail("Invalid tasks.");
  const { ids, labelIds } = await visibleTaskIds(user, parsed.data);
  const [labels, meta] = await Promise.all([loadLabels(labelIds), loadMeta(ids)]);
  return { ok: true, labels, meta };
}

/** Everything the project board needs beyond `TaskView`: custom columns, labels, card meta. */
export async function getBoardData(projectId: string): Promise<BoardData | { ok: false; error: string }> {
  const user = await requireUser();
  if (!UUID.safeParse(projectId).success) return fail("Invalid project.");
  if (!(await canAccessProject(user, projectId))) return fail("Project not found.");
  const tasks = await listTasks(user, { projectIds: [projectId], includePaused: true });
  const labelIds = [...new Set(tasks.flatMap((t) => t.labelIds))];
  const [statuses, labels, meta, wipRows, canManage] = await Promise.all([
    loadStatuses(projectId),
    loadLabels(labelIds),
    loadMeta(tasks.map((t) => t.id)),
    db.select().from(schema.boardWipLimits).where(eq(schema.boardWipLimits.projectId, projectId)),
    canManageProject(user, projectId),
  ]);
  return { ok: true, statuses, labels, meta, wip: Object.fromEntries(wipRows.map((r) => [r.columnKey, r.wip])), canManage };
}

/* ─── Moving cards ────────────────────────────────────────────────────────── */

type ColumnTask = {
  id: string;
  status: TaskStatus;
  customStatusId: string | null;
  position: number;
  createdAt: Date;
};

/** Which column a task sits in. Mirrors `columnOf` in components/projects/project-board.tsx. */
function columnOf(t: { status: TaskStatus; customStatusId: string | null }, statuses: BoardStatus[]): string {
  if (!statuses.length) return t.status;
  const own = statuses.find((s) => s.id === t.customStatusId);
  if (own && own.category === t.status) return own.id;
  return (statuses.find((s) => s.category === t.status) ?? statuses[0]).id;
}

/** Board order: position, then newest first. */
const byBoardOrder = (a: ColumnTask, b: ColumnTask) =>
  a.position - b.position || b.createdAt.getTime() - a.createdAt.getTime();

const GAP = 1024;

const MoveInput = z.object({
  status: STATUS,
  customStatusId: UUID.nullable().optional(),
  beforeId: UUID.nullable().optional(),
  afterId: UUID.nullable().optional(),
});
export type MoveInput = z.input<typeof MoveInput>;

/**
 * Moves a one-off project task to a board column (default status, or a custom
 * status whose category becomes the task's status) and places it between
 * `beforeId` (card above) and `afterId` (card below) with a fractional position.
 * Without neighbours the card goes to the top of the column.
 */
export async function moveTask(taskId: string, input: MoveInput): Promise<ActionResult> {
  const user = await requireUser();
  if (!UUID.safeParse(taskId).success) return fail("Invalid task.");
  const parsed = MoveInput.safeParse(input);
  if (!parsed.success) return fail("Invalid move.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");

  const [task] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, taskId));
  if (!task) return fail("Task not found.");
  if (task.cadence !== "once") return fail("Only one-off tasks can be moved on the board.");
  if (!task.projectId) return fail("Personal tasks have no board.");

  const statuses = await loadStatuses(task.projectId);
  let status: TaskStatus = parsed.data.status;
  let customStatusId: string | null = null;
  if (statuses.length) {
    const target = parsed.data.customStatusId
      ? statuses.find((s) => s.id === parsed.data.customStatusId)
      : statuses.find((s) => s.category === status);
    if (!target) return fail("That column no longer exists. Refresh the page.");
    customStatusId = target.id;
    status = target.category;
  } else if (parsed.data.customStatusId) {
    return fail("That column no longer exists. Refresh the page.");
  }

  // Current order of the target column, without the moving card.
  const targetCol = statuses.length ? customStatusId! : status;
  const siblings = (
    await db
      .select({
        id: schema.tasks.id,
        status: schema.tasks.status,
        customStatusId: schema.tasks.customStatusId,
        position: schema.tasks.position,
        createdAt: schema.tasks.createdAt,
      })
      .from(schema.tasks)
      .where(
        and(
          eq(schema.tasks.projectId, task.projectId),
          eq(schema.tasks.cadence, "once"),
          ne(schema.tasks.id, taskId),
          statuses.length ? undefined : eq(schema.tasks.status, status),
        ),
      )
  )
    .filter((t) => columnOf(t, statuses) === targetCol)
    .sort(byBoardOrder);

  // Resolve the slot: index of the first card that goes after the moved one.
  let index = 0;
  const { beforeId, afterId } = parsed.data;
  const afterIdx = afterId ? siblings.findIndex((t) => t.id === afterId) : -1;
  const beforeIdx = beforeId ? siblings.findIndex((t) => t.id === beforeId) : -1;
  if (afterIdx >= 0) index = afterIdx;
  else if (beforeIdx >= 0) index = beforeIdx + 1;

  const prev = siblings[index - 1];
  const next = siblings[index];
  let position: number;
  if (!prev && !next) position = 0;
  else if (!prev) position = next.position - GAP;
  else if (!next) position = prev.position + GAP;
  else if (next.position - prev.position > 1e-6) position = (prev.position + next.position) / 2;
  else {
    // Ties (e.g. never-ordered tasks at 0) or exhausted precision: re-space the column.
    const ordered = [...siblings.slice(0, index), null, ...siblings.slice(index)];
    position = 0;
    for (let i = 0; i < ordered.length; i++) {
      const t = ordered[i];
      if (!t) {
        position = i * GAP;
        continue;
      }
      if (t.position !== i * GAP) {
        await db.update(schema.tasks).set({ position: i * GAP }).where(eq(schema.tasks.id, t.id));
      }
    }
  }

  const blocked = await checkStatusChange(task, task.status, status);
  if (blocked) return fail(blocked);

  const now = new Date();
  await db
    .update(schema.tasks)
    .set({
      status,
      customStatusId,
      position,
      completedAt: status === "done" ? (task.status === "done" ? (task.completedAt ?? now) : now) : null,
      ...(task.status !== status || task.customStatusId !== customStatusId ? { updatedAt: now } : {}),
    })
    .where(eq(schema.tasks.id, taskId));

  if (task.status !== status) {
    await recordActivity({ taskId, actorId: user.id, kind: "status", data: { from: task.status, to: status } });
  }
  const fromCol = statuses.length ? columnOf(task, statuses) : null;
  if (statuses.length && fromCol !== customStatusId) {
    const name = (id: string | null) => statuses.find((s) => s.id === id)?.name ?? null;
    await recordActivity({ taskId, actorId: user.id, kind: "moved", data: { from: name(fromCol), to: name(customStatusId) } });
  }

  revalidatePath("/", "layout");
  return { ok: true, id: taskId };
}

/** Sets or clears a column's work-in-progress limit (Kanban). The board shows it; going over turns the column red. */
export async function setWipLimit(projectId: string, columnKey: string, wip: number | null): Promise<ActionResult> {
  const user = await requireUser();
  if (!UUID.safeParse(projectId).success) return fail("Invalid project.");
  if (!STATUS.safeParse(columnKey).success && !UUID.safeParse(columnKey).success) return fail("Invalid column.");
  if (wip !== null && (!Number.isInteger(wip) || wip < 1 || wip > 99)) return fail("Use a whole number from 1 to 99.");
  if (!(await canManageProject(user, projectId))) return fail("Only the project owner or an admin can set limits.");
  if (wip === null) {
    await db
      .delete(schema.boardWipLimits)
      .where(and(eq(schema.boardWipLimits.projectId, projectId), eq(schema.boardWipLimits.columnKey, columnKey)));
  } else {
    await db
      .insert(schema.boardWipLimits)
      .values({ projectId, columnKey, wip })
      .onConflictDoUpdate({ target: [schema.boardWipLimits.projectId, schema.boardWipLimits.columnKey], set: { wip } });
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
