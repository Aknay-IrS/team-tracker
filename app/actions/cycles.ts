"use server";

import { SIZE_POINTS } from "@/lib/effort";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { canAccessProject, canAccessTask } from "@/lib/data";
import { canRunSprints as canManageProject } from "@/lib/scrum";
import { recordActivity } from "@/lib/activity";
import { currentPeriods } from "@/lib/periods";
import {
  completeCycleCore,
  cycleEnd,
  cycleName,
  occupiedEnd,
  overlaps,
  planCtx,
  startCycleCore,
  type CompleteSummary,
} from "@/lib/planning";
import type { ActionResult } from "./work";

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });

const id = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date.");

const CycleInput = z.object({
  id: id.optional(),
  projectId: id,
  name: z.string().trim().max(120).optional(),
  startDate: day,
  weeks: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  goal: z.string().trim().max(500, "Keep the sprint goal under 500 characters.").optional(),
});
export type CycleInput = z.input<typeof CycleInput>;

async function loadCycle(cycleId: string) {
  if (!id.safeParse(cycleId).success) return null;
  const [c] = await db.select().from(schema.cycles).where(eq(schema.cycles.id, cycleId));
  return c ?? null;
}

/** Returns the clashing cycle's name, or null if the range is free. */
async function clash(user: CurrentUser, projectId: string, start: string, end: string, exceptId?: string) {
  const others = await db
    .select()
    .from(schema.cycles)
    .where(and(eq(schema.cycles.projectId, projectId), exceptId ? ne(schema.cycles.id, exceptId) : undefined));
  const hit = others.find((c) => overlaps(start, end, c.startDate, occupiedEnd(c, user.timezone)));
  return hit ? ((await cycleName(hit.id)) ?? "another sprint") : null;
}

export async function saveCycle(input: CycleInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = CycleInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const c = parsed.data;
  if (!(await canManageProject(user, c.projectId))) return fail("Only the project owner, an admin, the Product Owner or the Scrum Master can plan sprints.");
  const endDate = cycleEnd(c.startDate, c.weeks);

  if (c.id) {
    const prev = await loadCycle(c.id);
    if (!prev || prev.projectId !== c.projectId) return fail("Sprint not found.");
    if (prev.status !== "planned") return fail("Only planned sprints can be edited.");
    const hit = await clash(user, c.projectId, c.startDate, endDate, c.id);
    if (hit) return fail(`Those dates overlap ${hit}.`);
    await db
      .update(schema.cycles)
      .set({
        ...(c.name ? { name: encrypt(c.name, planCtx.cycleName(c.id)) } : {}),
        ...(c.goal !== undefined ? { goal: c.goal ? encrypt(c.goal, `cycle:${c.id}:goal`) : null } : {}),
        startDate: c.startDate,
        endDate,
      })
      .where(eq(schema.cycles.id, c.id));
    changed();
    return { ok: true, id: c.id };
  }

  const hit = await clash(user, c.projectId, c.startDate, endDate);
  if (hit) return fail(`Those dates overlap ${hit}.`);
  const n = (
    await db.select({ id: schema.cycles.id }).from(schema.cycles).where(eq(schema.cycles.projectId, c.projectId))
  ).length;
  const newId = randomUUID();
  await db.insert(schema.cycles).values({
    id: newId,
    projectId: c.projectId,
    name: encrypt(c.name || `Sprint ${n + 1}`, planCtx.cycleName(newId)),
    startDate: c.startDate,
    endDate,
    status: "planned",
    goal: c.goal ? encrypt(c.goal, `cycle:${newId}:goal`) : null,
  });
  changed();
  return { ok: true, id: newId };
}

/** Deletes a planned cycle; its tasks go back to the backlog. */
export async function deleteCycle(cycleId: string): Promise<ActionResult> {
  const user = await requireUser();
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
  if (!(await canManageProject(user, c.projectId))) return fail("Only the project owner, an admin, the Product Owner or the Scrum Master can delete sprints.");
  if (c.status !== "planned") return fail("Only planned sprints can be deleted.");
  const name = (await cycleName(c.id)) ?? "";
  const tasks = await db.select({ id: schema.tasks.id }).from(schema.tasks).where(eq(schema.tasks.cycleId, c.id));
  await db.delete(schema.cycles).where(and(eq(schema.cycles.id, c.id), eq(schema.cycles.status, "planned")));
  for (const t of tasks) {
    await recordActivity({ taskId: t.id, actorId: user.id, kind: "cycle", data: { from: c.id, to: null, fromName: name, toName: null } });
  }
  changed();
  return { ok: true };
}

export async function startCycle(cycleId: string): Promise<ActionResult> {
  const user = await requireUser();
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
  if (!(await canManageProject(user, c.projectId))) return fail("Only the project owner, an admin, the Product Owner or the Scrum Master can start sprints.");
  if (c.status !== "planned") return fail("This sprint has already started.");
  const { today } = currentPeriods(user.timezone);
  if (!(await startCycleCore(c.id, today))) return fail("Complete the active sprint before starting another.");
  changed();
  return { ok: true, id: c.id };
}

export async function completeCycle(cycleId: string): Promise<({ ok: true } & CompleteSummary) | { ok: false; error: string }> {
  const user = await requireUser();
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
  if (!(await canManageProject(user, c.projectId))) return fail("Only the project owner, an admin, the Product Owner or the Scrum Master can complete sprints.");
  const res = await completeCycleCore(c.id, user.id);
  if (!res) return fail("This sprint isn't active.");
  changed();
  return { ok: true, ...res };
}

const PlanInput = z.object({
  taskId: id,
  /** null = backlog; undefined = unchanged. */
  cycleId: id.nullable().optional(),
  /** Legacy S/M/L; also sets the matching story points. */
  size: z.enum(["s", "m", "l"]).nullable().optional(),
  points: z.number().int().min(0).max(100).nullable().optional(),
});

/**
 * Moves a one-off task into a cycle (or the backlog) and/or sets its size.
 * Any project member may plan tasks; the cycle must belong to the task's project
 * and not be completed.
 */
export async function planTask(input: z.input<typeof PlanInput>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = PlanInput.safeParse(input);
  if (!parsed.success) return fail("Invalid request.");
  const p = parsed.data;
  if (!(await canAccessTask(user, p.taskId))) return fail("Task not found.");
  const [task] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, p.taskId));
  if (!task || !task.projectId || !(await canAccessProject(user, task.projectId))) return fail("Task not found.");
  if (task.cadence !== "once") return fail("Only one-off tasks can be planned into sprints.");

  const set: Partial<typeof schema.tasks.$inferInsert> = {};
  if (p.cycleId !== undefined && p.cycleId !== task.cycleId) {
    if (p.cycleId) {
      const c = await loadCycle(p.cycleId);
      if (!c || c.projectId !== task.projectId) return fail("Sprint not found.");
      if (c.status === "completed") return fail("That sprint is already completed.");
    }
    set.cycleId = p.cycleId;
  }
  if (p.size !== undefined && p.size !== task.size) {
    set.size = p.size;
    if (p.points === undefined) set.points = p.size ? SIZE_POINTS[p.size] : null;
  }
  if (p.points !== undefined && p.points !== task.points) set.points = p.points;
  if (!Object.keys(set).length) return { ok: true, id: task.id };

  await db
    .update(schema.tasks)
    .set({ ...set, updatedAt: new Date() })
    .where(eq(schema.tasks.id, task.id));
  if ("cycleId" in set) {
    const [fromName, toName] = await Promise.all([
      task.cycleId ? cycleName(task.cycleId) : null,
      set.cycleId ? cycleName(set.cycleId) : null,
    ]);
    await recordActivity({
      taskId: task.id,
      actorId: user.id,
      kind: "cycle",
      data: { from: task.cycleId, to: set.cycleId ?? null, fromName, toName },
    });
  }
  if ("points" in set) {
    await recordActivity({ taskId: task.id, actorId: user.id, kind: "points", data: { from: task.points, to: set.points ?? null } });
  } else if ("size" in set) {
    await recordActivity({ taskId: task.id, actorId: user.id, kind: "size", data: { from: task.size, to: set.size ?? null } });
  }
  changed();
  return { ok: true, id: task.id };
}
