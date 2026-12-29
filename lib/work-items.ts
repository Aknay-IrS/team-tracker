import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import type { TaskView } from "./data";
import { placeTasks, rollUp, type EffortTotals } from "./effort-data";
import { byStatusThenNumber, planCtx, safeDecrypt, toPlanTask, type PlanTask } from "./planning";
import { effectiveRelease } from "./releases";

/** Progress of everything beneath an item (not the item itself). */
export type Progress = { items: number; done: number; points: number; donePoints: number; bugsOpen: number };

export type EpicChild = PlanTask & { progress: Progress; releaseName: string | null; children?: EpicChild[] };
export type EpicView = PlanTask & { progress: Progress; releaseName: string | null; children: EpicChild[] };

export type EpicsData = {
  epics: EpicView[];
  /** Stories (tasks, in the Stories view) and bugs that aren't under any epic (story). */
  outside: { stories: number; bugs: number };
};

export type ReleaseName = { id: string; name: string };

export async function releaseNames(projectId: string): Promise<ReleaseName[]> {
  const rows = await db
    .select({ id: schema.releases.id, name: schema.releases.name, status: schema.releases.status, releaseDate: schema.releases.releaseDate })
    .from(schema.releases)
    .where(eq(schema.releases.projectId, projectId));
  return rows
    .sort((a, b) => (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999"))
    .map((r) => ({ id: r.id, name: safeDecrypt(r.name, planCtx.releaseName(r.id)) }));
}

function progressOf(t: TaskView, totals: Map<string, EffortTotals>, below: TaskView[]): Progress {
  const all = totals.get(t.id);
  const selfDone = t.status === "done" ? 1 : 0;
  return {
    items: Math.max(0, (all?.tasks ?? 1) - 1),
    done: Math.max(0, (all?.done ?? selfDone) - selfDone),
    points: all?.points ?? 0,
    donePoints: all?.donePoints ?? 0,
    bugsOpen: below.filter((b) => b.type === "bug" && b.status !== "done").length,
  };
}

/** Epics of a project with their direct children and roll-up progress. One-off tasks only. */
export function buildEpics(tasks: TaskView[], releases: ReleaseName[]): EpicsData {
  return buildTree(tasks, releases, "epic");
}

/** User stories with their tasks and bugs, and each of those with its sub-tasks. */
export function buildStories(tasks: TaskView[], releases: ReleaseName[]): EpicsData {
  return buildTree(tasks, releases, "story");
}

function buildTree(tasks: TaskView[], releases: ReleaseName[], top: "epic" | "story"): EpicsData {
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const byId = new Map(oneOff.map((t) => [t.id, t]));
  const names = new Map(releases.map((r) => [r.id, r.name]));
  const { totals, children } = rollUp(oneOff, new Map(), placeTasks(oneOff));

  const beneath = (id: string) => {
    const out: TaskView[] = [];
    const seen = new Set([id]);
    const stack = [id];
    while (stack.length) {
      for (const c of children.get(stack.pop()!) ?? []) {
        if (seen.has(c)) continue;
        seen.add(c);
        out.push(byId.get(c)!);
        stack.push(c);
      }
    }
    return out;
  };
  const releaseOf = (t: TaskView) => {
    const r = effectiveRelease(t, byId);
    return r ? (names.get(r) ?? null) : null;
  };

  const underEpic = new Set<string>();
  const epics = oneOff
    .filter((t) => t.type === top)
    .map((e): EpicView => {
      const below = beneath(e.id);
      for (const b of below) underEpic.add(b.id);
      const kids = (children.get(e.id) ?? []).map((id) => byId.get(id)!);
      return {
        ...toPlanTask(e),
        releaseName: releaseOf(e),
        progress: progressOf(e, totals, below),
        children: kids
          .map((k) => ({
            ...toPlanTask(k),
            releaseName: releaseOf(k),
            progress: progressOf(k, totals, beneath(k.id)),
            // Stories: show each task's and bug's sub-tasks under it.
            children:
              top === "story"
                ? (children.get(k.id) ?? [])
                    .map((id) => byId.get(id)!)
                    .map((g) => ({ ...toPlanTask(g), releaseName: releaseOf(g), progress: progressOf(g, totals, beneath(g.id)) }))
                    .sort(byStatusThenNumber)
                : undefined,
          }))
          .sort(byStatusThenNumber),
      };
    })
    .sort(byStatusThenNumber);

  return {
    epics,
    outside: {
      // Epics: stories outside any epic. Stories: tasks outside any story.
      stories: oneOff.filter((t) => t.type === (top === "epic" ? "story" : "task") && !underEpic.has(t.id)).length,
      bugs: oneOff.filter((t) => t.type === "bug" && !underEpic.has(t.id)).length,
    },
  };
}

/** For each bug, the name of the release it ships in (own or inherited). */
export function bugReleases(tasks: TaskView[]): Record<string, string | null> {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return Object.fromEntries(tasks.filter((t) => t.type === "bug").map((t) => [t.id, effectiveRelease(t, byId)]));
}
