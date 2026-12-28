"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canAccessProject, getTask } from "@/lib/data";
import { TASK_TYPE_LABEL, canBeParentOf } from "@/lib/effort";
import { planTask } from "./cycles";
import { setTaskRelease } from "./releases";
import { setTaskParent } from "./effort";
import { deleteTasks, saveTask, type ActionResult } from "./work";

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
    points: p.points ?? null,
  });
  if (!created.ok || !created.id) return created.ok ? fail("Couldn't create it.") : created;
  const newId = created.id;

  const steps: Array<() => Promise<ActionResult | { ok: true } | { ok: false; error: string }>> = [];
  if (p.cycleId) steps.push(() => planTask({ taskId: newId, cycleId: p.cycleId! }));
  if (p.releaseId) steps.push(() => setTaskRelease(newId, p.releaseId!));
  if (p.parentId) steps.push(() => setTaskParent(newId, p.parentId!));
  for (const step of steps) {
    const res = await step();
    if (!res.ok) {
      await deleteTasks([newId]);
      return fail(res.error);
    }
  }
  return { ok: true, id: newId };
}
