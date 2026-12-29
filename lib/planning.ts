import "server-only";
import { and, asc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt, decryptOpt } from "./crypto";
import type { CurrentUser } from "./auth";
import type { BurndownUnit, CycleStatus, GoalStatus, Priority, ReleaseStatus, TaskSize, TaskStatus, TaskType } from "./db/schema";
import { isEstimatedInPoints, pointsOf } from "./effort";
import { openWork, paceOf, placeTasks } from "./effort-data";
import { timelineForecast, type TimelineForecast } from "./timeline";
import { listTasks, type TaskView } from "./data";
import { decodeActivityData, recordActivity } from "./activity";
import { addDays, currentPeriods, dayKey, parseDay } from "./periods";

/* ─── Encryption contexts ─────────────────────────────────────────────────── */

export const planCtx = {
  cycleName: (id: string) => `cycle:${id}:name`,
  goalName: (id: string) => `goal:${id}:name`,
  goalDesc: (id: string) => `goal:${id}:description`,
  releaseName: (id: string) => `release:${id}:name`,
  releaseDesc: (id: string) => `release:${id}:description`,
  releaseNotes: (id: string) => `release:${id}:notes`,
};

/* ─── Points ──────────────────────────────────────────────────────────────── */

export { SIZE_POINTS, pointsOf } from "./effort";

/* ─── Types handed to the UI ──────────────────────────────────────────────── */

export type PlanTask = {
  id: string;
  key: string;
  title: string;
  size: TaskSize | null;
  type: TaskType;
  points: number | null;
  estimateMinutes: number | null;
  status: TaskStatus;
  /** The project's own status name (like QA), when it has its own statuses. */
  statusName?: string | null;
  priority: Priority;
  assigneeName: string | null;
  cycleId: string | null;
  goalId: string | null;
  releaseId: string | null;
  parentId: string | null;
  rank: number | null;
  cadence: TaskView["cadence"];
};

export type CycleStats = {
  taskCount: number;
  doneCount: number;
  points: number;
  donePoints: number;
  /** Tasks without a size (they count 0 points). */
  unsized: number;
};

export type CycleView = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: CycleStatus;
  completedAt: Date | null;
  /** 1–4 (derived from the dates, rounded to the nearest week). */
  weeks: 1 | 2 | 3 | 4;
  goal: string | null;
  /** The release this sprint belongs to, or null. */
  releaseId: string | null;
  /** Cancelled by the Product Owner (Scrum Guide). */
  cancelled: boolean;
  tasks: PlanTask[];
  stats: CycleStats;
};

/** A release as the Backlog's right-hand column shows it (Tuleap: planned releases on the right). */
export type ReleaseLane = {
  id: string;
  name: string;
  status: ReleaseStatus;
  startDate: string | null;
  releaseDate: string | null;
  items: number;
  points: number;
  donePoints: number;
  doneItems: number;
  /** Its sprints, earliest first. */
  sprints: { id: string; name: string; status: CycleStatus; startDate: string; endDate: string; items: number }[];
  /** Open work at the team's pace, against the release date. */
  forecast: TimelineForecast;
};

/** Where a backlog row can be sent: a sprint, a release's backlog, or the top backlog. */
export type Place = { cycleId: string | null; releaseId: string | null };

/** Which backlog is being planned: the project's top backlog, or one release's planning. */
export type BacklogScope = { kind: "top" } | { kind: "release"; releaseId: string };

export type BurndownPoint = {
  day: string;
  /** Work left at the end of the day (today: right now). */
  remaining: number;
  /** Everything in the cycle at that moment, done or not (for the burnup). */
  scope: number;
};
export type Burndown = {
  cycleId: string;
  startDate: string;
  endDate: string;
  today: string;
  /** Committed scope now (done + remaining points): the ideal line starts here. */
  scope: number;
  /** Remaining work at the end of each day, start → today (today = right now). */
  actual: BurndownPoint[];
  unit: BurndownUnit;
  /** Committed tasks with no estimate in this unit (they count 0). */
  unestimated: number;
};

export type BacklogData = {
  scope: BacklogScope;
  /** The release being planned (release scope only). */
  release: { id: string; name: string; status: ReleaseStatus; startDate: string | null; releaseDate: string | null } | null;
  /** Releases not yet shipped, for the right-hand column and the Move to menu. */
  releases: ReleaseLane[];
  today: string;
  active: CycleView | null;
  planned: CycleView[];
  completed: CycleView[];
  backlog: PlanTask[];
  backlogStats: CycleStats;
  burndown: Burndown | null;
  /** Suggested start for a new cycle (next Monday, after any existing cycle). */
  defaultStart: string;
  nextName: string;
  /** Date ranges already taken, for the client-side overlap hint. */
  taken: { id: string; name: string; startDate: string; endDate: string }[];
};

export type GoalView = {
  id: string;
  name: string;
  description: string | null;
  color: string;
  targetDate: string | null;
  status: GoalStatus;
  tasks: PlanTask[];
  doneCount: number;
  points: number;
  donePoints: number;
};

export type GoalsData = {
  today: string;
  goals: GoalView[];
  /** Project tasks that can be linked (one-off). */
  candidates: PlanTask[];
};

/* ─── Pure helpers ────────────────────────────────────────────────────────── */

export function cycleStats(tasks: Pick<PlanTask, "size" | "points" | "status">[]): CycleStats {
  let points = 0,
    donePoints = 0,
    doneCount = 0,
    unsized = 0;
  for (const t of tasks) {
    const p = pointsOf(t);
    points += p;
    if (!isEstimatedInPoints(t)) unsized++;
    if (t.status === "done") {
      doneCount++;
      donePoints += p;
    }
  }
  return { taskCount: tasks.length, doneCount, points, donePoints, unsized };
}

export const cycleEnd = (start: string, weeks: 1 | 2 | 3 | 4) => addDays(start, weeks * 7 - 1);
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86_400_000);

/** The Monday after `today` (a week ahead if today is Monday). */
export function nextMonday(today: string) {
  const dow = parseDay(today).getUTCDay(); // Sun=0
  return addDays(today, ((8 - dow) % 7) || 7);
}

/** Last day a cycle occupies: a cycle completed early frees the days after its completion. */
export function occupiedEnd(c: { endDate: string; status: CycleStatus; completedAt: Date | null }, tz: string) {
  if (c.status !== "completed" || !c.completedAt) return c.endDate;
  const done = dayKey(c.completedAt, tz);
  return done < c.endDate ? done : c.endDate;
}

export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart <= bEnd && bStart <= aEnd;

export function toPlanTask(t: TaskView): PlanTask {
  return {
    id: t.id,
    key: t.key,
    title: t.title,
    size: t.size,
    type: t.type,
    points: t.points,
    estimateMinutes: t.estimateMinutes,
    status: t.status,
    statusName: t.statusName,
    priority: t.priority,
    assigneeName: t.assigneeName,
    cycleId: t.cycleId,
    goalId: t.goalId,
    releaseId: t.releaseId,
    parentId: t.parentId,
    rank: t.rank,
    cadence: t.cadence,
  };
}

const STATUS_ORDER: Record<TaskStatus, number> = { in_progress: 0, blocked: 1, todo: 2, done: 3 };
export const byStatusThenNumber = (a: PlanTask & { number?: number }, b: PlanTask & { number?: number }) =>
  STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.key.localeCompare(b.key, undefined, { numeric: true });

/** Product backlog order: ranked first (lowest rank on top), then unranked by task number. */
export function byRank(a: { rank: number | null; key: string }, b: { rank: number | null; key: string }) {
  if (a.rank !== null && b.rank !== null && a.rank !== b.rank) return a.rank - b.rank;
  if (a.rank !== null && b.rank === null) return -1;
  if (a.rank === null && b.rank !== null) return 1;
  return a.key.localeCompare(b.key, undefined, { numeric: true });
}

/* ─── Time zones (date-only cycles, per-user "today") ─────────────────────── */

function tzOffsetMs(t: number, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(t));
  const g = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(t / 1000) * 1000;
}

/** The instant a calendar day starts in `tz`. */
export function zonedDayStart(day: string, tz: string) {
  const utc = parseDay(day).getTime();
  const off = tzOffsetMs(utc, tz);
  const guess = utc - off;
  const off2 = tzOffsetMs(guess, tz);
  return off2 === off ? guess : utc - off2;
}

/* ─── Burndown ────────────────────────────────────────────────────────────── */

type BurnTask = {
  id: string;
  size: TaskSize | null;
  points: number | null;
  estimateMinutes: number | null;
  remainingMinutes: number | null;
  status: TaskStatus;
  cycleId: string | null;
  completedAt: Date | null;
  createdAt: Date;
};
type BurnEvent = { taskId: string; kind: "cycle" | "status"; at: number; from: unknown; to: unknown };
/** Time logged on a task: `at` = end of the day it was logged for. */
type BurnLog = { taskId: string; at: number; minutes: number };

/**
 * Remaining work per day, reconstructed from `cycle` and `status` activity:
 * for each moment we replay each task's membership in the cycle and its done-ness.
 * Before a task's first recorded change we use that change's `from`; tasks without
 * history use their current state (and `completed_at` for when they were finished).
 *
 * Points: estimates are taken as they are now.
 * Hours: a task's remaining hours at a moment = (its remaining now + time logged
 * since) − 0, i.e. today matches the panel and earlier days add back the time
 * logged after them. Without an estimate a task counts 0 hours.
 */
export function burndownSeries(input: {
  cycle: { id: string; startDate: string; endDate: string };
  tasks: BurnTask[];
  events: BurnEvent[];
  logs?: BurnLog[];
  unit?: BurndownUnit;
  today: string;
  now: Date;
  tz: string;
}): Burndown {
  const { cycle, tasks, today, now, tz } = input;
  const unit = input.unit ?? "points";
  const byTask = new Map<string, { cycle: BurnEvent[]; status: BurnEvent[] }>();
  for (const e of [...input.events].sort((a, b) => a.at - b.at)) {
    const slot = byTask.get(e.taskId) ?? { cycle: [], status: [] };
    slot[e.kind].push(e);
    byTask.set(e.taskId, slot);
  }
  const logsByTask = new Map<string, BurnLog[]>();
  for (const l of input.logs ?? []) logsByTask.set(l.taskId, [...(logsByTask.get(l.taskId) ?? []), l]);
  const loggedTotal = (id: string) => (logsByTask.get(id) ?? []).reduce((n, l) => n + l.minutes, 0);
  const loggedAfter = (id: string, at: number) => (logsByTask.get(id) ?? []).reduce((n, l) => (l.at > at ? n + l.minutes : n), 0);

  const inCycleAt = (t: BurnTask, at: number) => {
    if (t.createdAt.getTime() > at) return false;
    const evs = byTask.get(t.id)?.cycle ?? [];
    const last = evs.filter((e) => e.at <= at).at(-1);
    if (last) return last.to === cycle.id;
    if (evs.length) return evs[0].from === cycle.id;
    return t.cycleId === cycle.id;
  };
  const doneAt = (t: BurnTask, at: number) => {
    const evs = byTask.get(t.id)?.status ?? [];
    const last = evs.filter((e) => e.at <= at).at(-1);
    if (last) return last.to === "done";
    if (evs.length) return evs[0].from === "done";
    if (t.status !== "done") return false;
    return t.completedAt ? t.completedAt.getTime() <= at : true;
  };
  /** Full size of a task (what it adds to scope). */
  const sizeOf = (t: BurnTask) => {
    if (unit === "points") return pointsOf(t);
    if (typeof t.estimateMinutes === "number") return t.estimateMinutes / 60;
    return typeof t.remainingMinutes === "number" ? (t.remainingMinutes + loggedTotal(t.id)) / 60 : 0;
  };
  /** Work left on a not-done task at a moment. */
  const leftAt = (t: BurnTask, at: number) => {
    if (unit === "points") return pointsOf(t);
    const nowLeft =
      typeof t.remainingMinutes === "number"
        ? t.remainingMinutes
        : typeof t.estimateMinutes === "number"
          ? Math.max(0, t.estimateMinutes - loggedTotal(t.id))
          : 0;
    if (t.status === "done" && typeof t.remainingMinutes !== "number") {
      // Done now but not at `at`: estimate minus what had been logged by then.
      return typeof t.estimateMinutes === "number" ? Math.max(0, t.estimateMinutes - (loggedTotal(t.id) - loggedAfter(t.id, at))) / 60 : 0;
    }
    return (nowLeft + loggedAfter(t.id, at)) / 60;
  };
  const round = (n: number) => Math.round(n * 10) / 10;

  const actual: BurndownPoint[] = [];
  const last = today < cycle.endDate ? today : cycle.endDate;
  for (let d = cycle.startDate; d <= last; d = addDays(d, 1)) {
    const at = d === today ? now.getTime() : zonedDayStart(addDays(d, 1), tz) - 1;
    let remaining = 0;
    let scope = 0;
    for (const t of tasks) {
      if (!inCycleAt(t, at)) continue;
      scope += sizeOf(t);
      if (!doneAt(t, at)) remaining += leftAt(t, at);
    }
    actual.push({ day: d, remaining: round(remaining), scope: round(scope) });
  }
  const committed = tasks.filter((t) => t.cycleId === cycle.id);
  const scope = round(committed.reduce((s, t) => s + sizeOf(t), 0));
  const unestimated = committed.filter((t) => (unit === "points" ? !isEstimatedInPoints(t) : t.estimateMinutes == null && t.remainingMinutes == null)).length;
  return { cycleId: cycle.id, startDate: cycle.startDate, endDate: cycle.endDate, today, scope, actual, unit, unestimated };
}

/** Loads one cycle's burndown. `projectTasks` must include every task of the project the user can see. */
export async function loadBurndown(
  cycle: { id: string; startDate: string; endDate: string },
  projectTasks: TaskView[],
  user: CurrentUser,
  today: string,
  unit: BurndownUnit = "points",
): Promise<Burndown> {
  const now = new Date();
  const ids = projectTasks.map((t) => t.id);
  const startAt = new Date(zonedDayStart(cycle.startDate, user.timezone));
  const rows = ids.length
    ? await db
        .select()
        .from(schema.taskActivity)
        .where(
          and(
            inArray(schema.taskActivity.taskId, ids),
            inArray(schema.taskActivity.kind, ["cycle", "status"]),
            gte(schema.taskActivity.createdAt, startAt),
          ),
        )
        .orderBy(asc(schema.taskActivity.createdAt))
    : [];
  const events: BurnEvent[] = rows.map((r) => {
    const data = decodeActivityData(r.id, r.data);
    return { taskId: r.taskId, kind: r.kind as "cycle" | "status", at: r.createdAt.getTime(), from: data.from, to: data.to };
  });
  const touched = new Set(events.filter((e) => e.kind === "cycle" && (e.from === cycle.id || e.to === cycle.id)).map((e) => e.taskId));
  // Points count once, at the highest pointed level (see placeTasks).
  const places = placeTasks(projectTasks);
  const tasks = projectTasks
    .filter((t) => t.cycleId === cycle.id || touched.has(t.id))
    .map((t) => ({
      id: t.id,
      size: places.get(t.id)?.covered ? null : t.size,
      points: places.get(t.id)?.covered ? 0 : t.points,
      estimateMinutes: t.estimateMinutes,
      remainingMinutes: t.remainingMinutes,
      status: t.status,
      cycleId: t.cycleId,
      completedAt: t.completedAt,
      createdAt: t.createdAt,
    }));
  let logs: BurnLog[] = [];
  if (unit === "hours" && tasks.length) {
    const entries = await db
      .select({ taskId: schema.timeEntries.taskId, day: schema.timeEntries.day, minutes: schema.timeEntries.minutes })
      .from(schema.timeEntries)
      .where(inArray(schema.timeEntries.taskId, tasks.map((t) => t.id)));
    logs = entries.map((e) => ({ taskId: e.taskId, minutes: e.minutes, at: zonedDayStart(addDays(e.day, 1), user.timezone) - 1 }));
  }
  return burndownSeries({ cycle, tasks, events, logs, unit, today, now, tz: user.timezone });
}

/* ─── Loaders (the caller has already checked project access) ─────────────── */

/** The unit a project's burndowns count in. */
export async function projectUnit(projectId: string): Promise<BurndownUnit> {
  const [p] = await db.select({ unit: schema.projects.burndownUnit }).from(schema.projects).where(eq(schema.projects.id, projectId));
  return p?.unit ?? "points";
}

async function cycleRows(projectId: string) {
  const rows = await db
    .select()
    .from(schema.cycles)
    .where(eq(schema.cycles.projectId, projectId))
    .orderBy(asc(schema.cycles.startDate));
  return rows.map((c) => ({ ...c, name: safeDecrypt(c.name, planCtx.cycleName(c.id)) }));
}

export function safeDecrypt(v: string, context: string) {
  try {
    return decrypt(v, context);
  } catch {
    return "(unreadable)";
  }
}

/** The release an item is in: its own, or the nearest parent's (an epic's stories come along). */
export function releaseOfTask<T extends { id: string; releaseId: string | null; parentId: string | null }>(t: T, byId: Map<string, T>) {
  let cur: T | undefined = t;
  for (let hops = 0; cur && hops < 10; hops++) {
    if (cur.releaseId) return cur.releaseId;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return null;
}

/**
 * Tuleap-style planning data.
 * - Top scope: the top backlog (open items in no release and no live sprint), the releases on the right,
 *   and any sprint that isn't in a release.
 * - Release scope: the release backlog (its open items not in a live sprint) and the release's sprints.
 */
export async function loadBacklog(user: CurrentUser, projectId: string, scope: BacklogScope = { kind: "top" }): Promise<BacklogData> {
  const { today } = currentPeriods(user.timezone);
  const [cycles, allTasks, releaseRows] = await Promise.all([
    cycleRows(projectId),
    listTasks(user, { projectIds: [projectId], includePaused: true }),
    db.select().from(schema.releases).where(eq(schema.releases.projectId, projectId)),
  ]);
  const oneOff = allTasks.filter((t) => t.cadence === "once");
  const byId = new Map(oneOff.map((t) => [t.id, t]));
  const status = new Map(cycles.map((c) => [c.id, c.status]));
  const inLiveSprint = (t: TaskView) => !!t.cycleId && status.has(t.cycleId) && status.get(t.cycleId) !== "completed";
  const releaseOf = (t: TaskView) => releaseOfTask(t, byId);
  const scopeRelease = scope.kind === "release" ? scope.releaseId : null;
  const inScope = cycles.filter((c) => (c.releaseId ?? null) === scopeRelease);

  const view = (c: (typeof cycles)[number]): CycleView => {
    const tasks = oneOff
      .filter((t) => t.cycleId === c.id)
      .map(toPlanTask)
      .sort(byStatusThenNumber);
    const len = daysBetween(c.startDate, c.endDate) + 1;
    return {
      id: c.id,
      name: c.name,
      startDate: c.startDate,
      endDate: c.endDate,
      status: c.status,
      completedAt: c.completedAt,
      weeks: Math.min(4, Math.max(1, Math.round(len / 7))) as 1 | 2 | 3 | 4,
      goal: c.goal ? safeDecrypt(c.goal, `cycle:${c.id}:goal`) : null,
      releaseId: c.releaseId ?? null,
      cancelled: !!c.cancelledAt,
      tasks,
      stats: cycleStats(tasks),
    };
  };

  const activeRow = inScope.find((c) => c.status === "active") ?? null;
  const active = activeRow ? view(activeRow) : null;
  const planned = inScope.filter((c) => c.status === "planned").map(view);
  const completed = inScope
    .filter((c) => c.status === "completed")
    .map(view)
    .reverse();
  // Open, not in a live sprint, and in this scope's release (top backlog: in no release).
  const backlog = oneOff
    .filter((t) => t.status !== "done" && !inLiveSprint(t) && releaseOf(t) === scopeRelease)
    .map(toPlanTask)
    .sort(byRank);

  const relName = (r: (typeof releaseRows)[number]) => safeDecrypt(r.name, planCtx.releaseName(r.id));
  const pace = paceOf(cycles, oneOff);
  const releases: ReleaseLane[] = releaseRows
    .filter((r) => r.status !== "released")
    .map((r) => {
      const items = oneOff.filter((t) => releaseOf(t) === r.id);
      const stats = cycleStats(items.map(toPlanTask));
      return {
        id: r.id,
        name: relName(r),
        status: r.status,
        startDate: r.startDate,
        releaseDate: r.releaseDate,
        items: stats.taskCount,
        doneItems: stats.doneCount,
        points: stats.points,
        donePoints: stats.donePoints,
        sprints: cycles
          .filter((c) => c.releaseId === r.id)
          .map((c) => ({
            id: c.id,
            name: c.name,
            status: c.status,
            startDate: c.startDate,
            endDate: c.endDate,
            items: oneOff.filter((t) => t.cycleId === c.id).length,
          })),
        forecast: timelineForecast({ ...openWork(items), pace, today, deadline: r.releaseDate }),
      };
    })
    .sort((a, b) => (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999") || a.name.localeCompare(b.name));
  const rel = scopeRelease ? releaseRows.find((r) => r.id === scopeRelease) : undefined;

  const taken = cycles.map((c) => ({
    id: c.id,
    name: c.name,
    startDate: c.startDate,
    endDate: occupiedEnd(c, user.timezone),
  }));
  // A new sprint starts the Monday after the last sprint anywhere in the project; in a release, not before the release starts.
  let defaultStart = nextMonday(today);
  if (rel?.startDate && rel.startDate > defaultStart) defaultStart = rel.startDate;
  const latestEnd = taken.reduce((m, c) => (c.endDate > m ? c.endDate : m), "");
  if (latestEnd >= defaultStart) defaultStart = nextMonday(latestEnd);

  return {
    scope,
    release: rel ? { id: rel.id, name: relName(rel), status: rel.status, startDate: rel.startDate, releaseDate: rel.releaseDate } : null,
    releases,
    today,
    active,
    planned,
    completed,
    backlog,
    backlogStats: cycleStats(backlog),
    burndown: activeRow ? await loadBurndown(activeRow, oneOff, user, today, await projectUnit(projectId)) : null,
    defaultStart,
    nextName: `Sprint ${cycles.length + 1}`,
    taken,
  };
}

export async function loadGoals(user: CurrentUser, projectId: string): Promise<GoalsData> {
  const { today } = currentPeriods(user.timezone);
  const [rows, allTasks] = await Promise.all([
    db.select().from(schema.goals).where(eq(schema.goals.projectId, projectId)).orderBy(asc(schema.goals.createdAt)),
    listTasks(user, { projectIds: [projectId], includePaused: true }),
  ]);
  const goals = rows.map((g): GoalView => {
    const tasks = allTasks
      .filter((t) => t.goalId === g.id)
      .map(toPlanTask)
      .sort(byStatusThenNumber);
    const s = cycleStats(tasks);
    return {
      id: g.id,
      name: safeDecrypt(g.name, planCtx.goalName(g.id)),
      description: g.description ? decryptOpt(g.description, planCtx.goalDesc(g.id)) : null,
      color: g.color,
      targetDate: g.targetDate,
      status: g.status,
      tasks,
      doneCount: s.doneCount,
      points: s.points,
      donePoints: s.donePoints,
    };
  });
  const candidates = allTasks
    .filter((t) => t.cadence === "once")
    .map(toPlanTask)
    .sort(byStatusThenNumber);
  return { today, goals, candidates };
}

/* ─── Cycle transitions (shared by actions and the daily job) ─────────────── */

export async function cycleName(id: string) {
  const [c] = await db.select({ name: schema.cycles.name }).from(schema.cycles).where(eq(schema.cycles.id, id));
  return c ? safeDecrypt(c.name, planCtx.cycleName(id)) : null;
}

/** Earliest planned sprint in the same release (or, for a sprint outside releases, outside releases), excluding `exceptId`. */
async function nextPlanned(projectId: string, releaseId: string | null, exceptId?: string) {
  const [c] = await db
    .select({ id: schema.cycles.id, name: schema.cycles.name })
    .from(schema.cycles)
    .where(
      and(
        eq(schema.cycles.projectId, projectId),
        eq(schema.cycles.status, "planned"),
        releaseId ? eq(schema.cycles.releaseId, releaseId) : isNull(schema.cycles.releaseId),
        exceptId ? ne(schema.cycles.id, exceptId) : undefined,
      ),
    )
    .orderBy(asc(schema.cycles.startDate))
    .limit(1);
  return c ? { id: c.id, name: safeDecrypt(c.name, planCtx.cycleName(c.id)) } : null;
}

/**
 * Starts a planned cycle if no other cycle in the project is active (one atomic
 * UPDATE, so two clicks or a click racing the cron can't make two active cycles).
 * Starting early moves the sprint to start `today`, keeping its length.
 */
export async function startCycleCore(cycleId: string, today: string): Promise<boolean> {
  const rows = await db
    .update(schema.cycles)
    .set({
      status: "active",
      startedAt: new Date(),
      startDate: sql`least(${schema.cycles.startDate}, ${today}::date)`,
      // Starting early keeps the sprint's length: the end moves back by the same number of days.
      endDate: sql`${schema.cycles.endDate} - greatest(0, ${schema.cycles.startDate} - ${today}::date)`,
    })
    .where(
      and(
        eq(schema.cycles.id, cycleId),
        eq(schema.cycles.status, "planned"),
        sql`not exists (select 1 from ${schema.cycles} c2 where c2.project_id = ${schema.cycles.projectId} and c2.status = 'active')`,
      ),
    )
    .returning({ id: schema.cycles.id });
  return rows.length > 0;
}

export type CompleteSummary = { done: number; moved: number; toCycleId: string | null; toName: string | null };

/**
 * Completes an active cycle. Its unfinished one-off tasks roll to the next planned
 * cycle (or the backlog if there is none); each move is recorded as `cycle` activity.
 * Returns null if the cycle wasn't active (already completed by someone else).
 */
export async function completeCycleCore(cycleId: string, actorId: string | null, now = new Date()): Promise<CompleteSummary | null> {
  const [done] = await db
    .update(schema.cycles)
    .set({ status: "completed", completedAt: now })
    .where(and(eq(schema.cycles.id, cycleId), eq(schema.cycles.status, "active")))
    .returning({ projectId: schema.cycles.projectId, name: schema.cycles.name, releaseId: schema.cycles.releaseId });
  if (!done) return null;
  const fromName = safeDecrypt(done.name, planCtx.cycleName(cycleId));
  // Unfinished work goes to the release's next sprint; with none, back to the release backlog (it stays in the release).
  const target = await nextPlanned(done.projectId, done.releaseId ?? null, cycleId);

  const unfinished = await db
    .select({ id: schema.tasks.id })
    .from(schema.tasks)
    .where(and(eq(schema.tasks.cycleId, cycleId), eq(schema.tasks.cadence, "once"), ne(schema.tasks.status, "done")));
  const [{ n: doneCount }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.tasks)
    .where(and(eq(schema.tasks.cycleId, cycleId), eq(schema.tasks.status, "done")));

  if (unfinished.length) {
    await db
      .update(schema.tasks)
      .set({ cycleId: target?.id ?? null, ...(done.releaseId ? { releaseId: done.releaseId } : {}), updatedAt: now })
      .where(inArray(schema.tasks.id, unfinished.map((t) => t.id)));
    for (const t of unfinished) {
      await recordActivity({
        taskId: t.id,
        actorId,
        kind: "cycle",
        data: { from: cycleId, to: target?.id ?? null, fromName, toName: target?.name ?? null, rollover: true },
      });
    }
  }
  return { done: doneCount, moved: unfinished.length, toCycleId: target?.id ?? null, toName: target?.name ?? null };
}

/** Projects with their owner's time zone (cycle dates are read in it). */
export async function projectsWithCycles(statuses: CycleStatus[]) {
  return db
    .selectDistinct({ projectId: schema.cycles.projectId, timezone: schema.users.timezone })
    .from(schema.cycles)
    .innerJoin(schema.projects, eq(schema.cycles.projectId, schema.projects.id))
    .leftJoin(schema.users, eq(schema.projects.ownerId, schema.users.id))
    .where(
and(inArray(schema.cycles.status, statuses), ne(schema.projects.status, "archived")),
    );
}
