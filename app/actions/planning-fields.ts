"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { decrypt } from "@/lib/crypto";
import { canAccessTask } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import { SIZE_POINTS } from "@/lib/effort";
import type { Cadence, CycleStatus, GoalStatus, TaskSize } from "@/lib/db/schema";

export type GoalOption = { id: string; name: string; color: string; status: GoalStatus; targetDate: string | null };
export type CycleOption = { id: string; name: string; status: CycleStatus; startDate: string; endDate: string };
export type PlanningData = {
  size: TaskSize | null;
  goalId: string | null;
  cycleId: string | null;
  cadence: Cadence;
  /** null for personal tasks (no goals / cycles). */
  projectId: string | null;
  /** Active goals of the task's project, plus the current one if it's done. */
  goals: GoalOption[];
  /** Planned / active cycles of the task's project, plus the current one if completed. */
  cycles: CycleOption[];
};
export type PlanningResult = { ok: true; data: PlanningData } | { ok: false; error: string };
export type PlanningActionResult = { ok: true } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });
const Id = z.string().uuid();
const NullableId = Id.nullable();

// Same contexts the Planning agent uses for goal / cycle names ("<entity>:<rowId>:<column>").
const goalNameCtx = (id: string) => `goal:${id}:name`;
const cycleNameCtx = (id: string) => `cycle:${id}:name`;

function safe(value: string, context: string) {
  try {
    return decrypt(value, context);
  } catch {
    return "(unreadable)";
  }
}

async function loadTask(user: CurrentUser, taskId: string) {
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return null;
  const [t] = await db
    .select({
      id: schema.tasks.id,
      projectId: schema.tasks.projectId,
      cadence: schema.tasks.cadence,
      size: schema.tasks.size,
      goalId: schema.tasks.goalId,
      cycleId: schema.tasks.cycleId,
    })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  return t ?? null;
}

async function goalName(id: string | null) {
  if (!id) return null;
  const [g] = await db.select({ name: schema.goals.name }).from(schema.goals).where(eq(schema.goals.id, id));
  return g ? safe(g.name, goalNameCtx(id)) : null;
}
async function cycleName(id: string | null) {
  if (!id) return null;
  const [c] = await db.select({ name: schema.cycles.name }).from(schema.cycles).where(eq(schema.cycles.id, id));
  return c ? safe(c.name, cycleNameCtx(id)) : null;
}

export async function getPlanningFields(taskId: string): Promise<PlanningResult> {
  const user = await requireUser();
  const task = await loadTask(user, taskId);
  if (!task) return fail("Task not found.");
  let goals: GoalOption[] = [];
  let cycles: CycleOption[] = [];
  if (task.projectId) {
    const [g, c] = await Promise.all([
      db.select().from(schema.goals).where(eq(schema.goals.projectId, task.projectId)).orderBy(asc(schema.goals.createdAt)),
      db.select().from(schema.cycles).where(eq(schema.cycles.projectId, task.projectId)).orderBy(asc(schema.cycles.startDate)),
    ]);
    goals = g
      .filter((x) => x.status === "active" || x.id === task.goalId)
      .map((x) => ({
        id: x.id,
        name: safe(x.name, goalNameCtx(x.id)),
        color: x.color,
        status: x.status,
        targetDate: x.targetDate,
      }));
    cycles = c
      .filter((x) => x.status !== "completed" || x.id === task.cycleId)
      .map((x) => ({
        id: x.id,
        name: safe(x.name, cycleNameCtx(x.id)),
        status: x.status,
        startDate: x.startDate,
        endDate: x.endDate,
      }));
  }
  return {
    ok: true,
    data: {
      size: task.size,
      goalId: task.goalId,
      cycleId: task.cycleId,
      cadence: task.cadence,
      projectId: task.projectId,
      goals,
      cycles,
    },
  };
}

export async function setTaskSize(taskId: string, size: TaskSize | null): Promise<PlanningActionResult> {
  const user = await requireUser();
  const parsed = z.enum(["s", "m", "l"]).nullable().safeParse(size);
  if (!parsed.success) return fail("Pick S, M or L.");
  const task = await loadTask(user, taskId);
  if (!task) return fail("Task not found.");
  if (task.size === parsed.data) return { ok: true };
  // Legacy S/M/L: keep story points in step.
  await db
    .update(schema.tasks)
    .set({ size: parsed.data, points: parsed.data ? SIZE_POINTS[parsed.data] : null, updatedAt: new Date() })
    .where(eq(schema.tasks.id, task.id));
  await recordActivity({ taskId: task.id, actorId: user.id, kind: "size", data: { from: task.size, to: parsed.data } });
  changed();
  return { ok: true };
}

export async function setTaskGoal(taskId: string, goalId: string | null): Promise<PlanningActionResult> {
  const user = await requireUser();
  const parsed = NullableId.safeParse(goalId);
  if (!parsed.success) return fail("Invalid goal.");
  const task = await loadTask(user, taskId);
  if (!task) return fail("Task not found.");
  if (!task.projectId) return fail("Personal tasks can't have goals.");
  if (task.goalId === parsed.data) return { ok: true };
  if (parsed.data) {
    const [g] = await db
      .select({ id: schema.goals.id })
      .from(schema.goals)
      .where(and(eq(schema.goals.id, parsed.data), eq(schema.goals.projectId, task.projectId)));
    if (!g) return fail("That goal belongs to another project.");
  }
  await db.update(schema.tasks).set({ goalId: parsed.data, updatedAt: new Date() }).where(eq(schema.tasks.id, task.id));
  await recordActivity({
    taskId: task.id,
    actorId: user.id,
    kind: "goal",
    data: { from: task.goalId, to: parsed.data, fromName: await goalName(task.goalId), toName: await goalName(parsed.data) },
  });
  changed();
  return { ok: true };
}

export async function setTaskCycle(taskId: string, cycleId: string | null): Promise<PlanningActionResult> {
  const user = await requireUser();
  const parsed = NullableId.safeParse(cycleId);
  if (!parsed.success) return fail("Invalid sprint.");
  const task = await loadTask(user, taskId);
  if (!task) return fail("Task not found.");
  if (!task.projectId) return fail("Personal tasks can't be in a sprint.");
  if (parsed.data && task.cadence !== "once") return fail("Only one-off tasks can be planned into a sprint.");
  if (task.cycleId === parsed.data) return { ok: true };
  if (parsed.data) {
    const [c] = await db
      .select({ id: schema.cycles.id, status: schema.cycles.status })
      .from(schema.cycles)
      .where(and(eq(schema.cycles.id, parsed.data), eq(schema.cycles.projectId, task.projectId)));
    if (!c) return fail("That sprint belongs to another project.");
    if (c.status === "completed") return fail("That sprint is already completed.");
  }
  await db.update(schema.tasks).set({ cycleId: parsed.data, updatedAt: new Date() }).where(eq(schema.tasks.id, task.id));
  await recordActivity({
    taskId: task.id,
    actorId: user.id,
    kind: "cycle",
    data: { from: task.cycleId, to: parsed.data, fromName: await cycleName(task.cycleId), toName: await cycleName(parsed.data) },
  });
  changed();
  return { ok: true };
}
