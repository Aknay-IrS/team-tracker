"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canAccessProject, canManageProject, getTask, listTasks } from "@/lib/data";
import { decrypt } from "@/lib/crypto";
import { currentPeriods } from "@/lib/periods";
import { nextMonday, occupiedEnd, planCtx } from "@/lib/planning";
import { CHILD_TYPES, TASK_TYPE_LABEL, canBeParentOf } from "@/lib/effort";
import type { TaskType } from "@/lib/db/schema";
import { planTask } from "./cycles";
import { setTaskRelease } from "./releases";
import { deleteTasks, saveTask, type ActionResult, type TaskInput } from "./work";

const id = z.string().uuid();
const ItemInput = z.object({
  projectId: id,
  title: z.string().trim().min(1, "Give it a title.").max(300),
  type: z.enum(["epic", "story", "task", "bug", "subtask"]),
  points: z.number().int().min(0).max(100).nullable().optional(),
  /** Where it is being created: a sprint, a release, under a parent item. Empty = the top backlog. */
  cycleId: id.nullable().optional(),
  releaseId: id.nullable().optional(),
  parentId: id.nullable().optional(),
});
export type ItemInput = z.input<typeof ItemInput>;

const fail = (error: string): ActionResult => ({ ok: false, error });
const a = (t: keyof typeof TASK_TYPE_LABEL) => {
  const l = TASK_TYPE_LABEL[t].toLowerCase();
  return /^[aeiou]/.test(l) ? `an ${l}` : `a ${l}`;
};

/**
 * Creates a work item where the person is standing, in one step:
 * in the top backlog, in a sprint, in a release, or as a child of an epic or story.
 * Everything is checked first; if a later step still fails the new item is removed again.
 */
export async function createItem(input: ItemInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = ItemInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const p = parsed.data;
  if (!(await canAccessProject(user, p.projectId))) return fail("Project not found.");

  if (p.parentId) {
    const parent = await getTask(user, p.parentId);
    if (!parent || parent.projectId !== p.projectId) return fail("Parent not found.");
    if (!canBeParentOf(parent.type, p.type)) return fail(`${TASK_TYPE_LABEL[p.type]} can't sit under ${a(parent.type)}.`);
  }
  if (p.cycleId) {
    const [c] = await db.select().from(schema.cycles).where(eq(schema.cycles.id, p.cycleId));
    if (!c || c.projectId !== p.projectId) return fail("Sprint not found.");
    if (c.status === "completed") return fail("That sprint is already completed.");
  }
  if (p.releaseId) {
    const [r] = await db.select().from(schema.releases).where(eq(schema.releases.id, p.releaseId));
    if (!r || r.projectId !== p.projectId) return fail("Release not found.");
    if (r.status === "released") return fail("That release has shipped. Reopen it to add to it.");
  }

  const created = await saveTask({
    title: p.title,
    projectId: p.projectId,
    cadence: "once",
    workType: p.type,
    parentId: p.parentId ?? undefined,
    points: p.points ?? null,
  });
  if (!created.ok || !created.id) return created.ok ? fail("Couldn't create it.") : created;
  const newId = created.id;

  const steps: Array<() => Promise<ActionResult | { ok: true } | { ok: false; error: string }>> = [];
  if (p.cycleId) steps.push(() => planTask({ taskId: newId, cycleId: p.cycleId! }));
  if (p.releaseId) steps.push(() => setTaskRelease(newId, p.releaseId!));
  for (const step of steps) {
    const res = await step();
    if (!res.ok) {
      await deleteTasks([newId]);
      return fail(res.error);
    }
  }
  return { ok: true, id: newId };
}

/* ─── New task dialog: where the new work goes ───────────────────────────── */

export type CreateOptions = {
  /** Open epics, stories, tasks and bugs it could sit under. */
  parents: { id: string; key: string; title: string; type: TaskType }[];
  /** Releases that have not shipped. */
  releases: { id: string; name: string; status: string }[];
  /** Planned and running sprints; a sprint inside a release carries that release. */
  sprints: { id: string; name: string; status: string; releaseId: string | null }[];
  /** Set when this person may plan sprints: what the New sprint form starts with. */
  newSprint: {
    defaultStart: string;
    nextName: string;
    taken: { id: string; name: string; startDate: string; endDate: string }[];
  } | null;
};

const safe = (v: string, c: string) => {
  try {
    return decrypt(v, c);
  } catch {
    return "";
  }
};
const MAX_PARENTS = 500;

export async function getCreateOptions(projectId: string): Promise<{ ok: true; data: CreateOptions } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!id.safeParse(projectId).success || !(await canAccessProject(user, projectId))) return { ok: false, error: "Project not found." };
  const [tasks, releaseRows, cycleRows, canPlan] = await Promise.all([
    listTasks(user, { projectIds: [projectId], includePaused: true }),
    db.select().from(schema.releases).where(eq(schema.releases.projectId, projectId)),
    db.select().from(schema.cycles).where(eq(schema.cycles.projectId, projectId)),
    canManageProject(user, projectId),
  ]);
  const parents = tasks
    .filter((t) => t.cadence === "once" && t.status !== "done" && CHILD_TYPES[t.type].length > 0)
    .slice(0, MAX_PARENTS)
    .map((t) => ({ id: t.id, key: t.key, title: t.title, type: t.type }));
  const releases = releaseRows
    .filter((r) => r.status !== "released")
    .sort((a, b) => (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999"))
    .map((r) => ({ id: r.id, name: safe(r.name, planCtx.releaseName(r.id)), status: r.status }));
  const sprints = cycleRows
    .filter((c) => c.status !== "completed")
    .sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? ""))
    .map((c) => ({ id: c.id, name: safe(c.name, planCtx.cycleName(c.id)), status: c.status, releaseId: c.releaseId ?? null }));
  let newSprint: CreateOptions["newSprint"] = null;
  if (canPlan) {
    // Same defaults as the Backlog's New sprint: the Monday after the last sprint.
    const taken = cycleRows.map((c) => ({
      id: c.id,
      name: safe(c.name, planCtx.cycleName(c.id)),
      startDate: c.startDate,
      endDate: occupiedEnd(c, user.timezone),
    }));
    let defaultStart = nextMonday(currentPeriods(user.timezone).today);
    const latestEnd = taken.reduce((m, c) => (c.endDate > m ? c.endDate : m), "");
    if (latestEnd >= defaultStart) defaultStart = nextMonday(latestEnd);
    newSprint = { defaultStart, nextName: `Sprint ${cycleRows.length + 1}`, taken };
  }
  return { ok: true, data: { parents, releases, sprints, newSprint } };
}

/**
 * The New task dialog: creates the task with its parent, then puts it in a release and a sprint
 * (no sprint = the backlog). Checked first; if a later step fails the new task is removed again.
 */
export async function createTaskIn(input: TaskInput & { cycleId?: string | null; releaseId?: string | null }): Promise<ActionResult> {
  const user = await requireUser();
  const { cycleId, releaseId, ...task } = input;
  if (cycleId && !id.safeParse(cycleId).success) return fail("Sprint not found.");
  if (releaseId && !id.safeParse(releaseId).success) return fail("Release not found.");
  if ((cycleId || releaseId) && (!task.projectId || task.cadence !== "once")) {
    return fail("Only one-off project tasks go into releases and sprints.");
  }
  if (cycleId) {
    const [c] = await db.select().from(schema.cycles).where(eq(schema.cycles.id, cycleId));
    if (!c || c.projectId !== task.projectId || !(await canAccessProject(user, c.projectId))) return fail("Sprint not found.");
    if (c.status === "completed") return fail("That sprint is already completed.");
    if (releaseId && c.releaseId && c.releaseId !== releaseId) return fail("That sprint belongs to another release. Pick the sprint's release or another sprint.");
  }
  if (releaseId) {
    const [r] = await db.select().from(schema.releases).where(eq(schema.releases.id, releaseId));
    if (!r || r.projectId !== task.projectId) return fail("Release not found.");
    if (r.status === "released") return fail("That release has shipped. Reopen it to add to it.");
  }
  const created = await saveTask(task);
  if (!created.ok || !created.id) return created.ok ? fail("Couldn't create it.") : created;
  const newId = created.id;
  const steps: Array<() => Promise<{ ok: true } | { ok: false; error: string }>> = [];
  if (releaseId) steps.push(() => setTaskRelease(newId, releaseId));
  if (cycleId) steps.push(() => planTask({ taskId: newId, cycleId }));
  for (const step of steps) {
    const res = await step();
    if (!res.ok) {
      await deleteTasks([newId]);
      return fail(res.error);
    }
  }
  return { ok: true, id: newId };
}
