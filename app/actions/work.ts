"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { encrypt, encryptOpt } from "@/lib/crypto";
import { canAccessProject, canAccessTask, canManageProject, ctx } from "@/lib/data";
import { periodKeyFor } from "@/lib/periods";
import { audit } from "@/lib/audit";
import { PROJECT_COLORS } from "@/lib/constants";

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string): ActionResult => ({ ok: false, error });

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
    await db
      .update(schema.tasks)
      .set({
        ...values,
        title: encrypt(t.title, ctx.taskTitle(t.id)),
        notes: encryptOpt(t.notes, ctx.taskNotes(t.id)),
        completedAt: status === "done" ? (prev.completedAt ?? new Date()) : null,
      })
      .where(eq(schema.tasks.id, t.id));
    changed();
    return { ok: true, id: t.id };
  }

  const id = randomUUID();
  await db.insert(schema.tasks).values({
    id,
    ...values,
    title: encrypt(t.title, ctx.taskTitle(id)),
    notes: encryptOpt(t.notes, ctx.taskNotes(id)),
    assigneeId: t.assigneeId ?? user.id,
    createdById: user.id,
    completedAt: status === "done" ? new Date() : null,
  });
  changed();
  return { ok: true, id };
}

export async function setTaskStatus(id: string, status: "todo" | "in_progress" | "blocked" | "done"): Promise<ActionResult> {
  const user = await requireUser();
  if (!z.enum(["todo", "in_progress", "blocked", "done"]).safeParse(status).success) return fail("Invalid status.");
  if (!(await canAccessTask(user, id))) return fail("Task not found.");
  await db
    .update(schema.tasks)
    .set({ status, completedAt: status === "done" ? new Date() : null, updatedAt: new Date() })
    .where(eq(schema.tasks.id, id));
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
  for (const id of list.data) {
    if (await canAccessTask(user, id)) {
      await db
        .update(schema.tasks)
        .set({ status, completedAt: status === "done" ? new Date() : null, updatedAt: new Date() })
        .where(and(eq(schema.tasks.id, id), eq(schema.tasks.cadence, "once")));
    }
  }
  changed();
  return { ok: true };
}

/* ─── Projects ────────────────────────────────────────────────────────────── */

const ProjectInput = z.object({
  id: optId,
  name: z.string().trim().min(1, "Give the project a name.").max(120),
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
  if (id) {
    if (!(await canManageProject(user, id))) return fail("Only the project owner or an admin can edit it.");
    await db
      .update(schema.projects)
      .set({
        ...values,
        name: encrypt(p.name, ctx.projectName(id)),
        description: encryptOpt(p.description, ctx.projectDesc(id)),
      })
      .where(eq(schema.projects.id, id));
  } else {
    id = randomUUID();
    await db.insert(schema.projects).values({
      id,
      ...values,
      name: encrypt(p.name, ctx.projectName(id)),
      description: encryptOpt(p.description, ctx.projectDesc(id)),
      ownerId: user.id,
    });
    await audit(user.id, "project.create", { type: "project", id });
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
