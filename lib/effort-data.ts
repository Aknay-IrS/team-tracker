import "server-only";
import { inArray, sql } from "drizzle-orm";
import { db, schema } from "./db";
import type { TaskView } from "./data";
import { isEstimatedInPoints, pointsOf, remainingOf } from "./effort";
import { paceFrom, type Pace } from "./timeline";

/** Minutes logged per task (all time). */
export async function loggedMinutesByTask(taskIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!taskIds.length) return out;
  for (let i = 0; i < taskIds.length; i += 500) {
    const rows = await db
      .select({ taskId: schema.timeEntries.taskId, minutes: sql<number>`coalesce(sum(${schema.timeEntries.minutes}), 0)::int` })
      .from(schema.timeEntries)
      .where(inArray(schema.timeEntries.taskId, taskIds.slice(i, i + 500)))
      .groupBy(schema.timeEntries.taskId);
    for (const r of rows) out.set(r.taskId, Number(r.minutes));
  }
  return out;
}

/** Effort totals for one task or a group of tasks. Minutes throughout. */
export type EffortTotals = {
  tasks: number;
  done: number;
  points: number;
  donePoints: number;
  /** Tasks without story points. */
  unpointed: number;
  estimate: number;
  logged: number;
  /** Remaining across tasks that have an estimate (or a remaining set by hand). */
  remaining: number;
  /** Tasks with neither an estimate nor a remaining value. */
  unestimated: number;
  /** Time logged on tasks without an estimate (can't be compared). */
  loggedUnestimated: number;
};

export const emptyTotals = (): EffortTotals => ({
  tasks: 0,
  done: 0,
  points: 0,
  donePoints: 0,
  unpointed: 0,
  estimate: 0,
  logged: 0,
  remaining: 0,
  unestimated: 0,
  loggedUnestimated: 0,
});

type EffortTask = Pick<TaskView, "status" | "points" | "size" | "estimateMinutes" | "remainingMinutes">;

/** Where a task sits: under a parent that already has points, and/or holding other tasks. */
export type TaskPlace = { covered: boolean; container: boolean };

/**
 * Story points count once, at the highest level that has them: a story's 5
 * points already cover its tasks, so points on tasks beneath a pointed task
 * are ignored. Tasks that hold other tasks aren't flagged "without points" or
 * "without an estimate"; their children carry those.
 */
export function placeTasks(tasks: { id: string; parentId: string | null; points?: number | null; size?: TaskView["size"] }[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const parents = new Set(tasks.map((t) => t.parentId).filter((id): id is string => !!id && byId.has(id)));
  const out = new Map<string, TaskPlace>();
  for (const t of tasks) {
    let covered = false;
    const seen = new Set([t.id]);
    for (let p = t.parentId ? byId.get(t.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
      seen.add(p.id);
      if (isEstimatedInPoints(p)) {
        covered = true;
        break;
      }
    }
    out.set(t.id, { covered, container: parents.has(t.id) });
  }
  return out;
}

/** The points a task adds to totals and burndowns. */
export const countedPoints = (t: { points?: number | null; size?: TaskView["size"] }, place?: TaskPlace) => (place?.covered ? 0 : pointsOf(t));

export function addTask(into: EffortTotals, t: EffortTask, logged: number, place?: TaskPlace): EffortTotals {
  const p = countedPoints(t, place);
  into.tasks++;
  into.points += p;
  if (!isEstimatedInPoints(t) && !place?.covered && !place?.container) into.unpointed++;
  if (t.status === "done") {
    into.done++;
    into.donePoints += p;
  }
  into.logged += logged;
  const left = remainingOf(t, logged);
  if (typeof t.estimateMinutes === "number") into.estimate += t.estimateMinutes;
  if (left === null) {
    if (!place?.container) into.unestimated++;
    into.loggedUnestimated += logged;
  } else into.remaining += left;
  return into;
}

export function mergeTotals(a: EffortTotals, b: EffortTotals): EffortTotals {
  const out = { ...a };
  for (const k of Object.keys(b) as (keyof EffortTotals)[]) out[k] += b[k];
  return out;
}

/**
 * Totals for each task including everything beneath it (children, their
 * children…). Parent links that would loop are ignored.
 */
export function rollUp(tasks: (EffortTask & { id: string; parentId: string | null })[], logged: Map<string, number>, places = placeTasks(tasks)) {
  const children = new Map<string, string[]>();
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const t of tasks) if (t.parentId && byId.has(t.parentId)) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t.id]);
  const memo = new Map<string, EffortTotals>();
  const visit = (id: string, path: Set<string>): EffortTotals => {
    const hit = memo.get(id);
    if (hit) return hit;
    const t = byId.get(id)!;
    let total = addTask(emptyTotals(), t, logged.get(id) ?? 0, places.get(id));
    path.add(id);
    for (const c of children.get(id) ?? []) if (!path.has(c)) total = mergeTotals(total, visit(c, path));
    path.delete(id);
    memo.set(id, total);
    return total;
  };
  for (const t of tasks) visit(t.id, new Set());
  return { totals: memo, children };
}

/* ─── Pace and open work (forecasts against deadlines) ────────────────────── */

type PaceTask = { id: string; parentId: string | null; points?: number | null; size?: TaskView["size"]; status: TaskView["status"]; cycleId: string | null; cadence: TaskView["cadence"] };

/** The team's pace in a project: done points of the last finished (not cancelled) sprints, and their length. */
export function paceOf(
  cycles: { id: string; status: string; startDate: string; endDate: string; cancelledAt?: Date | null }[],
  tasks: PaceTask[],
): Pace {
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const places = placeTasks(oneOff);
  const done = cycles.filter((c) => c.status === "completed" && !c.cancelledAt).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const velocities = done.map((c) =>
    oneOff.filter((t) => t.cycleId === c.id && t.status === "done").reduce((s, t) => s + countedPoints(t, places.get(t.id)), 0),
  );
  const lengths = done.map((c) => Math.round((Date.parse(c.endDate) - Date.parse(c.startDate)) / 86_400_000) + 1);
  return paceFrom(velocities, lengths);
}

/** Open points (counted once at the highest pointed level) and open items with no points, among `tasks`. */
export function openWork(tasks: { id: string; parentId: string | null; points?: number | null; size?: TaskView["size"]; status: TaskView["status"] }[]) {
  const places = placeTasks(tasks);
  const open = tasks.filter((t) => t.status !== "done");
  const remaining = open.reduce((s, t) => s + countedPoints(t, places.get(t.id)), 0);
  const unpointed = open.filter((t) => {
    const p = places.get(t.id);
    return !p?.covered && !p?.container && (t.points ?? null) === null && !t.size;
  }).length;
  return { remaining, unpointed };
}
