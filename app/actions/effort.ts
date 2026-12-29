"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { canAccessTask, canManageProject, getTask, listTasks } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import { CHILD_TYPES, MAX_ESTIMATE_MINUTES, MAX_POINTS, SUBTASK_NEEDS_PARENT, TASK_TYPE_LABEL, canBeParentOf, isTaskType, parseEstimate } from "@/lib/effort";
import { loggedMinutesByTask, rollUp, type EffortTotals } from "@/lib/effort-data";
import type { BurndownUnit, TaskType } from "@/lib/db/schema";

export type ParentOption = { id: string; key: string; title: string; type: TaskType };
export type ChildView = { id: string; key: string; title: string; type: TaskType; status: string; points: number | null; estimateMinutes: number | null; logged: number };
export type EffortData = {
  type: TaskType;
  points: number | null;
  estimateMinutes: number | null;
  remainingMinutes: number | null;
  /** Time logged on this task itself. */
  logged: number;
  status: string;
  projectId: string | null;
  parent: ParentOption | null;
  /** Tasks this one could be moved under (same project, allowed type, no loops). */
  parentOptions: ParentOption[];
  children: ChildView[];
  /** This task plus everything beneath it; null when it has no children. */
  rollup: EffortTotals | null;
};
export type EffortResult = { ok: true; data: EffortData } | { ok: false; error: string };
export type EffortActionResult = { ok: true } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });
const Id = z.string().uuid();
const MAX_PARENT_OPTIONS = 300;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "a story", "an epic". */
const aType = (t: TaskType) => {
  const w = TASK_TYPE_LABEL[t].toLowerCase();
  return `${/^[aeiou]/.test(w) ? "an" : "a"} ${w}`;
}

async function load(user: CurrentUser, taskId: string) {
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return null;
  const [t] = await db
    .select({
      id: schema.tasks.id,
      projectId: schema.tasks.projectId,
      parentId: schema.tasks.parentId,
      type: schema.tasks.type,
      points: schema.tasks.points,
      estimateMinutes: schema.tasks.estimateMinutes,
      remainingMinutes: schema.tasks.remainingMinutes,
    })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  return t ?? null;
}

const touch = (taskId: string, patch: Partial<typeof schema.tasks.$inferInsert>) =>
  db.update(schema.tasks).set({ ...patch, updatedAt: new Date() }).where(eq(schema.tasks.id, taskId));

/** Ids of every task beneath `rootId` within the given list. */
function descendants(rootId: string, tasks: { id: string; parentId: string | null }[]) {
  const kids = new Map<string, string[]>();
  for (const t of tasks) if (t.parentId) kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t.id]);
  const out = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    for (const c of kids.get(stack.pop()!) ?? []) {
      if (out.has(c)) continue;
      out.add(c);
      stack.push(c);
    }
  }
  return out;
}

export async function getEffortFields(taskId: string): Promise<EffortResult> {
  const user = await requireUser();
  const task = await getTask(user, taskId);
  if (!task) return fail("Task not found.");
  const scope = task.projectId ? await listTasks(user, { projectIds: [task.projectId], includePaused: true }) : [task];
  const logged = await loggedMinutesByTask(scope.map((t) => t.id));
  const below = descendants(task.id, scope);
  const { totals, children } = rollUp(scope, logged);
  const opt = (t: (typeof scope)[number]): ParentOption => ({ id: t.id, key: t.key, title: t.title, type: t.type });
  const parent = task.parentId ? scope.find((t) => t.id === task.parentId) ?? (await getTask(user, task.parentId)) : null;
  const parentOptions = task.projectId
    ? scope
        .filter((t) => t.id !== task.id && !below.has(t.id) && canBeParentOf(t.type, task.type) && t.status !== "done")
        .sort((a, b) => (a.type === b.type ? b.number - a.number : a.type.localeCompare(b.type)))
        .slice(0, MAX_PARENT_OPTIONS)
        .map(opt)
    : [];
  const kids = (children.get(task.id) ?? [])
    .map((id) => scope.find((t) => t.id === id)!)
    .map((t) => ({ id: t.id, key: t.key, title: t.title, type: t.type, status: t.status, points: t.points, estimateMinutes: t.estimateMinutes, logged: logged.get(t.id) ?? 0 }));
  return {
    ok: true,
    data: {
      type: task.type,
      points: task.points,
      estimateMinutes: task.estimateMinutes,
      remainingMinutes: task.remainingMinutes,
      logged: logged.get(task.id) ?? 0,
      status: task.status,
      projectId: task.projectId,
      parent: parent ? opt(parent) : null,
      parentOptions,
      children: kids,
      rollup: kids.length ? totals.get(task.id) ?? null : null,
    },
  };
}

/**
 * Changes the work type. A sub-task must keep a parent that can hold it. When a sub-task
 * becomes another type and its parent can't hold that type, it leaves that parent and
 * stands alone (a story, task or bug may stand alone).
 */
export async function setTaskType(taskId: string, type: TaskType): Promise<EffortActionResult> {
  const user = await requireUser();
  if (!isTaskType(type)) return fail("Pick a type.");
  const task = await load(user, taskId);
  if (!task) return fail("Task not found.");
  if (task.type === type) return { ok: true };
  if (!task.projectId) return fail("Personal tasks are plain tasks. Move it into a project to change its type.");
  if (type === "subtask" && !task.parentId) return fail(SUBTASK_NEEDS_PARENT);
  let detach = false;
  if (task.parentId) {
    const [p] = await db.select({ type: schema.tasks.type }).from(schema.tasks).where(eq(schema.tasks.id, task.parentId));
    if (p && !canBeParentOf(p.type, type)) {
      if (task.type !== "subtask") return fail(`${cap(aType(type))} can't sit under ${aType(p.type)}. Remove the parent first.`);
      detach = true;
    }
  }
  const kids = await db.select({ type: schema.tasks.type }).from(schema.tasks).where(eq(schema.tasks.parentId, task.id));
  const bad = kids.find((k) => !CHILD_TYPES[type].includes(k.type));
  if (bad) return fail(`This has ${aType(bad.type)} under it, which ${aType(type)} can't hold.`);
  await touch(task.id, detach ? { type, parentId: null } : { type });
  await recordActivity({ taskId: task.id, actorId: user.id, kind: "type", data: { from: task.type, to: type } });
  if (detach) await recordActivity({ taskId: task.id, actorId: user.id, kind: "parent", data: { from: task.parentId, to: null, toKey: null } });
  changed();
  return { ok: true };
}

export async function setTaskPoints(taskId: string, points: number | null): Promise<EffortActionResult> {
  const user = await requireUser();
  const parsed = z.number().int().min(0).max(MAX_POINTS).nullable().safeParse(points);
  if (!parsed.success) return fail(`Story points must be a whole number from 0 to ${MAX_POINTS}.`);
  const task = await load(user, taskId);
  if (!task) return fail("Task not found.");
  if (!task.projectId && parsed.data !== null) return fail("Personal tasks have no story points.");
  if (task.points === parsed.data) return { ok: true };
  await touch(task.id, { points: parsed.data });
  await recordActivity({ taskId: task.id, actorId: user.id, kind: "points", data: { from: task.points, to: parsed.data } });
  changed();
  return { ok: true };
}

function readEstimate(input: string | null): { ok: true; minutes: number | null } | { ok: false; error: string } {
  if (input === null || !String(input).trim()) return { ok: true, minutes: null };
  const minutes = parseEstimate(String(input).slice(0, 40));
  if (minutes === null) return { ok: false, error: 'Use hours, for example "6", "6h", "1h 30m" or "2d" (a day is 8 hours).' };
  if (minutes > MAX_ESTIMATE_MINUTES) return { ok: false, error: "That's more than 1,000 hours. Split the work into smaller tasks." };
  return { ok: true, minutes };
}

/** Sets the original estimate. Text like "6h", "1h 30m", "2d"; empty clears it. */
export async function setTaskEstimate(taskId: string, input: string | null): Promise<EffortActionResult> {
  const user = await requireUser();
  const r = readEstimate(input);
  if (!r.ok) return fail(r.error);
  const task = await load(user, taskId);
  if (!task) return fail("Task not found.");
  if (task.estimateMinutes === r.minutes) return { ok: true };
  await touch(task.id, { estimateMinutes: r.minutes });
  await recordActivity({ taskId: task.id, actorId: user.id, kind: "estimate", data: { from: task.estimateMinutes, to: r.minutes } });
  changed();
  return { ok: true };
}

/** Sets the remaining effort by hand; empty goes back to "estimate minus time logged". */
export async function setTaskRemaining(taskId: string, input: string | null): Promise<EffortActionResult> {
  const user = await requireUser();
  const r = readEstimate(input);
  if (!r.ok) return fail(r.error);
  const task = await load(user, taskId);
  if (!task) return fail("Task not found.");
  if (task.remainingMinutes === r.minutes) return { ok: true };
  await touch(task.id, { remainingMinutes: r.minutes });
  await recordActivity({ taskId: task.id, actorId: user.id, kind: "remaining", data: { from: task.remainingMinutes, to: r.minutes } });
  changed();
  return { ok: true };
}

export async function setTaskParent(taskId: string, parentId: string | null): Promise<EffortActionResult> {
  const user = await requireUser();
  if (parentId !== null && !Id.safeParse(parentId).success) return fail("Invalid parent.");
  const task = await load(user, taskId);
  if (!task) return fail("Task not found.");
  if (task.parentId === parentId) return { ok: true };
  if (!parentId && task.type === "subtask") return fail("A sub-task can't stand alone. Move it under another story, task or bug, or change its type first.");
  let toKey: string | null = null;
  if (parentId) {
    if (!task.projectId) return fail("Personal tasks can't have a parent.");
    if (parentId === task.id) return fail("A task can't be its own parent.");
    const parent = await getTask(user, parentId);
    if (!parent || parent.projectId !== task.projectId) return fail("Pick a parent from the same project.");
    if (!canBeParentOf(parent.type, task.type)) {
      return fail(`${cap(aType(task.type))} can't sit under ${aType(parent.type)}.`);
    }
    // No loops: the new parent must not already be beneath this task.
    const rows = await db
      .select({ id: schema.tasks.id, parentId: schema.tasks.parentId })
      .from(schema.tasks)
      .where(eq(schema.tasks.projectId, task.projectId));
    if (descendants(task.id, rows).has(parentId)) return fail("That task is already beneath this one.");
    toKey = `${parent.key} ${parent.title}`.slice(0, 120);
  }
  await touch(task.id, { parentId });
  await recordActivity({ taskId: task.id, actorId: user.id, kind: "parent", data: { from: task.parentId, to: parentId, toKey } });
  changed();
  return { ok: true };
}

/** Type and parent together (API), checked against the final state so neither order blocks the other. */
export async function setTaskTypeAndParent(taskId: string, type: TaskType, parentId: string | null): Promise<EffortActionResult> {
  const user = await requireUser();
  if (!isTaskType(type)) return fail("Pick a type.");
  if (parentId !== null && !Id.safeParse(parentId).success) return fail("Invalid parent.");
  const task = await load(user, taskId);
  if (!task) return fail("Task not found.");
  if (type === "subtask" && !parentId) return fail(SUBTASK_NEEDS_PARENT);
  let toKey: string | null = null;
  if (parentId) {
    if (!task.projectId) return fail("Personal tasks can't have a parent.");
    if (parentId === task.id) return fail("A task can't be its own parent.");
    const parent = await getTask(user, parentId);
    if (!parent || parent.projectId !== task.projectId) return fail("Pick a parent from the same project.");
    if (!canBeParentOf(parent.type, type)) return fail(`${cap(aType(type))} can't sit under ${aType(parent.type)}.`);
    const rows = await db
      .select({ id: schema.tasks.id, parentId: schema.tasks.parentId })
      .from(schema.tasks)
      .where(eq(schema.tasks.projectId, task.projectId));
    if (descendants(task.id, rows).has(parentId)) return fail("That task is already beneath this one.");
    toKey = `${parent.key} ${parent.title}`.slice(0, 120);
  }
  const kids = await db.select({ type: schema.tasks.type }).from(schema.tasks).where(eq(schema.tasks.parentId, task.id));
  const bad = kids.find((k) => !CHILD_TYPES[type].includes(k.type));
  if (bad) return fail(`This has ${aType(bad.type)} under it, which ${aType(type)} can't hold.`);
  if (task.type === type && task.parentId === parentId) return { ok: true };
  await touch(task.id, { type, parentId });
  if (task.type !== type) await recordActivity({ taskId: task.id, actorId: user.id, kind: "type", data: { from: task.type, to: type } });
  if (task.parentId !== parentId) await recordActivity({ taskId: task.id, actorId: user.id, kind: "parent", data: { from: task.parentId, to: parentId, toKey } });
  changed();
  return { ok: true };
}

export async function setProjectBurndownUnit(projectId: string, unit: BurndownUnit): Promise<EffortActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(projectId).success || (unit !== "points" && unit !== "hours")) return fail("Invalid request.");
  if (!(await canManageProject(user, projectId))) return fail("Only the project owner or an admin can change this.");
  await db.update(schema.projects).set({ burndownUnit: unit, updatedAt: new Date() }).where(eq(schema.projects.id, projectId));
  changed();
  return { ok: true };
}
