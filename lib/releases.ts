import "server-only";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { decryptOpt } from "./crypto";
import type { CurrentUser } from "./auth";
import type { BurndownUnit, CycleStatus, ReleaseStatus, TaskType } from "./db/schema";
import { listTasks, type TaskView } from "./data";
import { countedPoints, placeTasks } from "./effort-data";
import { currentPeriods, dayKey, addDays } from "./periods";
import {
  byStatusThenNumber,
  planCtx,
  projectUnit,
  safeDecrypt,
  toPlanTask,
  type Burndown,
  type PlanTask,
} from "./planning";

/* ─── Types handed to the UI ──────────────────────────────────────────────── */

export type ReleaseSprint = { id: string; name: string; startDate: string; endDate: string; status: CycleStatus; items: number };

export type ReleaseCounts = {
  /** Everything in the release, children included. */
  items: number;
  done: number;
  points: number;
  donePoints: number;
  bugsOpen: number;
  bugsFixed: number;
  byType: Record<TaskType, { total: number; done: number }>;
};

export type ReleaseView = {
  id: string;
  name: string;
  description: string | null;
  startDate: string | null;
  releaseDate: string | null;
  status: ReleaseStatus;
  releasedAt: Date | null;
  /** The day it shipped, in the viewer's time zone. */
  releasedDay: string | null;
  /** Saved release notes (set when released, editable); null = not written yet. */
  notes: string | null;
  /** Notes drafted from the finished work, for "Generate". */
  draftNotes: string;
  /** Items put straight into the release (their children come along). */
  items: PlanTask[];
  /** Children that come along with an item, by the item's id. */
  childrenOf: Record<string, PlanTask[]>;
  counts: ReleaseCounts;
  sprints: ReleaseSprint[];
  burnup: Burndown | null;
};

export type ReleasesData = {
  today: string;
  unit: BurndownUnit;
  releases: ReleaseView[];
  /** One-off project tasks that can be put in a release (not subtasks). */
  candidates: PlanTask[];
  releaseNames: Record<string, string>;
};

/* ─── Pure helpers ────────────────────────────────────────────────────────── */

type Linkable = { id: string; parentId: string | null; releaseId: string | null };

/** The release a task ships in: its own, else the nearest parent's. */
export function effectiveRelease<T extends Linkable>(t: T, byId: Map<string, T>): string | null {
  const seen = new Set<string>();
  for (let cur: T | undefined = t; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
    seen.add(cur.id);
    if (cur.releaseId) return cur.releaseId;
  }
  return null;
}

const NEW_WORK: TaskType[] = ["epic", "story", "task"];

/** Plain-text release notes from what's done in the release. */
export function draftReleaseNotes(
  name: string,
  date: string | null,
  members: Pick<PlanTask, "key" | "title" | "type" | "status">[],
): string {
  const done = members.filter((t) => t.status === "done");
  const line = (t: { key: string; title: string }) => `- ${t.title} (${t.key})`;
  const features = done.filter((t) => NEW_WORK.includes(t.type));
  const fixes = done.filter((t) => t.type === "bug");
  const open = members.filter((t) => t.status !== "done" && t.type !== "subtask");
  const out = [`${name}${date ? ` · ${date}` : ""}`, ""];
  out.push("What's new");
  out.push(...(features.length ? features.map(line) : ["- Nothing yet"]));
  out.push("", "Fixed");
  out.push(...(fixes.length ? fixes.map(line) : ["- No bug fixes"]));
  if (open.length) {
    out.push("", "Not finished in this release");
    out.push(...open.map(line));
  }
  return out.join("\n");
}

const EMPTY_TYPES = (): ReleaseCounts["byType"] => ({
  epic: { total: 0, done: 0 },
  story: { total: 0, done: 0 },
  task: { total: 0, done: 0 },
  bug: { total: 0, done: 0 },
  subtask: { total: 0, done: 0 },
});

/**
 * Burnup for a release: work finished by the end of each day, against what's
 * in the release now. Points count once at the highest pointed level; hours
 * use the original estimates.
 */
export function releaseBurnup(input: {
  releaseId: string;
  start: string;
  end: string;
  today: string;
  tz: string;
  unit: BurndownUnit;
  members: (Pick<TaskView, "id" | "parentId" | "points" | "size" | "estimateMinutes" | "status" | "completedAt">)[];
  places: ReturnType<typeof placeTasks>;
}): Burndown {
  const { start, end, today, unit, members, places } = input;
  const weight = (t: (typeof members)[number]) =>
    unit === "hours"
      ? places.get(t.id)?.container
        ? 0
        : (t.estimateMinutes ?? 0) / 60
      : countedPoints(t, places.get(t.id));
  const scope = Math.round(members.reduce((s, t) => s + weight(t), 0) * 10) / 10;
  const unestimated = members.filter((t) => !places.get(t.id)?.container && weight(t) === 0 && !places.get(t.id)?.covered).length;
  const doneOn = members
    .filter((t) => t.status === "done")
    .map((t) => ({ day: t.completedAt ? dayKey(t.completedAt, input.tz) : start, w: weight(t) }));
  const last = today < end ? today : end;
  const actual: Burndown["actual"] = [];
  for (let d = start; d <= last; d = addDays(d, 1)) {
    const done = doneOn.reduce((s, x) => (x.day <= d ? s + x.w : s), 0);
    actual.push({ day: d, remaining: Math.max(0, Math.round((scope - done) * 10) / 10), scope });
    if (actual.length > 400) break;
  }
  return { cycleId: input.releaseId, startDate: start, endDate: end, today, scope, actual, unit, unestimated };
}

/* ─── Loader (the caller has already checked project access) ──────────────── */

export async function loadReleases(user: CurrentUser, projectId: string): Promise<ReleasesData> {
  const { today } = currentPeriods(user.timezone);
  const [rows, cycles, allTasks, unit] = await Promise.all([
    db.select().from(schema.releases).where(eq(schema.releases.projectId, projectId)).orderBy(asc(schema.releases.createdAt)),
    db.select().from(schema.cycles).where(eq(schema.cycles.projectId, projectId)).orderBy(asc(schema.cycles.startDate)),
    listTasks(user, { projectIds: [projectId], includePaused: true }),
    projectUnit(projectId),
  ]);
  const oneOff = allTasks.filter((t) => t.cadence === "once");
  const byId = new Map(oneOff.map((t) => [t.id, t]));
  const places = placeTasks(oneOff);
  const effective = new Map(oneOff.map((t) => [t.id, effectiveRelease(t, byId)]));
  const cycleNames = new Map(cycles.map((c) => [c.id, safeDecrypt(c.name, planCtx.cycleName(c.id))]));

  const releases = rows.map((r): ReleaseView => {
    const name = safeDecrypt(r.name, planCtx.releaseName(r.id));
    const members = oneOff.filter((t) => effective.get(t.id) === r.id);
    const memberIds = new Set(members.map((t) => t.id));
    // Top-level items: in the release, with no parent that's in it too.
    const items = members.filter((t) => !t.parentId || !memberIds.has(t.parentId));
    const childrenOf: Record<string, PlanTask[]> = {};
    for (const item of items) {
      const below: TaskView[] = [];
      const stack = [item.id];
      const seen = new Set(stack);
      while (stack.length) {
        const id = stack.pop()!;
        for (const c of members) if (c.parentId === id && !seen.has(c.id)) {
          seen.add(c.id);
          below.push(c);
          stack.push(c.id);
        }
      }
      if (below.length) childrenOf[item.id] = below.map(toPlanTask).sort(byStatusThenNumber);
    }

    const counts: ReleaseCounts = { items: members.length, done: 0, points: 0, donePoints: 0, bugsOpen: 0, bugsFixed: 0, byType: EMPTY_TYPES() };
    for (const t of members) {
      const p = countedPoints(t, places.get(t.id));
      const isDone = t.status === "done";
      counts.points += p;
      counts.byType[t.type].total++;
      if (isDone) {
        counts.done++;
        counts.donePoints += p;
        counts.byType[t.type].done++;
      }
      if (t.type === "bug") {
        if (isDone) counts.bugsFixed++;
        else counts.bugsOpen++;
      }
    }

    // Sprints: any that hold this release's work, plus any inside its dates.
    const perSprint = new Map<string, number>();
    for (const t of members) if (t.cycleId) perSprint.set(t.cycleId, (perSprint.get(t.cycleId) ?? 0) + 1);
    const sprints = cycles
      .filter(
        (c) =>
          perSprint.has(c.id) ||
          (r.startDate && r.releaseDate && c.startDate >= r.startDate && c.endDate <= r.releaseDate),
      )
      .map((c) => ({
        id: c.id,
        name: cycleNames.get(c.id) ?? "Sprint",
        startDate: c.startDate,
        endDate: c.endDate,
        status: c.status,
        items: perSprint.get(c.id) ?? 0,
      }));

    const releasedDay = r.releasedAt ? dayKey(r.releasedAt, user.timezone) : null;
    const start = r.startDate ?? sprints[0]?.startDate ?? dayKey(r.createdAt, user.timezone);
    const end = releasedDay && (!r.releaseDate || releasedDay < r.releaseDate) ? releasedDay : r.releaseDate;
    const burnup =
      end && end >= start && members.length
        ? releaseBurnup({ releaseId: r.id, start, end, today, tz: user.timezone, unit, members, places })
        : null;

    const sortedMembers = members.map(toPlanTask).sort(byStatusThenNumber);
    return {
      id: r.id,
      name,
      description: decryptOpt(r.description, planCtx.releaseDesc(r.id)),
      startDate: r.startDate,
      releaseDate: r.releaseDate,
      status: r.status,
      releasedAt: r.releasedAt,
      releasedDay,
      notes: r.notes ? safeDecrypt(r.notes, planCtx.releaseNotes(r.id)) : null,
      draftNotes: draftReleaseNotes(name, releasedDay ?? r.releaseDate, sortedMembers),
      items: items.map(toPlanTask).sort(byStatusThenNumber),
      childrenOf,
      counts,
      sprints,
      burnup,
    };
  });

  const candidates = oneOff
    .filter((t) => t.type !== "subtask")
    .map(toPlanTask)
    .sort(byStatusThenNumber);
  releases.sort(releaseOrder);
  return {
    today,
    unit,
    releases,
    candidates,
    releaseNames: Object.fromEntries(releases.map((r) => [r.id, r.name])),
  };
}

/** Release progress order: in progress first, then planned by date, released last (newest first). */
export function releaseOrder(a: Pick<ReleaseView, "status" | "releaseDate" | "releasedAt">, b: typeof a) {
  const rank: Record<ReleaseStatus, number> = { in_progress: 0, planned: 1, released: 2 };
  if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
  if (a.status === "released") return (b.releasedAt?.getTime() ?? 0) - (a.releasedAt?.getTime() ?? 0);
  return (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999");
}
