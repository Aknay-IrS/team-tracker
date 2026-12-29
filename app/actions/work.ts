"use server";

import { allowedForBulk, checkStatusChange } from "@/lib/workflow";
import { MAX_ESTIMATE_MINUTES, SUBTASK_NEEDS_PARENT, TASK_TYPE_LABEL, canBeParentOf, parseEstimate } from "@/lib/effort";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { syncProjectMembers } from "@/lib/access";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { decrypt, encrypt, encryptOpt } from "@/lib/crypto";
import { canAccessProject, canAccessTask, canManageProject, ctx, getTask } from "@/lib/data";
import { periodKeyFor } from "@/lib/periods";
import { audit } from "@/lib/audit";
import { PROJECT_COLORS } from "@/lib/constants";
import { allocateTaskNumber, PROJECT_KEY_RE, suggestProjectKey } from "@/lib/keys";
import { recordActivity, type ActivityData, type ActivityKind } from "@/lib/activity";
import { watch } from "@/lib/notify";
import { emitProjectCreated, emitTasksDeleted } from "@/lib/webhooks/activity";

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string): ActionResult => ({ ok: false, error });

/** Auto-watch never blocks the action that triggered it. */
async function safeWatch(taskId: string, userId: string | null | undefined) {
  if (!userId) return;
  try {
    await watch(taskId, userId);
  } catch (err) {
    console.error("[watch] failed", err);
  }
}

/** Postgres unique_violation (23505), possibly wrapped by the driver. */
function isUniqueViolation(err: unknown): boolean {
  for (let e = err as { code?: string; cause?: unknown } | undefined, i = 0; e && i < 5; e = e.cause as typeof e, i++) {
    if (e.code === "23505") return true;
  }
  return false;
}

const optDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .or(z.literal("").transform(() => undefined));
const optId = z
  .string()
  .uuid()
  .optional()
  .or(z.literal("").transform(() => undefined));

/* ─── Tasks ───────────────────────────────────────────────────────────────── */

const TaskInput = z.object({
  id: optId,
  title: z.string().trim().min(1, "Give the task a title.").max(300),
  notes: z.string().max(10_000).optional(),
  projectId: optId,
  cadence: z.enum(["once", "daily", "weekly"]),
  status: z.enum(["todo", "in_progress", "blocked", "done"]).default("todo"),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  assigneeId: optId,
  dueDate: optDate,
  /** New one-off tasks only (edit these in the task panel). */
  workType: z.enum(["epic", "story", "task", "bug", "subtask"]).optional(),
  /** New one-off project tasks only: the epic, story, task or bug it sits under. Required for a sub-task. */
  parentId: optId,
  points: z.number().int().min(0).max(100).nullable().optional(),
  /** "6h", "1h 30m", "2d"…; empty = none. */
  estimate: z.string().max(40).optional(),
});
export type TaskInput = z.input<typeof TaskInput>;

async function assigneeAllowed(user: CurrentUser, assigneeId: string | undefined, projectId: string | undefined) {
  if (!assigneeId) return true;
  const [u] = await db
    .select({ status: schema.users.status })
    .from(schema.users)
    .where(eq(schema.users.id, assigneeId));
  if (!u || u.status !== "active") return false;
  if (!projectId) return true;
  const [m] = await db
    .select()
    .from(schema.projectMembers)
    .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, assigneeId)));
  return Boolean(m) || user.role === "admin";
}

export async function saveTask(input: TaskInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = TaskInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const t = parsed.data;

  if (t.projectId && !(await canAccessProject(user, t.projectId))) return fail("You don't have access to that project.");
  if (!(await assigneeAllowed(user, t.assigneeId, t.projectId))) {
    return fail("The assignee must be a member of the project.");
  }

  const status = t.cadence === "once" ? t.status : "todo";
  const values = {
    projectId: t.projectId ?? null,
    cadence: t.cadence,
    status,
    priority: t.priority,
    assigneeId: t.assigneeId ?? null,
    dueDate: t.cadence === "once" ? (t.dueDate ?? null) : null,
    updatedAt: new Date(),
  };

  if (t.id) {
    if (!(await canAccessTask(user, t.id))) return fail("Task not found.");
    const [prev] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, t.id));
    if (!prev) return fail("Task not found.");
    if (prev.projectId === values.projectId) {
      const blocked = await checkStatusChange(prev, prev.status, status);
      if (blocked) return fail(blocked);
    }
    // Moving to another project (or to/from personal) takes a number in the new sequence.
    const moved = prev.projectId !== values.projectId;
    const number = moved ? await allocateTaskNumber(values.projectId) : prev.number;
    await db
      .update(schema.tasks)
      .set({
        ...values,
        number,
        // Board placement belongs to the old project.
        ...(moved ? { customStatusId: null, goalId: null, cycleId: null } : {}),
        title: encrypt(t.title, ctx.taskTitle(t.id)),
        notes: encryptOpt(t.notes, ctx.taskNotes(t.id)),
        completedAt: status === "done" ? (prev.completedAt ?? new Date()) : null,
      })
      .where(eq(schema.tasks.id, t.id));

    const prevTitle = safeDecrypt(prev.title, ctx.taskTitle(t.id));
    const prevNotes = prev.notes ? safeDecrypt(prev.notes, ctx.taskNotes(t.id)) : "";
    const diffs: [ActivityKind, ActivityData][] = [];
    if (prev.status !== status) diffs.push(["status", { from: prev.status, to: status }]);
    if (prev.assigneeId !== values.assigneeId) diffs.push(["assignee", { from: prev.assigneeId, to: values.assigneeId }]);
    if (prev.priority !== values.priority) diffs.push(["priority", { from: prev.priority, to: values.priority }]);
    if (prev.dueDate !== values.dueDate) diffs.push(["due", { from: prev.dueDate, to: values.dueDate }]);
    if (prevTitle !== t.title) diffs.push(["title", { from: prevTitle, to: t.title }]);
    if ((prevNotes ?? "") !== (t.notes ?? "")) diffs.push(["notes", {}]);
    for (const [kind, data] of diffs) await recordActivity({ taskId: t.id, actorId: user.id, kind, data });
    if (values.assigneeId && values.assigneeId !== prev.assigneeId) await safeWatch(t.id, values.assigneeId);

    changed();
    return { ok: true, id: t.id };
  }

  // Effort fields on creation (one-off tasks).
  let estimateMinutes: number | null = null;
  if (t.cadence === "once" && t.estimate?.trim()) {
    estimateMinutes = parseEstimate(t.estimate);
    if (estimateMinutes === null) return fail('Use hours for the estimate, for example "6", "6h", "1h 30m" or "2d".');
    if (estimateMinutes > MAX_ESTIMATE_MINUTES) return fail("That estimate is more than 1,000 hours. Split the work into smaller tasks.");
  }
  // A personal task (no project) is always a plain task with no story points.
  const workType = t.cadence === "once" ? (t.projectId ? (t.workType ?? "task") : "task") : null;
  let parentId: string | null = null;
  if (workType && t.parentId) {
    if (!t.projectId) return fail("Personal tasks can't have a parent.");
    const parent = await getTask(user, t.parentId);
    if (!parent || parent.projectId !== t.projectId) return fail("Pick a parent from the same project.");
    if (!canBeParentOf(parent.type, workType)) {
      return fail(`${TASK_TYPE_LABEL[workType]} can't sit under ${TASK_TYPE_LABEL[parent.type].toLowerCase()} ${parent.key}.`);
    }
    parentId = parent.id;
  }
  if (workType === "subtask" && !parentId) return fail(SUBTASK_NEEDS_PARENT);
  const id = randomUUID();
  const assigneeId = t.assigneeId ?? user.id;
  const number = await allocateTaskNumber(values.projectId);
  await db.insert(schema.tasks).values({
    id,
    ...values,
    number,
    title: encrypt(t.title, ctx.taskTitle(id)),
    notes: encryptOpt(t.notes, ctx.taskNotes(id)),
    assigneeId,
    createdById: user.id,
    completedAt: status === "done" ? new Date() : null,
    ...(t.cadence === "once"
      ? { type: workType ?? "task", parentId, points: t.projectId ? (t.points ?? null) : null, estimateMinutes }
      : {}),
  });
  await recordActivity({ taskId: id, actorId: user.id, kind: "created", data: {} });
  await safeWatch(id, user.id);
  if (assigneeId !== user.id) await safeWatch(id, assigneeId);
  changed();
  return { ok: true, id };
}

function safeDecrypt(value: string, context: string) {
  try {
    return decrypt(value, context);
  } catch {
    return "";
  }
}

export async function setTaskStatus(id: string, status: "todo" | "in_progress" | "blocked" | "done"): Promise<ActionResult> {
  const user = await requireUser();
  if (!z.enum(["todo", "in_progress", "blocked", "done"]).safeParse(status).success) return fail("Invalid status.");
  if (!(await canAccessTask(user, id))) return fail("Task not found.");
  const [prev] = await db
    .select({ id: schema.tasks.id, status: schema.tasks.status, projectId: schema.tasks.projectId, cadence: schema.tasks.cadence })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, id));
  if (prev) {
    const blocked = await checkStatusChange(prev, prev.status, status);
    if (blocked) return fail(blocked);
  }
  await db
    .update(schema.tasks)
    .set({ status, completedAt: status === "done" ? new Date() : null, updatedAt: new Date() })
    .where(eq(schema.tasks.id, id));
  if (prev && prev.status !== status) {
    await recordActivity({ taskId: id, actorId: user.id, kind: "status", data: { from: prev.status, to: status } });
  }
  changed();
  return { ok: true };
}

/** Checks or un-checks the current day/week of a recurring task. */
export async function toggleCheckin(id: string, done: boolean): Promise<ActionResult> {
  const user = await requireUser();
  if (!(await canAccessTask(user, id))) return fail("Task not found.");
  const [task] = await db.select({ cadence: schema.tasks.cadence }).from(schema.tasks).where(eq(schema.tasks.id, id));
  if (!task || task.cadence === "once") return fail("Only daily and weekly tasks can be checked in.");
  const periodKey = periodKeyFor(task.cadence, user.timezone);
  if (done) {
    await db
      .insert(schema.taskCheckins)
      .values({ taskId: id, periodKey, userId: user.id })
      .onConflictDoNothing();
  } else {
    await db
      .delete(schema.taskCheckins)
      .where(and(eq(schema.taskCheckins.taskId, id), eq(schema.taskCheckins.periodKey, periodKey)));
  }
  await recordActivity({ taskId: id, actorId: user.id, kind: "checkin", data: { period: periodKey, done } });
  changed();
  return { ok: true };
}

export async function setTaskPaused(id: string, paused: boolean): Promise<ActionResult> {
  const user = await requireUser();
  if (!(await canAccessTask(user, id))) return fail("Task not found.");
  await db.update(schema.tasks).set({ paused, updatedAt: new Date() }).where(eq(schema.tasks.id, id));
  changed();
  return { ok: true };
}

async function canDeleteTask(user: CurrentUser, id: string) {
  if (!(await canAccessTask(user, id))) return false;
  if (user.role === "admin") return true;
  const [t] = await db
    .select({ createdById: schema.tasks.createdById, projectId: schema.tasks.projectId })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, id));
  if (!t) return false;
  return t.createdById === user.id || (t.projectId ? await canManageProject(user, t.projectId) : false);
}

export async function deleteTasks(ids: string[]): Promise<ActionResult> {
  const user = await requireUser();
  const list = z.array(z.string().uuid()).max(500).safeParse(ids);
  if (!list.success) return fail("Invalid selection.");
  const allowed: string[] = [];
  for (const id of list.data) if (await canDeleteTask(user, id)) allowed.push(id);
  if (!allowed.length) return fail("You can only delete tasks you created or in projects you manage.");
  await emitTasksDeleted(allowed, user.id); // webhook snapshot, taken before the rows are gone
  await db.delete(schema.tasks).where(inArray(schema.tasks.id, allowed));
  await audit(user.id, "task.delete", undefined, `${allowed.length} task(s)`);
  changed();
  if (allowed.length < list.data.length) {
    return fail(`Deleted ${allowed.length} of ${list.data.length}. The rest belong to others.`);
  }
  return { ok: true };
}

export async function bulkSetStatus(ids: string[], status: "todo" | "in_progress" | "blocked" | "done"): Promise<ActionResult> {
  const user = await requireUser();
  const list = z.array(z.string().uuid()).max(500).safeParse(ids);
  if (!list.success) return fail("Invalid selection.");
  if (!z.enum(["todo", "in_progress", "blocked", "done"]).safeParse(status).success) return fail("Invalid status.");
  const { allowed } = await allowedForBulk(list.data, status);
  for (const id of allowed) {
    if (await canAccessTask(user, id)) {
      const [prev] = await db
        .select({ status: schema.tasks.status, cadence: schema.tasks.cadence })
        .from(schema.tasks)
        .where(eq(schema.tasks.id, id));
      if (!prev || prev.cadence !== "once") continue;
      await db
        .update(schema.tasks)
        .set({ status, completedAt: status === "done" ? new Date() : null, updatedAt: new Date() })
        .where(and(eq(schema.tasks.id, id), eq(schema.tasks.cadence, "once")));
      if (prev.status !== status) {
        await recordActivity({ taskId: id, actorId: user.id, kind: "status", data: { from: prev.status, to: status } });
      }
    }
  }
  changed();
  return { ok: true };
}

/* ─── Projects ────────────────────────────────────────────────────────────── */

const ProjectInput = z.object({
  id: optId,
  name: z.string().trim().min(1, "Give the project a name.").max(120),
  /** Task key prefix. Omitted: suggested from the name (create) or unchanged (edit). */
  key: z
    .string()
    .trim()
    .max(10)
    .transform((v) => v.toUpperCase())
    .optional(),
  description: z.string().max(5_000).optional(),
  color: z.enum(PROJECT_COLORS),
  status: z.enum(["active", "on_hold", "completed", "archived"]).default("active"),
  startDate: optDate,
  targetDate: optDate,
  memberIds: z.array(z.string().uuid()).max(200).default([]),
});
export type ProjectInput = z.input<typeof ProjectInput>;

export async function saveProject(input: ProjectInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = ProjectInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const p = parsed.data;
  if (p.startDate && p.targetDate && p.targetDate < p.startDate) return fail("The target date is before the start date.");

  const values = {
    color: p.color,
    status: p.status,
    startDate: p.startDate ?? null,
    targetDate: p.targetDate ?? null,
    updatedAt: new Date(),
  };

  let id = p.id;
  const keyTaken = (key: string) => `The key ${key} is already used by another project. Pick a different one.`;
  if (id) {
    if (!(await canManageProject(user, id))) return fail("Only the project owner or an admin can edit it.");
    const [current] = await db.select({ key: schema.projects.key }).from(schema.projects).where(eq(schema.projects.id, id));
    if (!current) return fail("Project not found.");
    const key = p.key || current.key;
    if (key !== current.key) {
      if (!PROJECT_KEY_RE.test(key)) return fail("The project key must be 2–6 letters (A–Z).");
      const [clash] = await db
        .select({ id: schema.projects.id })
        .from(schema.projects)
        .where(and(eq(schema.projects.key, key), ne(schema.projects.id, id)));
      if (clash) return fail(keyTaken(key));
    }
    try {
      await db
        .update(schema.projects)
        .set({
          ...values,
          key,
          name: encrypt(p.name, ctx.projectName(id)),
          description: encryptOpt(p.description, ctx.projectDesc(id)),
        })
        .where(eq(schema.projects.id, id));
    } catch (err) {
      if (isUniqueViolation(err)) return fail(keyTaken(key));
      throw err;
    }
    if (key !== current.key) await audit(user.id, "project.key", { type: "project", id }, `${current.key} → ${key}`);
  } else {
    let key = p.key;
    if (key) {
      if (!PROJECT_KEY_RE.test(key)) return fail("The project key must be 2–6 letters (A–Z).");
      const [clash] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.key, key));
      if (clash) return fail(keyTaken(key));
    } else {
      const taken = await db.select({ key: schema.projects.key }).from(schema.projects);
      key = suggestProjectKey(p.name, taken.map((r) => r.key));
    }
    id = randomUUID();
    try {
      await db.insert(schema.projects).values({
        id,
        key,
        ...values,
        name: encrypt(p.name, ctx.projectName(id)),
        description: encryptOpt(p.description, ctx.projectDesc(id)),
        ownerId: user.id,
      });
    } catch (err) {
      if (isUniqueViolation(err)) return fail(keyTaken(key));
      throw err;
    }
    await audit(user.id, "project.create", { type: "project", id });
    emitProjectCreated(id, user.id);
  }

  // Sync membership (the owner is always a member).
  const [proj] = await db.select({ ownerId: schema.projects.ownerId }).from(schema.projects).where(eq(schema.projects.id, id));
  const wanted = new Set(p.memberIds);
  if (proj?.ownerId) wanted.add(proj.ownerId);
  if (!p.id) wanted.add(user.id);
  const valid = wanted.size
    ? await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(inArray(schema.users.id, [...wanted]))
    : [];
  await db.delete(schema.projectMembers).where(eq(schema.projectMembers.projectId, id));
  if (valid.length) {
    await db.insert(schema.projectMembers).values(valid.map((u) => ({ projectId: id!, userId: u.id })));
  }
  // People who come from a group assigned to the project stay members.
  await syncProjectMembers(id);

  changed();
  return { ok: true, id };
}

export async function deleteProject(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(id).success) return fail("Invalid project.");
  if (!(await canManageProject(user, id))) return fail("Only the project owner or an admin can delete it.");
  await db.delete(schema.projects).where(eq(schema.projects.id, id));
  await audit(user.id, "project.delete", { type: "project", id });
  changed();
  return { ok: true };
}
