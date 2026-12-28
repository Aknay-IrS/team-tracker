import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db, schema } from "./db";
import { decryptOpt } from "./crypto";
import type { CurrentUser } from "./auth";
import type { CycleStatus, TaskStatus } from "./db/schema";
import { canManageProject, listTasks, type TaskView } from "./data";
import { countedPoints, placeTasks } from "./effort-data";
import { decodeActivityData } from "./activity";
import { addDays, currentPeriods, dayKey, parseDay } from "./periods";
import { daysBetween, planCtx, safeDecrypt } from "./planning";

/* ─── Encryption contexts ─────────────────────────────────────────────────── */

export const scrumCtx = {
  productGoal: (projectId: string) => `project:${projectId}:product_goal`,
  dod: (projectId: string) => `project:${projectId}:definition_of_done`,
  sprintGoal: (cycleId: string) => `cycle:${cycleId}:goal`,
  review: (cycleId: string) => `cycle:${cycleId}:review_notes`,
  retro: (itemId: string) => `retro:${itemId}:text`,
};

/* ─── Roles ───────────────────────────────────────────────────────────────── */

export type ScrumRoles = { productOwnerId: string | null; scrumMasterId: string | null };

export async function projectRoles(projectId: string): Promise<ScrumRoles> {
  const [p] = await db
    .select({ productOwnerId: schema.projects.productOwnerId, scrumMasterId: schema.projects.scrumMasterId })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  return p ?? { productOwnerId: null, scrumMasterId: null };
}

/** Plan, start and complete sprints: owner, admin, Product Owner or Scrum Master. */
export async function canRunSprints(user: CurrentUser, projectId: string) {
  if (await canManageProject(user, projectId)) return true;
  const r = await projectRoles(projectId);
  return r.productOwnerId === user.id || r.scrumMasterId === user.id;
}

/** Scrum Guide: only the Product Owner may cancel a sprint (owner or admin when the project has no Product Owner). */
export async function canCancelSprints(user: CurrentUser, projectId: string) {
  const roles = await projectRoles(projectId);
  if (roles.productOwnerId) return roles.productOwnerId === user.id;
  return canManageProject(user, projectId);
}

/** Order the product backlog: owner, admin or Product Owner. */
export async function canRankBacklog(user: CurrentUser, projectId: string) {
  if (await canManageProject(user, projectId)) return true;
  return (await projectRoles(projectId)).productOwnerId === user.id;
}

/* ─── Settings ────────────────────────────────────────────────────────────── */

export type DodItem = { key: string; text: string };
export type ScrumSettings = ScrumRoles & { productGoal: string | null; dod: DodItem[]; enforceDod: boolean };

export const dodKey = (text: string) => createHash("sha256").update(text.trim().toLowerCase()).digest("hex").slice(0, 16);

export function parseDod(raw: string | null): DodItem[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: DodItem[] = [];
  for (const line of raw.split("\n")) {
    const text = line.replace(/^\s*[-*•]\s*/, "").trim();
    if (!text) continue;
    const key = dodKey(text);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, text });
  }
  return out;
}

export async function loadScrumSettings(projectId: string): Promise<ScrumSettings> {
  const [p] = await db
    .select({
      productGoal: schema.projects.productGoal,
      definitionOfDone: schema.projects.definitionOfDone,
      productOwnerId: schema.projects.productOwnerId,
      scrumMasterId: schema.projects.scrumMasterId,
      enforceDod: schema.projects.enforceDod,
    })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  if (!p) return { productGoal: null, dod: [], productOwnerId: null, scrumMasterId: null, enforceDod: false };
  const goal = p.productGoal ? safeDecrypt(p.productGoal, scrumCtx.productGoal(projectId)) : null;
  const dod = p.definitionOfDone ? safeDecrypt(p.definitionOfDone, scrumCtx.dod(projectId)) : null;
  return { productGoal: goal, dod: parseDod(dod), productOwnerId: p.productOwnerId, scrumMasterId: p.scrumMasterId, enforceDod: p.enforceDod };
}

/* ─── Backlog order ───────────────────────────────────────────────────────── */

export { byRank } from "./planning";

/* ─── Capacity ────────────────────────────────────────────────────────────── */

/** Monday–Friday days in [start, end]. */
export function workingDays(start: string, end: string) {
  let n = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const dow = parseDay(d).getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

export type CapacityRow = { userId: string; name: string; daysOff: number; hoursPerDay: number; availableDays: number; hours: number };

export type SprintPlan = {
  cycleId: string;
  workingDays: number;
  rows: CapacityRow[];
  capacityHours: number;
  /** Points the team usually finishes (average of the last 3 completed sprints); null = no history. */
  avgVelocity: number | null;
  velocities: { name: string; points: number }[];
  /** Velocity scaled by how much of the team is available this sprint. */
  suggestedPoints: number | null;
  committedPoints: number;
  committedHours: number;
  /** Committed items without points / without an estimate. */
  unpointed: number;
  unestimated: number;
  /** Work assigned per person in the sprint (items and their children): estimate hours, points, open items. */
  load: LoadRow[];
};

export type LoadRow = { userId: string | null; name: string; hours: number; points: number; items: number; open: number };

export function capacityRows(
  members: { id: string; name: string }[],
  saved: { userId: string; daysOff: number; hoursPerDay: number }[],
  days: number,
): CapacityRow[] {
  const byUser = new Map(saved.map((s) => [s.userId, s]));
  return members.map((m) => {
    const s = byUser.get(m.id);
    const daysOff = Math.min(days, Math.max(0, s?.daysOff ?? 0));
    const hoursPerDay = s?.hoursPerDay ?? 6;
    const availableDays = days - daysOff;
    return { userId: m.id, name: m.name, daysOff, hoursPerDay, availableDays, hours: Math.round(availableDays * hoursPerDay * 10) / 10 };
  });
}

/** Done points of each completed sprint, oldest first (points counted once). */
export function sprintVelocities(
  cycles: { id: string; name: string; status: CycleStatus; startDate: string; cancelledAt?: Date | null }[],
  tasks: Pick<TaskView, "id" | "parentId" | "points" | "size" | "status" | "cycleId" | "cadence">[],
) {
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const places = placeTasks(oneOff);
  return cycles
    .filter((c) => c.status === "completed" && !c.cancelledAt) // a cancelled sprint says nothing about pace
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map((c) => ({
      id: c.id,
      name: c.name,
      points: oneOff.filter((t) => t.cycleId === c.id && t.status === "done").reduce((s, t) => s + countedPoints(t, places.get(t.id)), 0),
    }));
}

export async function loadSprintPlan(user: CurrentUser, cycleId: string): Promise<SprintPlan | null> {
  const [c] = await db.select().from(schema.cycles).where(eq(schema.cycles.id, cycleId));
  if (!c) return null;
  const [cycles, tasks, memberRows, saved] = await Promise.all([
    db.select().from(schema.cycles).where(eq(schema.cycles.projectId, c.projectId)),
    listTasks(user, { projectIds: [c.projectId], includePaused: true }),
    db
      .select({ id: schema.users.id, name: schema.users.name })
      .from(schema.projectMembers)
      .innerJoin(schema.users, eq(schema.projectMembers.userId, schema.users.id))
      .where(and(eq(schema.projectMembers.projectId, c.projectId), eq(schema.users.status, "active")))
      .orderBy(asc(schema.users.name)),
    db.select().from(schema.sprintCapacity).where(eq(schema.sprintCapacity.cycleId, cycleId)),
  ]);
  const days = workingDays(c.startDate, c.endDate);
  const rows = capacityRows(memberRows, saved, days);
  const capacityHours = Math.round(rows.reduce((s, r) => s + r.hours, 0) * 10) / 10;
  const named = cycles.map((x) => ({ ...x, name: safeDecrypt(x.name, planCtx.cycleName(x.id)) }));
  const velocities = sprintVelocities(named, tasks).slice(-8);
  const last3 = velocities.slice(-3);
  const avgVelocity = last3.length ? Math.round((last3.reduce((s, v) => s + v.points, 0) / last3.length) * 10) / 10 : null;
  const fullDays = rows.length * days;
  const availDays = rows.reduce((s, r) => s + r.availableDays, 0);
  const suggestedPoints = avgVelocity === null ? null : Math.round(avgVelocity * (fullDays ? availDays / fullDays : 1));

  const oneOff = tasks.filter((t) => t.cadence === "once");
  const places = placeTasks(oneOff);
  const committed = oneOff.filter((t) => t.cycleId === cycleId);
  let committedPoints = 0,
    committedMinutes = 0,
    unpointed = 0,
    unestimated = 0;
  for (const t of committed) {
    const place = places.get(t.id);
    committedPoints += countedPoints(t, place);
    if (place?.container) continue;
    if (t.estimateMinutes !== null) committedMinutes += t.estimateMinutes;
    else unestimated++;
    if (!place?.covered && t.points === null && !t.size) unpointed++;
  }
  // Load: the sprint's items plus everything under them, counted where the work sits.
  const inSprint = new Set(committed.map((t) => t.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of oneOff) if (t.parentId && inSprint.has(t.parentId) && !inSprint.has(t.id)) {
      inSprint.add(t.id);
      grew = true;
    }
  }
  const byPerson = new Map<string | null, LoadRow>();
  for (const t of oneOff) {
    if (!inSprint.has(t.id)) continue;
    const place = places.get(t.id);
    const row = byPerson.get(t.assigneeId) ?? { userId: t.assigneeId, name: t.assigneeName ?? "Unassigned", hours: 0, points: 0, items: 0, open: 0 };
    row.points += countedPoints(t, place);
    if (!place?.container) {
      row.hours += (t.estimateMinutes ?? 0) / 60;
      row.items++;
      if (t.status !== "done") row.open++;
    }
    byPerson.set(t.assigneeId, row);
  }
  for (const r of rows) if (!byPerson.has(r.userId)) byPerson.set(r.userId, { userId: r.userId, name: r.name, hours: 0, points: 0, items: 0, open: 0 });
  const load = [...byPerson.values()]
    .map((r) => ({ ...r, hours: Math.round(r.hours * 10) / 10 }))
    .sort((a, b) => (a.userId === null ? 1 : b.userId === null ? -1 : a.name.localeCompare(b.name)));

  return {
    load,
    cycleId,
    workingDays: days,
    rows,
    capacityHours,
    avgVelocity,
    velocities: velocities.map((v) => ({ name: v.name, points: v.points })),
    suggestedPoints,
    committedPoints,
    committedHours: Math.round((committedMinutes / 60) * 10) / 10,
    unpointed,
    unestimated,
  };
}

/* ─── Sprint report ───────────────────────────────────────────────────────── */

export type ReportItem = { id: string; key: string; title: string; type: TaskView["type"]; status: TaskStatus; points: number };
export type SprintReport = {
  committed: ReportItem[];
  added: ReportItem[];
  removed: ReportItem[];
  completed: ReportItem[];
  notCompleted: ReportItem[];
  committedPoints: number;
  addedPoints: number;
  completedPoints: number;
};

type CycleEvent = { taskId: string; at: number; from: unknown; to: unknown; rollover: boolean };

/**
 * What happened in a sprint, rebuilt from `cycle` activity: what was in it when
 * it started, what was added or removed after, and what was finished.
 */
export function buildSprintReport(input: {
  cycleId: string;
  startedAt: number;
  endedAt: number | null;
  events: CycleEvent[];
  tasks: Pick<TaskView, "id" | "key" | "title" | "type" | "status" | "cycleId" | "points" | "size" | "parentId" | "createdAt">[];
}): SprintReport {
  const { cycleId, startedAt, events, tasks } = input;
  const endedAt = input.endedAt ?? Number.POSITIVE_INFINITY;
  const places = placeTasks(tasks);
  const item = (t: (typeof tasks)[number]): ReportItem => ({
    id: t.id,
    key: t.key,
    title: t.title,
    type: t.type,
    status: t.status,
    points: countedPoints(t, places.get(t.id)),
  });
  const byTask = new Map<string, CycleEvent[]>();
  for (const e of events) byTask.set(e.taskId, [...(byTask.get(e.taskId) ?? []), e]);

  const committed: ReportItem[] = [],
    added: ReportItem[] = [],
    removed: ReportItem[] = [],
    completed: ReportItem[] = [],
    notCompleted: ReportItem[] = [];
  for (const t of tasks) {
    const evs = (byTask.get(t.id) ?? []).sort((a, b) => a.at - b.at);
    // Membership just before the start: replay events up to then; with none, the task's current sprint (if it existed).
    const before = evs.filter((e) => e.at <= startedAt);
    const after = evs.filter((e) => e.at > startedAt && e.at <= endedAt);
    let atStart: boolean;
    if (before.length) atStart = before.at(-1)!.to === cycleId;
    else if (evs.length) atStart = evs[0].from === cycleId;
    else atStart = t.cycleId === cycleId && t.createdAt.getTime() <= startedAt;
    const joinedLater = after.some((e) => e.to === cycleId);
    const leftEarly = after.some((e) => e.from === cycleId && e.to !== cycleId && !e.rollover);
    const rolledOver = evs.some((e) => e.from === cycleId && e.rollover);
    const createdInside = !evs.length && t.cycleId === cycleId && t.createdAt.getTime() > startedAt;
    const touched = atStart || joinedLater || rolledOver || createdInside || t.cycleId === cycleId;
    if (!touched) continue;
    const i = item(t);
    if (atStart) committed.push(i);
    else if (joinedLater || createdInside) added.push(i);
    const endsIn = t.cycleId === cycleId;
    if (leftEarly && !endsIn && !rolledOver) {
      removed.push(i);
      continue;
    }
    if (endsIn && t.status === "done") completed.push(i);
    else if (endsIn || rolledOver) notCompleted.push(i);
  }
  const sum = (l: ReportItem[]) => l.reduce((s, x) => s + x.points, 0);
  return {
    committed,
    added,
    removed,
    completed,
    notCompleted,
    committedPoints: sum(committed),
    addedPoints: sum(added),
    completedPoints: sum(completed),
  };
}

export async function loadSprintReport(user: CurrentUser, cycleId: string): Promise<SprintReport | null> {
  const [c] = await db.select().from(schema.cycles).where(eq(schema.cycles.id, cycleId));
  if (!c || c.status === "planned") return null;
  const tasks = (await listTasks(user, { projectIds: [c.projectId], includePaused: true })).filter((t) => t.cadence === "once");
  const ids = tasks.map((t) => t.id);
  const events: CycleEvent[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await db
      .select({ id: schema.taskActivity.id, taskId: schema.taskActivity.taskId, data: schema.taskActivity.data, createdAt: schema.taskActivity.createdAt })
      .from(schema.taskActivity)
      .where(and(inArray(schema.taskActivity.taskId, ids.slice(i, i + 500)), eq(schema.taskActivity.kind, "cycle")));
    for (const r of rows) {
      const d = decodeActivityData(r.id, r.data);
      events.push({ taskId: r.taskId, at: r.createdAt.getTime(), from: d.from ?? null, to: d.to ?? null, rollover: d.rollover === true });
    }
  }
  const startedAt = (c.startedAt ?? new Date(`${c.startDate}T00:00:00Z`)).getTime();
  return buildSprintReport({ cycleId, startedAt, endedAt: c.completedAt?.getTime() ?? null, events, tasks });
}

/* ─── Cumulative flow and forecast ────────────────────────────────────────── */

export type FlowDay = { day: string; todo: number; in_progress: number; blocked: number; done: number };

/** Items in each status at the end of each day, from `status` activity and creation dates. */
export function buildFlow(input: {
  days: string[];
  tz: string;
  tasks: { id: string; createdAt: Date; status: TaskStatus }[];
  events: { taskId: string; at: Date; from: unknown; to: unknown }[];
}): FlowDay[] {
  const STAT = new Set(["todo", "in_progress", "blocked", "done"]);
  const byTask = new Map<string, { day: string; to: TaskStatus; at: number }[]>();
  for (const e of input.events) {
    if (typeof e.to !== "string" || !STAT.has(e.to)) continue;
    byTask.set(e.taskId, [...(byTask.get(e.taskId) ?? []), { day: dayKey(e.at, input.tz), to: e.to as TaskStatus, at: e.at.getTime() }]);
  }
  return input.days.map((day) => {
    const row: FlowDay = { day, todo: 0, in_progress: 0, blocked: 0, done: 0 };
    for (const t of input.tasks) {
      if (dayKey(t.createdAt, input.tz) > day) continue;
      const evs = (byTask.get(t.id) ?? []).filter((e) => e.day <= day).sort((a, b) => a.at - b.at);
      // No status events at all: it has had its current status throughout.
      const all = byTask.get(t.id);
      const status: TaskStatus = evs.length ? evs.at(-1)!.to : all?.length ? "todo" : t.status;
      row[status]++;
    }
    return row;
  });
}

export type Forecast = {
  remainingPoints: number;
  unpointed: number;
  avgVelocity: number | null;
  sprintDays: number;
  sprintsLeft: number | null;
  finishBy: string | null;
};

export function forecast(remainingPoints: number, velocities: number[], sprintDays: number, today: string, unpointed: number): Forecast {
  const last = velocities.slice(-3).filter((v) => v > 0);
  const avg = last.length ? last.reduce((s, v) => s + v, 0) / last.length : null;
  const sprintsLeft = avg && remainingPoints > 0 ? Math.ceil(remainingPoints / avg) : remainingPoints === 0 ? 0 : null;
  return {
    remainingPoints,
    unpointed,
    avgVelocity: avg === null ? null : Math.round(avg * 10) / 10,
    sprintDays,
    sprintsLeft,
    finishBy: sprintsLeft === null ? null : addDays(today, sprintsLeft * sprintDays),
  };
}

export type ProjectFlow = { flow: FlowDay[]; forecast: Forecast };

export async function loadProjectFlow(user: CurrentUser, projectId: string, days = 30): Promise<ProjectFlow> {
  const { today } = currentPeriods(user.timezone);
  const [tasks, cycles] = await Promise.all([
    listTasks(user, { projectIds: [projectId], includePaused: true }),
    db.select().from(schema.cycles).where(eq(schema.cycles.projectId, projectId)),
  ]);
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const ids = oneOff.map((t) => t.id);
  const events: { taskId: string; at: Date; from: unknown; to: unknown }[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await db
      .select({ id: schema.taskActivity.id, taskId: schema.taskActivity.taskId, data: schema.taskActivity.data, createdAt: schema.taskActivity.createdAt })
      .from(schema.taskActivity)
      .where(and(inArray(schema.taskActivity.taskId, ids.slice(i, i + 500)), eq(schema.taskActivity.kind, "status")));
    for (const r of rows) {
      const d = decodeActivityData(r.id, r.data);
      events.push({ taskId: r.taskId, at: r.createdAt, from: d.from, to: d.to });
    }
  }
  const dayList = Array.from({ length: days }, (_, i) => addDays(today, i - days + 1));
  const flow = buildFlow({ days: dayList, tz: user.timezone, tasks: oneOff, events });

  const named = cycles.map((c) => ({ ...c, name: safeDecrypt(c.name, planCtx.cycleName(c.id)) }));
  const vel = sprintVelocities(named, oneOff).map((v) => v.points);
  const done = named.filter((c) => c.status === "completed").sort((a, b) => a.startDate.localeCompare(b.startDate)).slice(-3);
  const sprintDays = done.length ? Math.round(done.reduce((s, c) => s + daysBetween(c.startDate, c.endDate) + 1, 0) / done.length) : 14;
  const places = placeTasks(oneOff);
  const open = oneOff.filter((t) => t.status !== "done");
  const remaining = open.reduce((s, t) => s + countedPoints(t, places.get(t.id)), 0);
  const unpointed = open.filter((t) => {
    const p = places.get(t.id);
    return !p?.covered && !p?.container && t.points === null && !t.size;
  }).length;
  return { flow, forecast: forecast(remaining, vel, sprintDays, today, unpointed) };
}

/* ─── Retrospective ───────────────────────────────────────────────────────── */

export type RetroCard = {
  id: string;
  kind: "went_well" | "to_improve" | "action";
  text: string;
  authorId: string | null;
  authorName: string | null;
  votes: number;
  mine: boolean;
  taskKey: string | null;
};

export async function loadRetro(user: CurrentUser, cycleId: string): Promise<RetroCard[]> {
  const rows = await db
    .select({ item: schema.retroItems, authorName: schema.users.name })
    .from(schema.retroItems)
    .leftJoin(schema.users, eq(schema.retroItems.authorId, schema.users.id))
    .where(eq(schema.retroItems.cycleId, cycleId))
    .orderBy(asc(schema.retroItems.createdAt));
  const ids = rows.map((r) => r.item.id);
  const votes = ids.length ? await db.select().from(schema.retroVotes).where(inArray(schema.retroVotes.itemId, ids)) : [];
  const taskIds = rows.map((r) => r.item.taskId).filter((x): x is string => !!x);
  const keys = new Map<string, string>();
  if (taskIds.length) for (const t of await listTasks(user, { ids: taskIds, includePaused: true })) keys.set(t.id, t.key);
  return rows
    .map(({ item, authorName }) => ({
      id: item.id,
      kind: item.kind,
      text: safeDecrypt(item.text, scrumCtx.retro(item.id)),
      authorId: item.authorId,
      authorName,
      votes: votes.filter((v) => v.itemId === item.id).length,
      mine: votes.some((v) => v.itemId === item.id && v.userId === user.id),
      taskKey: item.taskId ? (keys.get(item.taskId) ?? null) : null,
    }))
    .sort((a, b) => b.votes - a.votes);
}

/* ─── Sprint page ─────────────────────────────────────────────────────────── */

export type SprintDetail = {
  id: string;
  projectId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: CycleStatus;
  goal: string | null;
  goalMet: boolean | null;
  reviewNotes: string | null;
  releaseId: string | null;
  cancelled: boolean;
};

export async function loadSprint(cycleId: string): Promise<SprintDetail | null> {
  const [c] = await db.select().from(schema.cycles).where(eq(schema.cycles.id, cycleId));
  if (!c) return null;
  return {
    id: c.id,
    projectId: c.projectId,
    name: safeDecrypt(c.name, planCtx.cycleName(c.id)),
    startDate: c.startDate,
    endDate: c.endDate,
    status: c.status,
    goal: decryptOpt(c.goal, scrumCtx.sprintGoal(c.id)),
    goalMet: c.goalMet,
    reviewNotes: decryptOpt(c.reviewNotes, scrumCtx.review(c.id)),
    releaseId: c.releaseId ?? null,
    cancelled: !!c.cancelledAt,
  };
}

/* ─── Team: points done per person per sprint ─────────────────────────────── */

export type TeamPoints = {
  sprints: { id: string; name: string; endDate: string }[];
  people: { userId: string | null; name: string; points: number[]; total: number }[];
};

/** Done points per assignee in each of the last finished sprints (cancelled ones left out), oldest first. */
export async function loadTeamPoints(user: CurrentUser, projectId: string, last = 6): Promise<TeamPoints> {
  const [cycles, tasks] = await Promise.all([
    db.select().from(schema.cycles).where(eq(schema.cycles.projectId, projectId)),
    listTasks(user, { projectIds: [projectId], includePaused: true }),
  ]);
  const sprints = cycles
    .filter((c) => c.status === "completed" && !c.cancelledAt)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(-last)
    .map((c) => ({ id: c.id, name: safeDecrypt(c.name, planCtx.cycleName(c.id)), endDate: c.endDate }));
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const places = placeTasks(oneOff);
  const idx = new Map(sprints.map((s, i) => [s.id, i]));
  const people = new Map<string | null, TeamPoints["people"][number]>();
  for (const t of oneOff) {
    if (t.status !== "done" || !t.cycleId || !idx.has(t.cycleId)) continue;
    const p = countedPoints(t, places.get(t.id));
    if (!p) continue;
    const row = people.get(t.assigneeId) ?? { userId: t.assigneeId, name: t.assigneeName ?? "Unassigned", points: sprints.map(() => 0), total: 0 };
    row.points[idx.get(t.cycleId)!] += p;
    row.total += p;
    people.set(t.assigneeId, row);
  }
  return {
    sprints,
    people: [...people.values()].sort((a, b) => (a.userId === null ? 1 : b.userId === null ? -1 : b.total - a.total || a.name.localeCompare(b.name))),
  };
}
