"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { accessibleProjectIds, canAccessTask, listTasks, type TaskView } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import type { TaskStatus } from "@/lib/db/schema";

export type DependencyTask = {
  id: string;
  key: string;
  title: string;
  status: TaskStatus;
  projectName: string | null;
  projectColor: string | null;
};
export type DependenciesData = {
  /** Tasks this task waits on. */
  waitingOn: DependencyTask[];
  /** Tasks that wait on this one. */
  blocking: DependencyTask[];
  /** Related tasks the viewer can't see (counted, not shown). */
  hiddenWaitingOn: number;
  hiddenBlocking: number;
};
export type DependenciesResult = { ok: true; data: DependenciesData } | { ok: false; error: string };
export type DependencySearchResult = { ok: true; tasks: DependencyTask[] } | { ok: false; error: string };
export type DependencyActionResult = { ok: true } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });
const Id = z.string().uuid();

const view = (t: TaskView): DependencyTask => ({
  id: t.id,
  key: t.key,
  title: t.title,
  status: t.status,
  projectName: t.projectName,
  projectColor: t.projectColor,
});

/** Of `ids`, the ones this user may see (one query, no decryption). */
async function visibleIds(user: CurrentUser, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const projects = await accessibleProjectIds(user);
  let scope;
  if (projects !== "all") {
    const personal = and(
      isNull(schema.tasks.projectId),
      or(eq(schema.tasks.createdById, user.id), eq(schema.tasks.assigneeId, user.id)),
    );
    scope = projects.length ? or(inArray(schema.tasks.projectId, projects), personal) : personal;
  }
  const rows = await db
    .select({ id: schema.tasks.id })
    .from(schema.tasks)
    .where(and(inArray(schema.tasks.id, ids), scope));
  return new Set(rows.map((r) => r.id));
}

export async function getDependencies(taskId: string): Promise<DependenciesResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const [outgoing, incoming] = await Promise.all([
    db
      .select({ id: schema.taskDependencies.dependsOnId })
      .from(schema.taskDependencies)
      .where(eq(schema.taskDependencies.taskId, taskId)),
    db
      .select({ id: schema.taskDependencies.taskId })
      .from(schema.taskDependencies)
      .where(eq(schema.taskDependencies.dependsOnId, taskId)),
  ]);
  const ids = [...new Set([...outgoing, ...incoming].map((r) => r.id))];
  // listTasks applies the viewer's access scope.
  const tasks = ids.length ? await listTasks(user, { ids, includePaused: true }) : [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const pick = (rows: { id: string }[]) => rows.map((r) => byId.get(r.id)).filter((t): t is TaskView => Boolean(t));
  const order = (list: TaskView[]) =>
    list.sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.key.localeCompare(b.key)).map(view);
  const waitingOn = pick(outgoing);
  const blocking = pick(incoming);
  return {
    ok: true,
    data: {
      waitingOn: order(waitingOn),
      blocking: order(blocking),
      hiddenWaitingOn: outgoing.length - waitingOn.length,
      hiddenBlocking: incoming.length - blocking.length,
    },
  };
}

/** Tasks the viewer can pick as blockers for `taskId`, matched by key (prefix) or title. */
export async function searchDependencyCandidates(taskId: string, query: string): Promise<DependencySearchResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const q = (typeof query === "string" ? query : "").trim().toLowerCase().slice(0, 100);
  const existing = await db
    .select({ id: schema.taskDependencies.dependsOnId })
    .from(schema.taskDependencies)
    .where(eq(schema.taskDependencies.taskId, taskId));
  const skip = new Set([taskId, ...existing.map((e) => e.id)]);
  const all = (await listTasks(user, { includePaused: true })).filter((t) => !skip.has(t.id));

  const score = (t: TaskView) => {
    if (!q) return t.status === "done" ? 3 : 2;
    const key = t.key.toLowerCase();
    if (key === q) return 0;
    if (key.startsWith(q)) return 1;
    if (t.title.toLowerCase().includes(q)) return t.status === "done" ? 3 : 2;
    return -1;
  };
  const matches = all
    .map((t) => ({ t, s: score(t) }))
    .filter((m) => m.s >= 0)
    .sort((a, b) => a.s - b.s || b.t.updatedAt.getTime() - a.t.updatedAt.getTime())
    .slice(0, 8)
    .map((m) => view(m.t));
  return { ok: true, tasks: matches };
}

/** True if `from` already (transitively) waits on `target`. Breadth-first over the dependency graph. */
async function reaches(from: string, target: string): Promise<boolean> {
  const seen = new Set<string>([from]);
  let frontier = [from];
  for (let depth = 0; frontier.length && depth < 1000; depth++) {
    const edges = await db
      .select({ next: schema.taskDependencies.dependsOnId })
      .from(schema.taskDependencies)
      .where(inArray(schema.taskDependencies.taskId, frontier));
    const next: string[] = [];
    for (const { next: id } of edges) {
      if (id === target) return true;
      if (!seen.has(id)) {
        seen.add(id);
        next.push(id);
      }
    }
    frontier = next;
  }
  return false;
}

/** Marks `taskId` as waiting on `dependsOnId`. Rejects self-dependencies and cycles. */
export async function addDependency(taskId: string, dependsOnId: string): Promise<DependencyActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !Id.safeParse(dependsOnId).success) return fail("Invalid task.");
  if (taskId === dependsOnId) return fail("A task can't wait on itself.");
  if (!(await canAccessTask(user, taskId)) || !(await canAccessTask(user, dependsOnId))) return fail("Task not found.");
  if (await reaches(dependsOnId, taskId)) {
    return fail("That would create a loop: the other task already waits on this one (directly or through other tasks).");
  }
  const inserted = await db
    .insert(schema.taskDependencies)
    .values({ taskId, dependsOnId, createdById: user.id })
    .onConflictDoNothing()
    .returning({ id: schema.taskDependencies.dependsOnId });
  if (inserted.length) {
    const [other] = await listTasks(user, { ids: [dependsOnId], includePaused: true });
    await recordActivity({
      taskId,
      actorId: user.id,
      kind: "dependency_added",
      data: { dependsOnId, key: other?.key ?? null, title: other?.title ?? null },
    });
  }
  changed();
  return { ok: true };
}

export async function removeDependency(taskId: string, dependsOnId: string): Promise<DependencyActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !Id.safeParse(dependsOnId).success) return fail("Invalid task.");
  // Editing the waiting task's list: access to that task is what counts.
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  const removed = await db
    .delete(schema.taskDependencies)
    .where(and(eq(schema.taskDependencies.taskId, taskId), eq(schema.taskDependencies.dependsOnId, dependsOnId)))
    .returning({ id: schema.taskDependencies.dependsOnId });
  if (removed.length) {
    const [other] = await listTasks(user, { ids: [dependsOnId], includePaused: true });
    await recordActivity({
      taskId,
      actorId: user.id,
      kind: "dependency_removed",
      data: { dependsOnId, key: other?.key ?? null, title: other?.title ?? null },
    });
  }
  changed();
  return { ok: true };
}

/**
 * For other features' "Waiting" indicators: how many **open** (status ≠ done)
 * tasks each given task waits on. Ids the viewer can't see are ignored; tasks
 * with no open dependencies are omitted. Blockers the viewer can't see still
 * count (the panel shows them as "N task(s) you can't see").
 */
export async function openDependencyCounts(taskIds: string[]): Promise<Record<string, number>> {
  const user = await requireUser();
  const ids = z.array(Id).max(2000).safeParse(taskIds);
  if (!ids.success || !ids.data.length) return {};
  const mine = await visibleIds(user, [...new Set(ids.data)]);
  if (!mine.size) return {};
  const rows = await db
    .select({ taskId: schema.taskDependencies.taskId, n: sql<number>`count(*)::int` })
    .from(schema.taskDependencies)
    .innerJoin(schema.tasks, eq(schema.tasks.id, schema.taskDependencies.dependsOnId))
    .where(and(inArray(schema.taskDependencies.taskId, [...mine]), ne(schema.tasks.status, "done")))
    .groupBy(schema.taskDependencies.taskId);
  return Object.fromEntries(rows.map((r) => [r.taskId, Number(r.n)]));
}
