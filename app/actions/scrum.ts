"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { canAccessProject, canAccessTask, canManageProject, getTask } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import { canRankBacklog, canRunSprints, loadScrumSettings, loadSprintPlan, scrumCtx, type SprintPlan } from "@/lib/scrum";
import type { RetroKind } from "@/lib/db/schema";
import { saveTask, type ActionResult } from "./work";

const changed = () => revalidatePath("/", "layout");
const fail = (error: string): ActionResult => ({ ok: false, error });
const Id = z.string().uuid();
const RUN = "Only the project owner, an admin, the Product Owner or the Scrum Master can do this.";

async function loadCycle(cycleId: string) {
  if (!Id.safeParse(cycleId).success) return null;
  const [c] = await db.select().from(schema.cycles).where(eq(schema.cycles.id, cycleId));
  return c ?? null;
}

async function isMember(projectId: string, userId: string) {
  const [m] = await db
    .select({ userId: schema.projectMembers.userId })
    .from(schema.projectMembers)
    .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, userId)));
  return !!m;
}

/* ─── Project Scrum settings ──────────────────────────────────────────────── */

const SettingsInput = z.object({
  enforceDod: z.boolean().optional(),
  projectId: Id,
  productGoal: z.string().trim().max(1000, "Keep the Product Goal under 1,000 characters."),
  definitionOfDone: z.string().max(4000, "The Definition of Done is too long."),
  productOwnerId: Id.nullable(),
  scrumMasterId: Id.nullable(),
});
export type ScrumSettingsInput = z.input<typeof SettingsInput>;

export async function saveScrumSettings(input: ScrumSettingsInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = SettingsInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const s = parsed.data;
  if (!(await canManageProject(user, s.projectId))) return fail("Only the project owner or an admin can change Scrum settings.");
  for (const [who, label] of [
    [s.productOwnerId, "Product Owner"],
    [s.scrumMasterId, "Scrum Master"],
  ] as const) {
    if (who && !(await isMember(s.projectId, who))) return fail(`The ${label} must be a member of the project.`);
  }
  const dod = s.definitionOfDone
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 30)
    .join("\n");
  await db
    .update(schema.projects)
    .set({
      productGoal: s.productGoal ? encrypt(s.productGoal, scrumCtx.productGoal(s.projectId)) : null,
      definitionOfDone: dod ? encrypt(dod, scrumCtx.dod(s.projectId)) : null,
      productOwnerId: s.productOwnerId,
      scrumMasterId: s.scrumMasterId,
      ...(s.enforceDod !== undefined ? { enforceDod: s.enforceDod } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.projects.id, s.projectId));
  changed();
  return { ok: true };
}

/* ─── Backlog order ───────────────────────────────────────────────────────── */

/** Saves the product backlog order: `orderedIds` top to bottom. */
export async function rankBacklog(projectId: string, orderedIds: string[]): Promise<ActionResult> {
  const user = await requireUser();
  const list = z.array(Id).min(1).max(1000).safeParse(orderedIds);
  if (!Id.safeParse(projectId).success || !list.success) return fail("Invalid order.");
  if (!(await canRankBacklog(user, projectId))) return fail("Only the Product Owner, the project owner or an admin can order the backlog.");
  const rows = await db
    .select({ id: schema.tasks.id })
    .from(schema.tasks)
    .where(and(eq(schema.tasks.projectId, projectId), inArray(schema.tasks.id, list.data)));
  const valid = new Set(rows.map((r) => r.id));
  const ids = [...new Set(list.data)].filter((x) => valid.has(x));
  for (let i = 0; i < ids.length; i++) {
    await db.update(schema.tasks).set({ rank: (i + 1) * 1000 }).where(eq(schema.tasks.id, ids[i]));
  }
  changed();
  return { ok: true };
}

/* ─── Sprint goal, capacity, review ───────────────────────────────────────── */

export async function setSprintGoal(cycleId: string, goal: string): Promise<ActionResult> {
  const user = await requireUser();
  const text = z.string().trim().max(500, "Keep the sprint goal under 500 characters.").safeParse(goal);
  if (!text.success) return fail(text.error.issues[0].message);
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
  if (!(await canRunSprints(user, c.projectId))) return fail(RUN);
  // Scrum Guide: the Sprint Goal is fixed once the sprint starts. If it becomes obsolete, the Product Owner cancels the sprint.
  if (c.status !== "planned") return fail("The sprint goal is fixed once the sprint starts. If it no longer makes sense, the Product Owner can cancel the sprint.");
  await db
    .update(schema.cycles)
    .set({ goal: text.data ? encrypt(text.data, scrumCtx.sprintGoal(c.id)) : null })
    .where(eq(schema.cycles.id, c.id));
  changed();
  return { ok: true };
}

export async function getSprintPlan(cycleId: string): Promise<{ ok: true; data: SprintPlan } | { ok: false; error: string }> {
  const user = await requireUser();
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return { ok: false, error: "Sprint not found." };
  const plan = await loadSprintPlan(user, cycleId);
  return plan ? { ok: true, data: plan } : { ok: false, error: "Sprint not found." };
}

const CapacityInput = z.array(
  z.object({
    userId: Id,
    daysOff: z.number().int().min(0).max(30),
    hoursPerDay: z.number().min(0).max(12),
  }),
);

export async function saveCapacity(cycleId: string, rows: z.input<typeof CapacityInput>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = CapacityInput.max(200).safeParse(rows);
  if (!parsed.success) return fail("Days off must be 0–30 and hours per day 0–12.");
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
  if (!(await canRunSprints(user, c.projectId))) return fail(RUN);
  if (c.status === "completed") return fail("That sprint is over.");
  for (const r of parsed.data) {
    if (!(await isMember(c.projectId, r.userId))) continue;
    await db
      .insert(schema.sprintCapacity)
      .values({ cycleId: c.id, userId: r.userId, daysOff: r.daysOff, hoursPerDay: r.hoursPerDay })
      .onConflictDoUpdate({
        target: [schema.sprintCapacity.cycleId, schema.sprintCapacity.userId],
        set: { daysOff: r.daysOff, hoursPerDay: r.hoursPerDay },
      });
  }
  changed();
  return { ok: true };
}

export async function saveSprintReview(cycleId: string, input: { goalMet: boolean | null; notes: string }): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = z.object({ goalMet: z.boolean().nullable(), notes: z.string().max(10000, "The review notes are too long.") }).safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
  if (!(await canRunSprints(user, c.projectId))) return fail(RUN);
  if (c.status === "planned") return fail("Review a sprint once it has started.");
  const notes = parsed.data.notes.trim();
  await db
    .update(schema.cycles)
    .set({ goalMet: parsed.data.goalMet, reviewNotes: notes ? encrypt(notes, scrumCtx.review(c.id)) : null })
    .where(eq(schema.cycles.id, c.id));
  changed();
  return { ok: true };
}

/* ─── Retrospective ───────────────────────────────────────────────────────── */

const KINDS = ["went_well", "to_improve", "action"] as const;

export async function addRetroItem(cycleId: string, kind: RetroKind, text: string): Promise<ActionResult> {
  const user = await requireUser();
  const t = z.string().trim().min(1, "Write something first.").max(500, "Keep it under 500 characters.").safeParse(text);
  if (!t.success) return fail(t.error.issues[0].message);
  if (!z.enum(KINDS).safeParse(kind).success) return fail("Invalid column.");
  const c = await loadCycle(cycleId);
  if (!c || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
  if (c.status === "planned") return fail("Hold the retrospective once the sprint has started.");
  const id = randomUUID();
  await db.insert(schema.retroItems).values({ id, cycleId: c.id, kind, text: encrypt(t.data, scrumCtx.retro(id)), authorId: user.id });
  changed();
  return { ok: true, id };
}

async function loadRetroItem(itemId: string) {
  if (!Id.safeParse(itemId).success) return null;
  const [r] = await db
    .select({ item: schema.retroItems, projectId: schema.cycles.projectId })
    .from(schema.retroItems)
    .innerJoin(schema.cycles, eq(schema.retroItems.cycleId, schema.cycles.id))
    .where(eq(schema.retroItems.id, itemId));
  return r ?? null;
}

export async function deleteRetroItem(itemId: string): Promise<ActionResult> {
  const user = await requireUser();
  const r = await loadRetroItem(itemId);
  if (!r || !(await canAccessProject(user, r.projectId))) return fail("Card not found.");
  if (r.item.authorId !== user.id && !(await canRunSprints(user, r.projectId))) return fail("Only the person who wrote it or the Scrum Master can remove it.");
  await db.delete(schema.retroItems).where(eq(schema.retroItems.id, r.item.id));
  changed();
  return { ok: true };
}

export async function toggleRetroVote(itemId: string): Promise<ActionResult> {
  const user = await requireUser();
  const r = await loadRetroItem(itemId);
  if (!r || !(await canAccessProject(user, r.projectId))) return fail("Card not found.");
  const where = and(eq(schema.retroVotes.itemId, r.item.id), eq(schema.retroVotes.userId, user.id));
  const [had] = await db.select().from(schema.retroVotes).where(where);
  if (had) await db.delete(schema.retroVotes).where(where);
  else await db.insert(schema.retroVotes).values({ itemId: r.item.id, userId: user.id }).onConflictDoNothing();
  changed();
  return { ok: true };
}

/** Turns a retro action into a task: in the next planned sprint if there is one, else the backlog. */
export async function retroActionToTask(itemId: string, text: string): Promise<ActionResult> {
  const user = await requireUser();
  const r = await loadRetroItem(itemId);
  if (!r || !(await canAccessProject(user, r.projectId))) return fail("Card not found.");
  if (r.item.kind !== "action") return fail("Only actions can become tasks.");
  if (r.item.taskId) return fail("This action is already a task.");
  const title = text.trim().slice(0, 200);
  if (!title) return fail("The action is empty.");
  const res = await saveTask({ title, projectId: r.projectId, cadence: "once", status: "todo", priority: "medium", workType: "task" });
  if (!res.ok || !res.id) return res.ok ? fail("Couldn't create the task.") : res;
  const [next] = await db
    .select({ id: schema.cycles.id, startDate: schema.cycles.startDate })
    .from(schema.cycles)
    .where(and(eq(schema.cycles.projectId, r.projectId), eq(schema.cycles.status, "planned")))
    .orderBy(schema.cycles.startDate)
    .limit(1);
  if (next) {
    await db.update(schema.tasks).set({ cycleId: next.id }).where(eq(schema.tasks.id, res.id));
    await recordActivity({ taskId: res.id, actorId: user.id, kind: "cycle", data: { from: null, to: next.id } });
  }
  await db.update(schema.retroItems).set({ taskId: res.id }).where(eq(schema.retroItems.id, r.item.id));
  changed();
  return { ok: true, id: res.id };
}

/* ─── Definition of Done ticks ────────────────────────────────────────────── */

export async function getDodState(taskId: string): Promise<
  { ok: true; data: { items: { key: string; text: string; checked: boolean }[]; status: string; applies: boolean } } | { ok: false; error: string }
> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return { ok: false, error: "Task not found." };
  const task = await getTask(user, taskId);
  if (!task?.projectId || task.cadence !== "once" || task.type === "subtask") {
    return { ok: true, data: { items: [], status: task?.status ?? "todo", applies: false } };
  }
  const settings = await loadScrumSettings(task.projectId);
  const checks = await db.select().from(schema.taskDodChecks).where(eq(schema.taskDodChecks.taskId, taskId));
  const done = new Set(checks.map((c) => c.itemKey));
  return {
    ok: true,
    data: { items: settings.dod.map((d) => ({ ...d, checked: done.has(d.key) })), status: task.status, applies: settings.dod.length > 0 },
  };
}

export async function setDodCheck(taskId: string, itemKey: string, checked: boolean): Promise<ActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !/^[0-9a-f]{16}$/.test(itemKey)) return fail("Invalid item.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  if (checked) {
    await db.insert(schema.taskDodChecks).values({ taskId, itemKey, userId: user.id }).onConflictDoNothing();
  } else {
    await db.delete(schema.taskDodChecks).where(and(eq(schema.taskDodChecks.taskId, taskId), eq(schema.taskDodChecks.itemKey, itemKey)));
  }
  return { ok: true };
}
