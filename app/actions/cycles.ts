"use server";

import { SIZE_POINTS } from "@/lib/effort";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { canAccessProject, canAccessTask } from "@/lib/data";
import { canCancelSprints, canRunSprints as canManageProject } from "@/lib/scrum";
import { audit } from "@/lib/audit";
import { recordActivity } from "@/lib/activity";
import { currentPeriods } from "@/lib/periods";
import {
  completeCycleCore,
  cycleEnd,
  cycleName,
  occupiedEnd,
  overlaps,
  planCtx,
  safeDecrypt,
  startCycleCore,
  type CompleteSummary,
} from "@/lib/planning";
import type { ActionResult } from "./work";
import { setTaskRelease } from "./releases";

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
  /** The release the sprint belongs to (Tuleap: a release holds its sprints). Null = outside any release. */
  releaseId: id.nullable().optional(),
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

/** Puts every item of a sprint into the sprint's release (an item in a sprint is in its release). */
async function pullIntoRelease(actorId: string, cycleId: string, releaseId: string) {
  const rows = await db
    .select({ id: schema.tasks.id, releaseId: schema.tasks.releaseId })
    .from(schema.tasks)
    .where(and(eq(schema.tasks.cycleId, cycleId), eq(schema.tasks.cadence, "once")));
  const move = rows.filter((t) => t.releaseId !== releaseId);
  if (!move.length) return;
  await db.update(schema.tasks).set({ releaseId, updatedAt: new Date() }).where(inArray(schema.tasks.id, move.map((t) => t.id)));
  const toName = await releaseName(releaseId);
  for (const t of move) {
    await recordActivity({ taskId: t.id, actorId, kind: "release", data: { from: t.releaseId, to: releaseId, toName } });
  }
}

async function releaseName(releaseId: string) {
  const [r] = await db.select({ name: schema.releases.name }).from(schema.releases).where(eq(schema.releases.id, releaseId));
  return r ? safeDecrypt(r.name, planCtx.releaseName(releaseId)) : null;
}

export async function saveCycle(input: CycleInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = CycleInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const c = parsed.data;
  if (!(await canManageProject(user, c.projectId))) return fail("Only the project owner, an admin, the Product Owner or the Scrum Master can plan sprints.");
  const endDate = cycleEnd(c.startDate, c.weeks);
  if (c.releaseId) {
    const [r] = await db.select().from(schema.releases).where(eq(schema.releases.id, c.releaseId));
    if (!r || r.projectId !== c.projectId) return fail("Release not found.");
    if (r.status === "released") return fail("That release has shipped. Reopen it to plan sprints in it.");
  }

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
        ...(c.releaseId !== undefined ? { releaseId: c.releaseId } : {}),
      })
      .where(eq(schema.cycles.id, c.id));
    // Work in a sprint is in the sprint's release.
    if (c.releaseId && c.releaseId !== prev.releaseId) await pullIntoRelease(user.id, c.id, c.releaseId);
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
    releaseId: c.releaseId ?? null,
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
  let joinsRelease: string | null = null;
  if (p.cycleId !== undefined && p.cycleId !== task.cycleId) {
    if (p.cycleId) {
      const c = await loadCycle(p.cycleId);
      if (!c || c.projectId !== task.projectId) return fail("Sprint not found.");
      if (c.status === "completed") return fail("That sprint is already completed.");
      // Planning into a release's sprint plans it into the release too.
      if (c.releaseId && c.releaseId !== task.releaseId) {
        const [r] = await db.select({ status: schema.releases.status }).from(schema.releases).where(eq(schema.releases.id, c.releaseId));
        if (r?.status === "released") return fail("That sprint's release has shipped.");
        joinsRelease = c.releaseId;
        set.releaseId = c.releaseId;
      }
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
  if (joinsRelease) {
    await recordActivity({
      taskId: task.id,
      actorId: user.id,
      kind: "release",
      data: { from: task.releaseId, to: joinsRelease, toName: await releaseName(joinsRelease) },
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

const PlaceInput = z.object({ taskId: id, cycleId: id.nullable(), releaseId: id.nullable(), confirmed: z.boolean().optional() });

/** placeItem's answer: like ActionResult, or a request to confirm adding work to a running sprint. */
export type PlaceResult = ActionResult | { ok: false; error: string; needsConfirm: true };

/**
 * Moves a backlog item, keeping sprint and release consistent (Tuleap planning):
 * into a sprint (and so the sprint's release), into a release's backlog, or back to the top backlog.
 */
export async function placeItem(input: z.input<typeof PlaceInput>): Promise<PlaceResult> {
  const parsed = PlaceInput.safeParse(input);
  if (!parsed.success) return fail("Invalid request.");
  const { taskId, cycleId, releaseId, confirmed } = parsed.data;
  if (cycleId) {
    // Scrum: the sprint backlog can change during the sprint, but scope is negotiated, not slipped in.
    const target = await loadCycle(cycleId);
    if (target?.status === "active" && !confirmed) {
      const name = (await cycleName(cycleId)) ?? "This sprint";
      return { ok: false, error: `${name} is already running. Adding work changes its scope; agree it with the Product Owner first.`, needsConfirm: true };
    }
    return planTask({ taskId, cycleId });
  }
  const user = await requireUser();
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  const [task] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, taskId));
  if (!task) return fail("Task not found.");
  if (task.cycleId) {
    const c = await loadCycle(task.cycleId);
    if (c && c.status !== "completed") {
      const out = await planTask({ taskId, cycleId: null });
      if (!out.ok) return out;
    }
  }
  if (task.releaseId !== releaseId) {
    const res = await setTaskRelease(taskId, releaseId);
    if (!res.ok) return res;
  }
  changed();
  return { ok: true, id: taskId };
}

/**
 * Cancels a planned or active sprint whose goal no longer makes sense. Unfinished work goes back to the
 * release backlog (or the backlog); finished work stays recorded. A cancelled sprint doesn't count towards velocity.
 */
export async function cancelSprint(cycleId: string): Promise<({ ok: true; moved: number }) | { ok: false; error: string }> {
  const user = await requireUser();
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
  if (!(await canCancelSprints(user, c.projectId))) return fail("Only the Product Owner can cancel a sprint.");
  if (c.status === "completed") return fail("That sprint has already ended.");
  const now = new Date();
  const done = await db
    .update(schema.cycles)
    .set({ status: "completed", completedAt: now, cancelledAt: now })
    .where(and(eq(schema.cycles.id, c.id), ne(schema.cycles.status, "completed")))
    .returning({ id: schema.cycles.id });
  if (!done.length) return fail("That sprint has already ended.");
  const fromName = (await cycleName(c.id)) ?? "";
  const open = await db
    .select({ id: schema.tasks.id })
    .from(schema.tasks)
    .where(and(eq(schema.tasks.cycleId, c.id), eq(schema.tasks.cadence, "once"), ne(schema.tasks.status, "done")));
  if (open.length) {
    await db
      .update(schema.tasks)
      .set({ cycleId: null, ...(c.releaseId ? { releaseId: c.releaseId } : {}), updatedAt: now })
      .where(inArray(schema.tasks.id, open.map((t) => t.id)));
    for (const t of open) {
      await recordActivity({ taskId: t.id, actorId: user.id, kind: "cycle", data: { from: c.id, to: null, fromName, toName: null, cancelled: true } });
    }
  }
  await audit(user.id, "sprint.cancel", { type: "cycle", id: c.id }, fromName);
  changed();
  return { ok: true, moved: open.length };
}
