import "server-only";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt } from "./crypto";
import type { CurrentUser } from "./auth";
import { canAccessProject, canManageProject, listTasks, type TaskView } from "./data";
import type { BurndownUnit, CycleStatus, TaskType } from "./db/schema";
import { TASK_TYPES, variance } from "./effort";
import { addTask, countedPoints, emptyTotals, loggedMinutesByTask, placeTasks, rollUp, type EffortTotals } from "./effort-data";
import { loadBurndown, planCtx, projectUnit, type Burndown } from "./planning";
import { dayKey } from "./periods";

export type CycleOptionView = { id: string; name: string; status: CycleStatus; startDate: string; endDate: string; cancelledAt: Date | null };
export type GroupRow = { id: string; label: string; key?: string; type?: TaskType; totals: EffortTotals };
export type VelocityRow = { id: string; name: string; startDate: string; endDate: string; committed: number; done: number; loggedMinutes: number };
export type OverrunRow = { id: string; key: string; title: string; type: TaskType; estimate: number; logged: number; ratio: number; assigneeName: string | null };

export type EffortReport = {
  projectId: string;
  today: string;
  unit: BurndownUnit;
  /** The project's saved default unit. */
  defaultUnit: BurndownUnit;
  canManage: boolean;
  cycles: CycleOptionView[];
  cycleId: string | null;
  burndown: Burndown | null;
  totals: EffortTotals;
  byType: GroupRow[];
  /** Epics (and stories not under an epic), with everything beneath them. */
  byEpic: GroupRow[];
  byPerson: GroupRow[];
  velocity: VelocityRow[];
  overruns: OverrunRow[];
};

const safe = (v: string, ctx: string) => {
  try {
    return decrypt(v, ctx);
  } catch {
    return "(unreadable)";
  }
};

export async function buildEffortReport(
  user: CurrentUser,
  projectId: string,
  opts: { cycleId?: string | null; unit?: BurndownUnit | null } = {},
): Promise<EffortReport | null> {
  if (!(await canAccessProject(user, projectId))) return null;
  const today = dayKey(new Date(), user.timezone);
  const [defaultUnit, canManage, cycleRows, all] = await Promise.all([
    projectUnit(projectId),
    canManageProject(user, projectId),
    db.select().from(schema.cycles).where(eq(schema.cycles.projectId, projectId)).orderBy(asc(schema.cycles.startDate)),
    listTasks(user, { projectIds: [projectId], includePaused: true }),
  ]);
  const unit = opts.unit ?? defaultUnit;
  const cycles: CycleOptionView[] = cycleRows.map((c) => ({
    id: c.id,
    name: safe(c.name, planCtx.cycleName(c.id)),
    status: c.status,
    startDate: c.startDate,
    endDate: c.endDate,
    cancelledAt: c.cancelledAt,
  }));

  // Burndown: the requested cycle, else the active one, else the latest that has started.
  const pick =
    cycles.find((c) => c.id === opts.cycleId) ??
    cycles.find((c) => c.status === "active") ??
    [...cycles].reverse().find((c) => c.startDate <= today) ??
    null;
  const oneOff = all.filter((t) => t.cadence === "once");
  const burndown = pick ? await loadBurndown(pick, oneOff, user, today, unit) : null;

  // Effort totals over one-off work (recurring chores aren't estimated).
  const logged = await loggedMinutesByTask(oneOff.map((t) => t.id));
  const lg = (t: TaskView) => logged.get(t.id) ?? 0;
  const places = placeTasks(oneOff);
  const add = (acc: EffortTotals, t: TaskView) => addTask(acc, t, lg(t), places.get(t.id));
  const totals = oneOff.reduce(add, emptyTotals());

  const byType: GroupRow[] = TASK_TYPES.map((tt) => ({
    id: tt.value,
    label: tt.plural,
    type: tt.value,
    totals: oneOff.filter((t) => t.type === tt.value).reduce(add, emptyTotals()),
  })).filter((r) => r.totals.tasks > 0);

  const { totals: rolled } = rollUp(oneOff, logged, places);
  const byId = new Map(oneOff.map((t) => [t.id, t]));
  const topLevel = oneOff.filter(
    (t) => t.type === "epic" || (t.type === "story" && (!t.parentId || byId.get(t.parentId)?.type !== "epic")),
  );
  const byEpic: GroupRow[] = topLevel
    .map((t) => ({ id: t.id, label: t.title, key: t.key, type: t.type, totals: rolled.get(t.id)! }))
    .sort((a, b) => (a.type === b.type ? b.totals.points - a.totals.points : a.type === "epic" ? -1 : 1));

  const people = new Map<string, GroupRow>();
  for (const t of oneOff) {
    const id = t.assigneeId ?? "none";
    const row = people.get(id) ?? { id, label: t.assigneeName ?? "Unassigned", totals: emptyTotals() };
    add(row.totals, t);
    people.set(id, row);
  }
  const byPerson = [...people.values()].sort((a, b) =>
    a.id === "none" ? 1 : b.id === "none" ? -1 : b.totals.estimate + b.totals.logged - (a.totals.estimate + a.totals.logged),
  );

  // Velocity: the last 8 completed cycles.
  const done = cycles.filter((c) => c.status === "completed" && !c.cancelledAt).slice(-8); // cancelled sprints say nothing about pace
  let velocity: VelocityRow[] = [];
  if (done.length) {
    const inCycles = oneOff.filter((t) => t.cycleId && done.some((c) => c.id === t.cycleId));
    const entries = inCycles.length
      ? await db
          .select({ taskId: schema.timeEntries.taskId, day: schema.timeEntries.day, minutes: schema.timeEntries.minutes })
          .from(schema.timeEntries)
          .where(
            and(
              inArray(schema.timeEntries.taskId, inCycles.map((t) => t.id)),
              gte(schema.timeEntries.day, done[0].startDate),
              lte(schema.timeEntries.day, done.at(-1)!.endDate),
            ),
          )
      : [];
    velocity = done.map((c) => {
      const tasks = inCycles.filter((t) => t.cycleId === c.id);
      const ids = new Set(tasks.map((t) => t.id));
      return {
        id: c.id,
        name: c.name,
        startDate: c.startDate,
        endDate: c.endDate,
        committed: tasks.reduce((n, t) => n + countedPoints(t, places.get(t.id)), 0),
        done: tasks.filter((t) => t.status === "done").reduce((n, t) => n + countedPoints(t, places.get(t.id)), 0),
        loggedMinutes: entries.filter((e) => ids.has(e.taskId) && e.day >= c.startDate && e.day <= c.endDate).reduce((n, e) => n + e.minutes, 0),
      };
    });
  }

  const overruns: OverrunRow[] = oneOff
    .filter((t) => t.estimateMinutes && lg(t) > t.estimateMinutes)
    .map((t) => ({
      id: t.id,
      key: t.key,
      title: t.title,
      type: t.type,
      estimate: t.estimateMinutes!,
      logged: lg(t),
      ratio: variance(t.estimateMinutes, lg(t)) ?? 0,
      assigneeName: t.assigneeName,
    }))
    .sort((a, b) => b.logged - b.estimate - (a.logged - a.estimate))
    .slice(0, 10);

  return {
    projectId,
    today,
    unit,
    defaultUnit,
    canManage,
    cycles,
    cycleId: pick?.id ?? null,
    burndown,
    totals,
    byType,
    byEpic,
    byPerson,
    velocity,
    overruns,
  };
}
