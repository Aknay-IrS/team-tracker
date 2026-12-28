import { countedPoints, placeTasks } from "./effort-data";
import "server-only";
import { and, desc, eq, gte, inArray, lt, lte, ne } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt } from "./crypto";
import type { CurrentUser } from "./auth";
import { decodeActivityData } from "./activity";
import { accessibleProjectIds, canAccessProject, ctx, listMembers, listProjects, listTasks, type TaskView } from "./data";
import { formatTaskKey } from "./key-format";
import { addDays, dayKey, formatDay, parseDay, weekBounds } from "./periods";
import { STATUS_LABEL } from "./constants";
import { appName, appUrl } from "./env";
import { brandLogoForPdf, getBrand } from "./brand";
import type { Cadence, TaskSize, TaskStatus } from "./db/schema";

/* ─── Shared helpers ──────────────────────────────────────────────────────── */

/** Encryption contexts for the rows this module reads or writes. */
export const reportCtx = {
  cycleName: (id: string) => `cycle:${id}:name`,
  goalName: (id: string) => `goal:${id}:name`,
  notificationData: (id: string) => `notification:${id}:data`,
};

export const SIZE_POINTS: Record<TaskSize, number> = { s: 1, m: 2, l: 3 };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDayKey = (s: unknown): s is string => {
  if (typeof s !== "string" || !DAY_RE.test(s)) return false;
  const d = parseDay(s);
  return !Number.isNaN(d.getTime()) && formatDay(d) === s;
};

/** Whole calendar days from `a` to `b` (day keys). */
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86_400_000);

/**
 * The "yesterday" window for a stand-up on `day`: the previous working day, plus
 * any weekend days in between (Monday → Friday..Sunday).
 */
export function previousWorkingWindow(day: string): [string, string] {
  let from = addDays(day, -1);
  while ([0, 6].includes(parseDay(from).getUTCDay())) from = addDays(from, -1);
  return [from, addDays(day, -1)];
}

/** Monday of the week containing `day`. */
export const mondayOf = (day: string) => weekBounds(day)[0];

/** A UTC instant range wide enough to cover local days [from, to] in any time zone. */
const utcCover = (from: string, to: string): [Date, Date] => [
  new Date(`${addDays(from, -1)}T00:00:00Z`),
  new Date(`${addDays(to, 2)}T00:00:00Z`),
];

const inWindow = (d: Date, tz: string, from: string, to: string) => {
  const k = dayKey(d, tz);
  return k >= from && k <= to;
};

const STATUS_NAMES = new Set<string>(["todo", "in_progress", "blocked", "done"]);
const statusName = (v: unknown) =>
  typeof v === "string" ? (STATUS_NAMES.has(v) ? STATUS_LABEL[v as TaskStatus] : v.slice(0, 60)) : "?";

export const formatMinutes = (m: number) => {
  if (!m) return "0h";
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`;
};

const shortDate = (k: string) =>
  parseDay(k).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const rangeLabel = (from: string, to: string) =>
  from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)} ${to.slice(0, 4)}`;

/** The minimal, client-safe view of a task used across stand-up and reports. */
export type TaskRef = {
  id: string;
  key: string;
  title: string;
  status: TaskStatus;
  projectId: string | null;
  projectName: string | null;
  projectColor: string | null;
  dueDate: string | null;
};

const refOf = (t: TaskView): TaskRef => ({
  id: t.id,
  key: t.key,
  title: t.title,
  status: t.status,
  projectId: t.projectId,
  projectName: t.projectName,
  projectColor: t.projectColor,
  dueDate: t.dueDate,
});

/** Open dependencies (blocking task not done) per waiting task. */
async function openDependencies(taskIds: string[]) {
  const map = new Map<string, string[]>();
  if (!taskIds.length) return map;
  const rows = await db
    .select({ taskId: schema.taskDependencies.taskId, dependsOnId: schema.taskDependencies.dependsOnId })
    .from(schema.taskDependencies)
    .innerJoin(schema.tasks, eq(schema.taskDependencies.dependsOnId, schema.tasks.id))
    .where(and(inArray(schema.taskDependencies.taskId, taskIds), ne(schema.tasks.status, "done")));
  for (const r of rows) map.set(r.taskId, [...(map.get(r.taskId) ?? []), r.dependsOnId]);
  return map;
}

/** Latest `status` activity time per task. */
async function lastStatusChange(taskIds: string[]) {
  const map = new Map<string, Date>();
  if (!taskIds.length) return map;
  const rows = await db
    .select({ taskId: schema.taskActivity.taskId, at: schema.taskActivity.createdAt })
    .from(schema.taskActivity)
    .where(and(inArray(schema.taskActivity.taskId, taskIds), eq(schema.taskActivity.kind, "status")))
    .orderBy(desc(schema.taskActivity.createdAt));
  for (const r of rows) if (!map.has(r.taskId)) map.set(r.taskId, r.at);
  return map;
}

/** Turns "waiting on" ids into keys the viewer may see, plus a count of hidden ones. */
function waitingKeys(ids: string[], visible: Map<string, TaskView>) {
  const keys = ids.map((id) => visible.get(id)?.key).filter((k): k is string => Boolean(k));
  return { waitingOn: keys, hiddenWaiting: ids.length - keys.length };
}

/* ─── Blocker radar ───────────────────────────────────────────────────────── */

export const RADAR_MIN_DAYS = 2;

export type RadarItem = {
  task: TaskRef;
  reason: "blocked" | "overdue";
  /** Both conditions hold. */
  alsoOverdue: boolean;
  days: number;
  ownerId: string | null;
  ownerName: string | null;
  assigneeName: string | null;
};

type RadarCandidate = {
  ref: TaskRef;
  cadence: Cadence;
  paused: boolean;
  updatedAt: Date;
  ownerId: string | null;
  ownerName: string | null;
  assigneeName: string | null;
};

async function computeRadar(candidates: RadarCandidate[], today: string, tz: string): Promise<RadarItem[]> {
  const open = candidates.filter((c) => c.ref.status !== "done" && !c.paused);
  const last = await lastStatusChange(open.filter((c) => c.ref.status === "blocked").map((c) => c.ref.id));
  const out: RadarItem[] = [];
  for (const c of open) {
    const blockedDays =
      c.ref.status === "blocked" ? daysBetween(dayKey(last.get(c.ref.id) ?? c.updatedAt, tz), today) : -1;
    const overdueDays = c.cadence === "once" && c.ref.dueDate ? daysBetween(c.ref.dueDate, today) : -1;
    const blocked = blockedDays >= RADAR_MIN_DAYS;
    const overdue = overdueDays >= RADAR_MIN_DAYS;
    if (!blocked && !overdue) continue;
    out.push({
      task: c.ref,
      reason: blocked ? "blocked" : "overdue",
      alsoOverdue: blocked && overdue,
      days: blocked ? blockedDays : overdueDays,
      ownerId: c.ownerId,
      ownerName: c.ownerName,
      assigneeName: c.assigneeName,
    });
  }
  return out.sort((a, b) => b.days - a.days || a.task.key.localeCompare(b.task.key));
}

async function ownersOf(projectIds: string[]) {
  const map = new Map<string, { id: string; name: string } | null>();
  if (!projectIds.length) return map;
  const rows = await db
    .select({ id: schema.projects.id, ownerId: schema.projects.ownerId, ownerName: schema.users.name })
    .from(schema.projects)
    .leftJoin(schema.users, eq(schema.projects.ownerId, schema.users.id))
    .where(inArray(schema.projects.id, projectIds));
  for (const r of rows) map.set(r.id, r.ownerId ? { id: r.ownerId, name: r.ownerName ?? "" } : null);
  return map;
}

/** Radar for the tasks a user can see (personal tasks included). */
async function radarForTasks(tasks: TaskView[], today: string, tz: string) {
  const owners = await ownersOf([...new Set(tasks.map((t) => t.projectId).filter((x): x is string => Boolean(x)))]);
  return computeRadar(
    tasks.map((t) => {
      const owner = t.projectId ? owners.get(t.projectId) : null;
      return {
        ref: refOf(t),
        cadence: t.cadence,
        paused: t.paused,
        updatedAt: t.updatedAt,
        ownerId: owner?.id ?? null,
        ownerName: owner?.name ?? null,
        assigneeName: t.assigneeName,
      };
    }),
    today,
    tz,
  );
}

/**
 * Radar across every active project (no user scope): used by the daily job.
 * Personal tasks are excluded (they have no project owner).
 */
export async function radarForAllProjects(now: Date, tz = "UTC"): Promise<RadarItem[]> {
  const rows = await db
    .select({
      task: schema.tasks,
      projectKey: schema.projects.key,
      projectName: schema.projects.name,
      projectColor: schema.projects.color,
      ownerId: schema.projects.ownerId,
    })
    .from(schema.tasks)
    .innerJoin(schema.projects, eq(schema.tasks.projectId, schema.projects.id))
    .where(
      and(
        ne(schema.tasks.status, "done"),
        eq(schema.tasks.paused, false),
        inArray(schema.projects.status, ["active", "on_hold"]),
      ),
    );
  const userIds = [
    ...new Set(rows.flatMap((r) => [r.ownerId, r.task.assigneeId]).filter((x): x is string => Boolean(x))),
  ];
  const users = userIds.length
    ? await db
        .select({ id: schema.users.id, name: schema.users.name })
        .from(schema.users)
        .where(inArray(schema.users.id, userIds))
    : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const candidates: RadarCandidate[] = rows.map(({ task: t, projectKey, projectName, projectColor, ownerId }) => ({
    ref: {
      id: t.id,
      key: formatTaskKey(projectKey, t.number),
      title: decrypt(t.title, ctx.taskTitle(t.id)),
      status: t.status,
      projectId: t.projectId,
      projectName: decrypt(projectName, ctx.projectName(t.projectId!)),
      projectColor,
      dueDate: t.dueDate,
    },
    cadence: t.cadence,
    paused: t.paused,
    updatedAt: t.updatedAt,
    ownerId,
    ownerName: ownerId ? (nameOf.get(ownerId) ?? null) : null,
    assigneeName: t.assigneeId ? (nameOf.get(t.assigneeId) ?? null) : null,
  }));
  return computeRadar(candidates, dayKey(now, tz), tz);
}

/* ─── Auto stand-up ───────────────────────────────────────────────────────── */

export type StandupPerson = {
  id: string;
  name: string;
  isViewer: boolean;
  yesterday: {
    completed: TaskRef[];
    moves: { task: TaskRef; from: string; to: string }[];
    comments: { task: TaskRef; count: number }[];
    checkins: { task: TaskRef; count: number }[];
    time: { task: TaskRef; minutes: number }[];
    totalMinutes: number;
  };
  today: { inProgress: TaskRef[]; dueToday: TaskRef[]; routines: TaskRef[] };
  blocked: { task: TaskRef; status: boolean; waitingOn: string[]; hiddenWaiting: number }[];
};

export type Standup = {
  day: string;
  today: string;
  window: [string, string];
  projectId: string | null;
  projects: { id: string; key: string; name: string; color: string }[];
  people: StandupPerson[];
  radar: RadarItem[];
};

/** Active people sharing a project with the viewer (admins: everyone active); viewer first. */
async function standupPeople(user: CurrentUser, projectId: string | null) {
  const everyone = await listMembers();
  let ids: Set<string>;
  if (projectId) {
    const rows = await db
      .select({ userId: schema.projectMembers.userId })
      .from(schema.projectMembers)
      .where(eq(schema.projectMembers.projectId, projectId));
    ids = new Set(rows.map((r) => r.userId));
  } else {
    const scope = await accessibleProjectIds(user);
    if (scope === "all") ids = new Set(everyone.map((m) => m.id));
    else {
      const rows = scope.length
        ? await db
            .select({ userId: schema.projectMembers.userId })
            .from(schema.projectMembers)
            .where(inArray(schema.projectMembers.projectId, scope))
        : [];
      ids = new Set(rows.map((r) => r.userId));
    }
  }
  ids.add(user.id);
  const people = everyone.filter((m) => ids.has(m.id));
  return [...people.filter((p) => p.id === user.id), ...people.filter((p) => p.id !== user.id)];
}

const isRemoval = (data: Record<string, unknown>) =>
  ["edit", "edited", "delete", "deleted", "remove", "removed"].includes(String(data.action ?? data.op ?? ""));

export async function buildStandup(
  user: CurrentUser,
  opts: { day?: string; projectId?: string | null; now?: Date } = {},
): Promise<Standup> {
  const tz = user.timezone;
  const today = dayKey(opts.now ?? new Date(), tz);
  const day = opts.day && isDayKey(opts.day) ? opts.day : today;
  const [from, to] = previousWorkingWindow(day);

  const allProjects = (await listProjects(user)).filter((p) => p.status !== "archived");
  const projectId = opts.projectId && allProjects.some((p) => p.id === opts.projectId) ? opts.projectId : null;
  const projects = allProjects.map((p) => ({ id: p.id, key: p.key, name: p.name, color: p.color }));

  const [people, tasks] = await Promise.all([
    standupPeople(user, projectId),
    listTasks(user, { includePaused: true, ...(projectId ? { projectIds: [projectId] } : {}) }),
  ]);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const taskIds = tasks.map((t) => t.id);
  const peopleIds = people.map((p) => p.id);
  const [lo, hi] = utcCover(from, to);

  const none = Promise.resolve([] as never[]);
  const ready = taskIds.length > 0 && peopleIds.length > 0;
  const [acts, checkins, time, todayCheckins, deps, radar] = await Promise.all([
    ready
      ? db
          .select({
            id: schema.taskActivity.id,
            taskId: schema.taskActivity.taskId,
            actorId: schema.taskActivity.actorId,
            kind: schema.taskActivity.kind,
            data: schema.taskActivity.data,
            createdAt: schema.taskActivity.createdAt,
          })
          .from(schema.taskActivity)
          .where(
            and(
              inArray(schema.taskActivity.taskId, taskIds),
              inArray(schema.taskActivity.actorId, peopleIds),
              inArray(schema.taskActivity.kind, ["status", "moved", "comment"]),
              gte(schema.taskActivity.createdAt, lo),
              lt(schema.taskActivity.createdAt, hi),
            ),
          )
          .orderBy(schema.taskActivity.createdAt)
      : none,
    ready
      ? db
          .select({
            taskId: schema.taskCheckins.taskId,
            userId: schema.taskCheckins.userId,
            completedAt: schema.taskCheckins.completedAt,
          })
          .from(schema.taskCheckins)
          .where(
            and(
              inArray(schema.taskCheckins.taskId, taskIds),
              inArray(schema.taskCheckins.userId, peopleIds),
              gte(schema.taskCheckins.completedAt, lo),
              lt(schema.taskCheckins.completedAt, hi),
            ),
          )
      : none,
    ready
      ? db
          .select({
            taskId: schema.timeEntries.taskId,
            userId: schema.timeEntries.userId,
            minutes: schema.timeEntries.minutes,
          })
          .from(schema.timeEntries)
          .where(
            and(
              inArray(schema.timeEntries.taskId, taskIds),
              inArray(schema.timeEntries.userId, peopleIds),
              gte(schema.timeEntries.day, from),
              lte(schema.timeEntries.day, to),
            ),
          )
      : none,
    (() => {
      const daily = tasks.filter((t) => t.cadence === "daily").map((t) => t.id);
      return daily.length
        ? db
            .select({ taskId: schema.taskCheckins.taskId })
            .from(schema.taskCheckins)
            .where(and(inArray(schema.taskCheckins.taskId, daily), eq(schema.taskCheckins.periodKey, day)))
        : none;
    })(),
    openDependencies(tasks.filter((t) => t.status !== "done").map((t) => t.id)),
    radarForTasks(tasks, today, tz),
  ]);

  const routineDone = new Set(todayCheckins.map((c) => c.taskId));

  const out: StandupPerson[] = people.map((p) => {
    const mine = acts.filter((a) => a.actorId === p.id && inWindow(a.createdAt, tz, from, to));
    const completed = new Map<string, TaskRef>();
    const moves = new Map<string, { task: TaskRef; from: string; to: string }>();
    const comments = new Map<string, { task: TaskRef; count: number }>();
    for (const a of mine) {
      const t = byId.get(a.taskId);
      if (!t) continue;
      const data = decodeActivityData(a.id, a.data);
      if (a.kind === "comment") {
        if (isRemoval(data)) continue;
        const c = comments.get(t.id) ?? { task: refOf(t), count: 0 };
        c.count++;
        comments.set(t.id, c);
      } else if (a.kind === "status" && data.to === "done") {
        completed.set(t.id, refOf(t));
      } else {
        const prev = moves.get(t.id);
        const toName = statusName(data.to ?? data.toName ?? data.name);
        moves.set(t.id, { task: refOf(t), from: prev?.from ?? statusName(data.from ?? data.fromName), to: toName });
      }
    }
    for (const id of completed.keys()) moves.delete(id);
    for (const [id, m] of moves) if (m.from === m.to) moves.delete(id);

    const checkinMap = new Map<string, { task: TaskRef; count: number }>();
    for (const c of checkins) {
      const t = byId.get(c.taskId);
      if (c.userId !== p.id || !t || !inWindow(c.completedAt, tz, from, to)) continue;
      const e = checkinMap.get(t.id) ?? { task: refOf(t), count: 0 };
      e.count++;
      checkinMap.set(t.id, e);
    }

    const timeMap = new Map<string, { task: TaskRef; minutes: number }>();
    for (const e of time) {
      const t = byId.get(e.taskId);
      if (e.userId !== p.id || !t) continue;
      const x = timeMap.get(t.id) ?? { task: refOf(t), minutes: 0 };
      x.minutes += e.minutes;
      timeMap.set(t.id, x);
    }

    const assigned = tasks.filter((t) => t.assigneeId === p.id && !t.paused);
    const once = assigned.filter((t) => t.cadence === "once");
    const inProgress = once.filter((t) => t.status === "in_progress");
    const dueToday = once.filter((t) => t.dueDate === day && t.status !== "done" && t.status !== "in_progress");
    const routines = assigned.filter((t) => t.cadence === "daily" && !routineDone.has(t.id));
    const blocked = assigned
      .filter((t) => t.status !== "done" && (t.status === "blocked" || deps.has(t.id)))
      .map((t) => ({ task: refOf(t), status: t.status === "blocked", ...waitingKeys(deps.get(t.id) ?? [], byId) }));

    return {
      id: p.id,
      name: p.name,
      isViewer: p.id === user.id,
      yesterday: {
        completed: [...completed.values()],
        moves: [...moves.values()],
        comments: [...comments.values()],
        checkins: [...checkinMap.values()],
        time: [...timeMap.values()].sort((a, b) => b.minutes - a.minutes),
        totalMinutes: [...timeMap.values()].reduce((n, x) => n + x.minutes, 0),
      },
      today: { inProgress: inProgress.map(refOf), dueToday: dueToday.map(refOf), routines: routines.map(refOf) },
      blocked,
    };
  });

  return { day, today, window: [from, to], projectId, projects, people: out, radar };
}

/** Is there anything at all to say for this person? */
export const personHasContent = (p: StandupPerson) =>
  p.yesterday.completed.length +
    p.yesterday.moves.length +
    p.yesterday.comments.length +
    p.yesterday.checkins.length +
    p.yesterday.time.length +
    p.today.inProgress.length +
    p.today.dueToday.length +
    p.today.routines.length +
    p.blocked.length >
  0;

const line = (t: TaskRef, extra?: string) => `• ${t.key} ${t.title}${extra ? ` (${extra})` : ""}`;

export type YesterdayTag = { kind: "done" | "moved" | "checkin" | "comments" | "time"; label: string; to?: string };

/** Yesterday's items merged per task (in first-seen order), each with its tags. */
export function yesterdayByTask(p: StandupPerson): { task: TaskRef; tags: YesterdayTag[] }[] {
  const y = p.yesterday;
  const map = new Map<string, { task: TaskRef; tags: YesterdayTag[] }>();
  const add = (task: TaskRef, tag: YesterdayTag) => {
    const e = map.get(task.id) ?? { task, tags: [] };
    e.tags.push(tag);
    map.set(task.id, e);
  };
  for (const t of y.completed) add(t, { kind: "done", label: "Done" });
  for (const m of y.moves) add(m.task, { kind: "moved", label: `${m.from} > ${m.to}`, to: m.to });
  for (const c of y.checkins) add(c.task, { kind: "checkin", label: c.count > 1 ? `Checked in ×${c.count}` : "Checked in" });
  for (const c of y.comments) add(c.task, { kind: "comments", label: `${c.count} comment${c.count === 1 ? "" : "s"}` });
  for (const x of y.time) add(x.task, { kind: "time", label: `${formatMinutes(x.minutes)} logged` });
  return [...map.values()];
}

/** Slack-friendly plain text for one person. */
export function standupPersonText(p: StandupPerson, s: Pick<Standup, "window" | "day">): string {
  const out = [`*${p.name}*`];
  const yLines = yesterdayByTask(p).map(({ task, tags }) => line(task, tags.map((t) => t.label.toLowerCase()).join(", ")));
  out.push(`_Yesterday (${rangeLabel(...s.window)})_`, ...(yLines.length ? yLines : ["• Nothing recorded"]));
  const tLines = [
    ...p.today.inProgress.map((t) => line(t, "in progress")),
    ...p.today.dueToday.map((t) => line(t, "due today")),
    ...p.today.routines.map((t) => line(t, "daily")),
  ];
  out.push("_Today_", ...(tLines.length ? tLines : ["• Nothing planned"]));
  if (p.blocked.length) {
    out.push(
      "_Blocked_",
      ...p.blocked.map((b) =>
        line(
          b.task,
          [
            b.status && "blocked",
            (b.waitingOn.length || b.hiddenWaiting) &&
              `waiting on ${[...b.waitingOn, ...(b.hiddenWaiting ? [`${b.hiddenWaiting} other`] : [])].join(", ")}`,
          ]
            .filter(Boolean)
            .join(", "),
        ),
      ),
    );
  }
  return out.join("\n");
}

export function standupText(s: Standup): string {
  const head = `*Stand-up for ${rangeLabel(s.day, s.day)} ${s.day.slice(0, 4)}*`;
  const radar = s.radar.length
    ? [
        "*Blocker radar*",
        ...s.radar.map((r) => line(r.task, `${r.reason} ${r.days}d${r.assigneeName ? `, ${r.assigneeName}` : ""}`)),
      ].join("\n")
    : "";
  return [head, radar, ...s.people.filter(personHasContent).map((p) => standupPersonText(p, s))]
    .filter(Boolean)
    .join("\n\n");
}

/* ─── Weekly (Friday) report ──────────────────────────────────────────────── */

export type ReportTask = TaskRef & { assigneeName: string | null; size: TaskSize | null; completedOn: string | null; cadence: Cadence };

export type WeeklyReport = {
  project: { id: string; key: string; name: string; color: string; ownerId: string | null; ownerName: string | null };
  week: { from: string; to: string };
  today: string;
  generatedAt: string;
  completed: ReportTask[];
  inProgress: ReportTask[];
  blocked: (ReportTask & { isBlocked: boolean; waitingOn: string[] })[];
  created: ReportTask[];
  overdue: ReportTask[];
  hours: { userId: string | null; name: string; minutes: number }[];
  totalMinutes: number;
  cycle: {
    id: string;
    name: string;
    status: "planned" | "active" | "completed";
    startDate: string;
    endDate: string;
    totalPoints: number;
    donePoints: number;
    totalTasks: number;
    doneTasks: number;
    unsized: number;
  } | null;
  goals: { id: string; name: string; color: string; status: "active" | "done"; targetDate: string | null; total: number; done: number }[];
};

/**
 * Weekly report for one project, with no access check (callers check).
 * `monday` is normalised to the Monday of its week; days are seen in `tz`.
 */
export async function computeWeeklyReport(projectId: string, monday: string, tz: string, now = new Date()): Promise<WeeklyReport | null> {
  const [from, to] = weekBounds(monday);
  const today = dayKey(now, tz);
  const [p] = await db
    .select({ project: schema.projects, ownerName: schema.users.name })
    .from(schema.projects)
    .leftJoin(schema.users, eq(schema.projects.ownerId, schema.users.id))
    .where(eq(schema.projects.id, projectId));
  if (!p) return null;
  const project = {
    id: p.project.id,
    key: p.project.key,
    name: decrypt(p.project.name, ctx.projectName(p.project.id)),
    color: p.project.color,
    ownerId: p.project.ownerId,
    ownerName: p.ownerName,
  };

  const rows = await db
    .select({ task: schema.tasks, assigneeName: schema.users.name })
    .from(schema.tasks)
    .leftJoin(schema.users, eq(schema.tasks.assigneeId, schema.users.id))
    .where(eq(schema.tasks.projectId, projectId));
  const tasks = rows.map(({ task: t, assigneeName }) => ({
    raw: t,
    ref: {
      id: t.id,
      key: formatTaskKey(project.key, t.number),
      title: decrypt(t.title, ctx.taskTitle(t.id)),
      status: t.status,
      projectId: t.projectId,
      projectName: project.name,
      projectColor: project.color,
      dueDate: t.dueDate,
      assigneeName,
      size: t.size,
      cadence: t.cadence,
      completedOn: t.completedAt ? dayKey(t.completedAt, tz) : null,
    } satisfies ReportTask,
  }));
  const ids = tasks.map((t) => t.raw.id);
  const keyOf = new Map(tasks.map((t) => [t.raw.id, t.ref.key]));

  const [deps, time, cycles, goals] = await Promise.all([
    openDependencies(tasks.filter((t) => t.raw.status !== "done").map((t) => t.raw.id)),
    ids.length
      ? db
          .select({ userId: schema.timeEntries.userId, name: schema.users.name, minutes: schema.timeEntries.minutes })
          .from(schema.timeEntries)
          .leftJoin(schema.users, eq(schema.timeEntries.userId, schema.users.id))
          .where(
            and(inArray(schema.timeEntries.taskId, ids), gte(schema.timeEntries.day, from), lte(schema.timeEntries.day, to)),
          )
      : Promise.resolve([]),
    db.select().from(schema.cycles).where(eq(schema.cycles.projectId, projectId)),
    db.select().from(schema.goals).where(eq(schema.goals.projectId, projectId)),
  ]);

  const byOrder = (a: ReportTask, b: ReportTask) => a.key.localeCompare(b.key, undefined, { numeric: true });
  const live = tasks.filter((t) => !t.raw.paused);
  const completed = tasks
    .filter((t) => t.raw.status === "done" && t.ref.completedOn && t.ref.completedOn >= from && t.ref.completedOn <= to)
    .map((t) => t.ref)
    .sort((a, b) => (a.completedOn ?? "").localeCompare(b.completedOn ?? "") || byOrder(a, b));
  const inProgress = live.filter((t) => t.raw.status === "in_progress").map((t) => t.ref).sort(byOrder);
  const blocked = live
    .filter((t) => t.raw.status !== "done" && (t.raw.status === "blocked" || deps.has(t.raw.id)))
    .map((t) => ({
      ...t.ref,
      isBlocked: t.raw.status === "blocked",
      waitingOn: (deps.get(t.raw.id) ?? []).map((id) => keyOf.get(id) ?? "another project"),
    }))
    .sort(byOrder);
  const created = tasks
    .filter((t) => inWindow(t.raw.createdAt, tz, from, to))
    .map((t) => t.ref)
    .sort(byOrder);
  const dueBefore = today <= to ? today : addDays(to, 1);
  const overdue = live
    .filter((t) => t.raw.cadence === "once" && t.raw.status !== "done" && t.raw.dueDate && t.raw.dueDate < dueBefore)
    .map((t) => t.ref)
    .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));

  const hoursMap = new Map<string, { userId: string | null; name: string; minutes: number }>();
  for (const e of time) {
    const k = e.userId ?? "former";
    const h = hoursMap.get(k) ?? { userId: e.userId, name: e.name ?? "Former member", minutes: 0 };
    h.minutes += e.minutes;
    hoursMap.set(k, h);
  }
  const hours = [...hoursMap.values()].sort((a, b) => b.minutes - a.minutes);

  const cycleRow =
    cycles.find((c) => c.status === "active") ??
    cycles
      .filter((c) => c.startDate <= to && c.endDate >= from)
      .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  let cycle: WeeklyReport["cycle"] = null;
  if (cycleRow) {
    const inCycle = tasks.filter((t) => t.raw.cycleId === cycleRow.id);
    // Points count once, at the highest pointed level (same rule as burndowns).
    const places = placeTasks(tasks.map((t) => t.raw));
    const pts = (list: typeof inCycle) => list.reduce((n, t) => n + countedPoints(t.raw, places.get(t.raw.id)), 0);
    const done = inCycle.filter((t) => t.raw.status === "done");
    cycle = {
      id: cycleRow.id,
      name: safeDecrypt(cycleRow.name, reportCtx.cycleName(cycleRow.id)) ?? "Sprint",
      status: cycleRow.status,
      startDate: cycleRow.startDate,
      endDate: cycleRow.endDate,
      totalPoints: pts(inCycle),
      donePoints: pts(done),
      totalTasks: inCycle.length,
      doneTasks: done.length,
      unsized: inCycle.filter((t) => !t.raw.size).length,
    };
  }

  const goalViews = goals
    .map((g) => {
      const linked = tasks.filter((t) => t.raw.goalId === g.id);
      return {
        id: g.id,
        name: safeDecrypt(g.name, reportCtx.goalName(g.id)) ?? "Goal",
        color: g.color,
        status: g.status,
        targetDate: g.targetDate,
        total: linked.length,
        done: linked.filter((t) => t.raw.status === "done").length,
      };
    })
    .sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "active" ? -1 : 1));

  return {
    project,
    week: { from, to },
    today,
    generatedAt: now.toISOString(),
    completed,
    inProgress,
    blocked,
    created,
    overdue,
    hours,
    totalMinutes: hours.reduce((n, h) => n + h.minutes, 0),
    cycle,
    goals: goalViews,
  };
}

function safeDecrypt(value: string, context: string): string | null {
  try {
    return decrypt(value, context);
  } catch {
    return null;
  }
}

/** Weekly report for a project the user can access, else null. */
export async function buildWeeklyReport(user: CurrentUser, projectId: string, week?: string | null) {
  if (!(await canAccessProject(user, projectId))) return null;
  const today = dayKey(new Date(), user.timezone);
  return computeWeeklyReport(projectId, mondayOf(week && isDayKey(week) ? week : today), user.timezone);
}

export const reportSummary = (r: WeeklyReport) => ({
  completed: r.completed.length,
  inProgress: r.inProgress.length,
  blocked: r.blocked.length,
  created: r.created.length,
  overdue: r.overdue.length,
  hours: Math.round((r.totalMinutes / 60) * 10) / 10,
});

export const reportLink = (projectId: string, monday: string) =>
  `${appUrl()}/reports?project=${encodeURIComponent(projectId)}&week=${monday}`;

/** "Copy summary": Slack-friendly plain text. */
export function weeklyReportText(r: WeeklyReport): string {
  const s = reportSummary(r);
  const list = (title: string, items: ReportTask[], extra?: (t: ReportTask) => string | null) =>
    items.length ? [`_${title}_`, ...items.map((t) => line(t, extra?.(t) ?? (t.assigneeName ?? undefined)))].join("\n") : "";
  const parts = [
    `*${r.project.name}: weekly report, ${rangeLabel(r.week.from, r.week.to)}*`,
    `Completed ${s.completed} · In progress ${s.inProgress} · Blocked ${s.blocked} · New ${s.created} · Overdue ${s.overdue} · ${s.hours}h logged`,
    list("Completed", r.completed),
    list("In progress", r.inProgress),
    list("Blocked", r.blocked),
    list("Overdue", r.overdue, (t) => `due ${t.dueDate}${t.assigneeName ? `, ${t.assigneeName}` : ""}`),
    r.hours.length ? ["_Hours_", ...r.hours.map((h) => `• ${h.name}: ${formatMinutes(h.minutes)}`)].join("\n") : "",
    r.cycle
      ? `_Sprint_\n• ${r.cycle.name}: ${r.cycle.donePoints}/${r.cycle.totalPoints} points, ${r.cycle.doneTasks}/${r.cycle.totalTasks} tasks done`
      : "",
    r.goals.length ? ["_Goals_", ...r.goals.map((g) => `• ${g.name}: ${g.done}/${g.total} done${g.status === "done" ? " (complete)" : ""}`)].join("\n") : "",
  ];
  return parts.filter(Boolean).join("\n\n");
}

/* ─── PDF ─────────────────────────────────────────────────────────────────── */

export async function renderWeeklyReportPdf(r: WeeklyReport): Promise<Buffer> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const brand: [number, number, number] = [59, 47, 166];
  const s = reportSummary(r);
  const [workspace, logo] = await Promise.all([getBrand(), brandLogoForPdf()]);
  if (logo) doc.addImage(logo.dataUrl, "PNG", W - 40 - logo.w, 30, logo.w, logo.h);

  doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(28, 28, 36);
  doc.text(`${r.project.name}: weekly report`, 40, 50, { maxWidth: W - 80 - (logo ? logo.w + 16 : 0) });
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(110, 110, 128);
  doc.text(
    `Week ${r.week.from} to ${r.week.to}  ·  Generated ${new Date(r.generatedAt).toUTCString()}  ·  ${workspace.name}`,
    40,
    68,
  );

  const tiles: [string, string][] = [
    ["Completed", String(s.completed)],
    ["In progress", String(s.inProgress)],
    ["Blocked", String(s.blocked)],
    ["New", String(s.created)],
    ["Overdue", String(s.overdue)],
    ["Hours", String(s.hours)],
  ];
  const gap = 8;
  const tileW = (W - 80 - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach(([label, value], i) => {
    const x = 40 + i * (tileW + gap);
    doc.setFillColor(246, 245, 252).roundedRect(x, 84, tileW, 50, 5, 5, "F");
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(110, 110, 128).text(label.toUpperCase(), x + 9, 100);
    doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(28, 28, 36).text(value, x + 9, 123);
  });

  let y = 162;
  const section = (title: string, head: string[], body: string[][], empty: string, widths: Record<number, number> = {}) => {
    if (y > H - 110) {
      doc.addPage();
      y = 50;
    }
    doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(28, 28, 36).text(title, 40, y);
    if (!body.length) {
      doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(130, 130, 145).text(empty, 40, y + 16);
      y += 38;
      return;
    }
    autoTable(doc, {
      startY: y + 8,
      head: [head],
      body,
      styles: { font: "helvetica", fontSize: 9, cellPadding: 4.5, overflow: "linebreak" },
      headStyles: { fillColor: brand, textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 248, 252] },
      columnStyles: Object.fromEntries(Object.entries(widths).map(([k, w]) => [k, { cellWidth: w }])),
      margin: { left: 40, right: 40 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 26;
  };
  const who = (t: ReportTask) => t.assigneeName ?? "Unassigned";

  section("Completed", ["Key", "Task", "Assignee", "Completed"], r.completed.map((t) => [t.key, t.title, who(t), t.completedOn ?? ""]), "Nothing completed this week.", { 0: 60 });
  section("In progress", ["Key", "Task", "Assignee", "Due"], r.inProgress.map((t) => [t.key, t.title, who(t), t.dueDate ?? ""]), "Nothing in progress.", { 0: 60 });
  section(
    "Blocked",
    ["Key", "Task", "Assignee", "Reason"],
    r.blocked.map((t) => [t.key, t.title, who(t), [t.isBlocked && "Blocked", t.waitingOn.length && `Waiting on ${t.waitingOn.join(", ")}`].filter(Boolean).join("; ")]),
    "Nothing blocked.",
    { 0: 60 },
  );
  section("New this week", ["Key", "Task", "Status", "Assignee"], r.created.map((t) => [t.key, t.title, STATUS_LABEL[t.status], who(t)]), "No new tasks.", { 0: 60 });
  section("Overdue", ["Key", "Task", "Assignee", "Due"], r.overdue.map((t) => [t.key, t.title, who(t), t.dueDate ?? ""]), "Nothing overdue.", { 0: 60 });
  section("Hours logged", ["Person", "Hours"], r.hours.map((h) => [h.name, formatMinutes(h.minutes)]), "No time logged this week.");
  section(
    "Sprint",
    ["Sprint", "Dates", "Points done", "Tasks done"],
    r.cycle
      ? [[r.cycle.name, `${r.cycle.startDate} to ${r.cycle.endDate}`, `${r.cycle.donePoints} / ${r.cycle.totalPoints}`, `${r.cycle.doneTasks} / ${r.cycle.totalTasks}`]]
      : [],
    "No active sprint.",
  );
  section(
    "Goals",
    ["Goal", "Status", "Done", "Progress"],
    r.goals.map((g) => [g.name, g.status === "done" ? "Complete" : "Active", `${g.done} / ${g.total}`, g.total ? `${Math.round((g.done / g.total) * 100)}%` : "-"]),
    "No goals.",
  );

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(150, 150, 165);
    doc.text(`Page ${i} of ${pages}`, W - 40, H - 20, { align: "right" });
  }
  return Buffer.from(doc.output("arraybuffer"));
}

/* ─── Email ───────────────────────────────────────────────────────────────── */

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Friday report email: titles and counts only, linking back to /reports. */
export function renderWeeklyReportEmail(r: WeeklyReport, ownerName: string) {
  const s = reportSummary(r);
  const brand = escapeHtml(appName());
  const link = reportLink(r.project.id, r.week.from);
  const range = rangeLabel(r.week.from, r.week.to);
  const counts: [string, string | number][] = [
    ["Completed", s.completed],
    ["In progress", s.inProgress],
    ["Blocked", s.blocked],
    ["New", s.created],
    ["Overdue", s.overdue],
    ["Hours", s.hours],
  ];
  const top = r.completed.slice(0, 8);
  const html = `<!doctype html><html><body style="margin:0;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#1c1c24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e8e8ee;border-radius:16px;padding:40px">
<tr><td style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b6b80;font-weight:600">${brand}</td></tr>
<tr><td style="padding-top:24px;font-size:22px;font-weight:600;letter-spacing:-.01em">${escapeHtml(r.project.name)}: your weekly report</td></tr>
<tr><td style="padding-top:8px;font-size:15px;line-height:1.6;color:#4a4a5c">Hi ${escapeHtml(ownerName)}, here is how the week of ${escapeHtml(range)} went.</td></tr>
<tr><td style="padding-top:20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${counts
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #eeeef3;font-size:14px;color:#4a4a5c">${label}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #eeeef3;font-size:14px;font-weight:600">${value}</td></tr>`,
    )
    .join("")}</table></td></tr>
${
  top.length
    ? `<tr><td style="padding-top:20px;font-size:13px;font-weight:600;color:#6b6b80;text-transform:uppercase;letter-spacing:.05em">Completed</td></tr>
<tr><td style="padding-top:6px;font-size:14px;line-height:1.7;color:#1c1c24">${top
        .map((t) => `${escapeHtml(t.key)} &nbsp;${escapeHtml(t.title)}`)
        .join("<br>")}${r.completed.length > top.length ? `<br><span style="color:#8a8a9c">and ${r.completed.length - top.length} more</span>` : ""}</td></tr>`
    : ""
}
<tr><td align="center" style="padding-top:28px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#3b2fa6;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:10px">Open the full report</a></td></tr>
<tr><td style="padding-top:28px;font-size:12px;line-height:1.6;color:#8a8a9c">You get this because you own this project in ${brand}.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    `${r.project.name}: weekly report (${range})`,
    "",
    ...counts.map(([l, v]) => `${l}: ${v}`),
    ...(top.length ? ["", "Completed:", ...top.map((t) => `- ${t.key} ${t.title}`)] : []),
    ...(r.completed.length > top.length ? [`  and ${r.completed.length - top.length} more`] : []),
    "",
    `Full report: ${link}`,
  ].join("\n");
  return { subject: `Weekly report: ${r.project.name} (${range})`, html, text };
}

/* ─── Sprint impediments ──────────────────────────────────────────────────── */

export type Impediment = {
  id: string;
  key: string;
  title: string;
  /** Blocked by hand, or waiting on unfinished work. */
  reason: "blocked" | "waiting";
  /** Days in this state (blocked: since the last status change; waiting: since the dependency was added). */
  days: number;
  assigneeName: string | null;
  /** Unfinished items this waits on that the viewer can see. */
  waitingOn: { key: string; title: string }[];
  hiddenWaiting: number;
};

/**
 * What stands in the sprint's way: open items marked Blocked, and open items waiting on unfinished
 * dependencies. `scope` is the sprint's items and their children; `visible` every task the viewer can see.
 */
export async function loadImpediments(scope: TaskView[], visible: TaskView[], today: string, tz: string): Promise<Impediment[]> {
  const open = scope.filter((t) => t.status !== "done" && !t.paused);
  if (!open.length) return [];
  const ids = open.map((t) => t.id);
  const [last, deps] = await Promise.all([
    lastStatusChange(open.filter((t) => t.status === "blocked").map((t) => t.id)),
    db
      .select({ taskId: schema.taskDependencies.taskId, dependsOnId: schema.taskDependencies.dependsOnId, at: schema.taskDependencies.createdAt, status: schema.tasks.status })
      .from(schema.taskDependencies)
      .innerJoin(schema.tasks, eq(schema.tasks.id, schema.taskDependencies.dependsOnId))
      .where(and(inArray(schema.taskDependencies.taskId, ids), ne(schema.tasks.status, "done"))),
  ]);
  const byId = new Map(visible.map((t) => [t.id, t]));
  const waits = new Map<string, { ids: string[]; since: Date }>();
  for (const d of deps) {
    const w = waits.get(d.taskId) ?? { ids: [], since: d.at };
    w.ids.push(d.dependsOnId);
    if (d.at < w.since) w.since = d.at;
    waits.set(d.taskId, w);
  }
  const out: Impediment[] = [];
  for (const t of open) {
    const w = waits.get(t.id);
    if (t.status !== "blocked" && !w) continue;
    const seen = (w?.ids ?? []).map((id) => byId.get(id)).filter((x): x is TaskView => Boolean(x));
    out.push({
      id: t.id,
      key: t.key,
      title: t.title,
      reason: t.status === "blocked" ? "blocked" : "waiting",
      days: Math.max(0, daysBetween(dayKey(t.status === "blocked" ? (last.get(t.id) ?? t.updatedAt) : w!.since, tz), today)),
      assigneeName: t.assigneeName,
      waitingOn: seen.map((x) => ({ key: x.key, title: x.title })),
      hiddenWaiting: (w?.ids.length ?? 0) - seen.length,
    });
  }
  return out.sort((a, b) => (a.reason === b.reason ? b.days - a.days : a.reason === "blocked" ? -1 : 1));
}
