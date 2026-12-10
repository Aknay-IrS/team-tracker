"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { decrypt, encrypt, encryptOpt } from "@/lib/crypto";
import { canAccessProject, canManageProject } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import { PROJECT_COLORS } from "@/lib/constants";
import { planCtx } from "@/lib/planning";
import type { ActionResult } from "./work";

const changed = () => revalidatePath("/", "layout");
const fail = (error: string): ActionResult => ({ ok: false, error });

const id = z.string().uuid();

const GoalInput = z.object({
  id: id.optional(),
  projectId: id,
  name: z.string().trim().min(1, "Give the goal a name.").max(120),
  description: z.string().trim().max(2000).optional(),
  color: z.enum(PROJECT_COLORS),
  targetDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});
export type GoalInput = z.input<typeof GoalInput>;

async function loadGoal(goalId: string) {
  if (!id.safeParse(goalId).success) return null;
  const [g] = await db.select().from(schema.goals).where(eq(schema.goals.id, goalId));
  return g ?? null;
}

export async function saveGoal(input: GoalInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = GoalInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const g = parsed.data;
  if (!(await canManageProject(user, g.projectId))) return fail("Only the project owner or an admin can manage goals.");

  if (g.id) {
    const prev = await loadGoal(g.id);
    if (!prev || prev.projectId !== g.projectId) return fail("Goal not found.");
    await db
      .update(schema.goals)
      .set({
        name: encrypt(g.name, planCtx.goalName(g.id)),
        description: encryptOpt(g.description, planCtx.goalDesc(g.id)),
        color: g.color,
        targetDate: g.targetDate ?? null,
      })
      .where(eq(schema.goals.id, g.id));
    changed();
    return { ok: true, id: g.id };
  }

  const newId = randomUUID();
  await db.insert(schema.goals).values({
    id: newId,
    projectId: g.projectId,
    name: encrypt(g.name, planCtx.goalName(newId)),
    description: encryptOpt(g.description, planCtx.goalDesc(newId)),
    color: g.color,
    targetDate: g.targetDate ?? null,
  });
  changed();
  return { ok: true, id: newId };
}

export async function setGoalStatus(goalId: string, status: "active" | "done"): Promise<ActionResult> {
  const user = await requireUser();
  if (!z.enum(["active", "done"]).safeParse(status).success) return fail("Invalid status.");
  const g = await loadGoal(goalId);
  if (!g || !(await canAccessProject(user, g.projectId))) return fail("Goal not found.");
  if (!(await canManageProject(user, g.projectId))) return fail("Only the project owner or an admin can manage goals.");
  await db.update(schema.goals).set({ status }).where(eq(schema.goals.id, g.id));
  changed();
  return { ok: true };
}

/** Deletes a goal; linked tasks keep existing and lose the link. */
export async function deleteGoal(goalId: string): Promise<ActionResult> {
  const user = await requireUser();
  const g = await loadGoal(goalId);
  if (!g || !(await canAccessProject(user, g.projectId))) return fail("Goal not found.");
  if (!(await canManageProject(user, g.projectId))) return fail("Only the project owner or an admin can manage goals.");
  await db.delete(schema.goals).where(eq(schema.goals.id, g.id));
  changed();
  return { ok: true };
}

/** Links tasks of the goal's project to it (any project member may do this). */
export async function linkTasksToGoal(goalId: string, taskIds: string[]): Promise<ActionResult> {
  const user = await requireUser();
  const list = z.array(id).min(1).max(200).safeParse(taskIds);
  if (!list.success) return fail("Pick at least one task.");
  const g = await loadGoal(goalId);
  if (!g || !(await canAccessProject(user, g.projectId))) return fail("Goal not found.");
  const tasks = await db
    .select({ id: schema.tasks.id, goalId: schema.tasks.goalId })
    .from(schema.tasks)
    .where(and(inArray(schema.tasks.id, list.data), eq(schema.tasks.projectId, g.projectId)));
  const toLink = tasks.filter((t) => t.goalId !== g.id);
  if (!toLink.length) return { ok: true, id: g.id };
  await db
    .update(schema.tasks)
    .set({ goalId: g.id, updatedAt: new Date() })
    .where(inArray(schema.tasks.id, toLink.map((t) => t.id)));
  const toName = decrypt(g.name, planCtx.goalName(g.id));
  for (const t of toLink) {
    await recordActivity({ taskId: t.id, actorId: user.id, kind: "goal", data: { from: t.goalId, to: g.id, toName } });
  }
  changed();
  return { ok: true, id: g.id };
}

export async function unlinkTaskFromGoal(taskId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!id.safeParse(taskId).success) return fail("Task not found.");
  const [t] = await db
    .select({ id: schema.tasks.id, goalId: schema.tasks.goalId, projectId: schema.tasks.projectId })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  if (!t?.projectId || !(await canAccessProject(user, t.projectId))) return fail("Task not found.");
  if (!t.goalId) return { ok: true };
  await db.update(schema.tasks).set({ goalId: null, updatedAt: new Date() }).where(eq(schema.tasks.id, t.id));
  const goal = await loadGoal(t.goalId);
  const fromName = goal ? decrypt(goal.name, planCtx.goalName(goal.id)) : null;
  await recordActivity({ taskId: t.id, actorId: user.id, kind: "goal", data: { from: t.goalId, to: null, fromName } });
  changed();
  return { ok: true };
}
