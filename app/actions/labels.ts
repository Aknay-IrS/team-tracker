"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/crypto";
import { canAccessTask } from "@/lib/data";
import { PROJECT_COLORS } from "@/lib/constants";
import { recordActivity } from "@/lib/activity";

/** A workspace-wide label, decrypted for the UI. `color` is one of PROJECT_COLORS. */
export type LabelView = { id: string; name: string; color: string };

export type LabelActionResult = { ok: true; id?: string } | { ok: false; error: string };
export type TaskLabelsResult =
  | { ok: true; labels: LabelView[]; assignedIds: string[] }
  | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });
const Id = z.string().uuid();
/** Encryption context for `labels.name`. */
const labelCtx = (id: string) => `label:${id}:name`;

async function allLabels(): Promise<LabelView[]> {
  const rows = await db.select().from(schema.labels).orderBy(asc(schema.labels.createdAt));
  return rows
    .map((r) => {
      let name: string;
      try {
        name = decrypt(r.name, labelCtx(r.id));
      } catch {
        name = "(unreadable)";
      }
      return { id: r.id, name, color: r.color };
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** Every workspace label (id, name, colour), sorted by name. Any signed-in user may read them. */
export async function listLabels(): Promise<LabelView[]> {
  await requireUser();
  return allLabels();
}

/** All labels plus the ids attached to this task. */
export async function getTaskLabels(taskId: string): Promise<TaskLabelsResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const [labels, assigned] = await Promise.all([
    allLabels(),
    db.select({ labelId: schema.taskLabels.labelId }).from(schema.taskLabels).where(eq(schema.taskLabels.taskId, taskId)),
  ]);
  return { ok: true, labels, assignedIds: assigned.map((a) => a.labelId) };
}

const CreateInput = z.object({
  name: z.string().trim().min(1, "Give the label a name.").max(40, "Labels are at most 40 characters."),
  color: z.enum(PROJECT_COLORS),
  /** Optionally attach the new (or existing same-named) label to this task. */
  taskId: Id.optional(),
});

/**
 * Creates a workspace label. If one with the same name (case-insensitive) exists,
 * it is reused. With `taskId`, the label is also added to that task.
 */
export async function createLabel(input: z.input<typeof CreateInput>): Promise<LabelActionResult> {
  const user = await requireUser();
  const parsed = CreateInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const { name, color, taskId } = parsed.data;
  if (taskId && !(await canAccessTask(user, taskId))) return fail("Task not found.");

  const existing = (await allLabels()).find((l) => l.name.toLowerCase() === name.toLowerCase());
  let id = existing?.id;
  if (!id) {
    id = randomUUID();
    await db.insert(schema.labels).values({ id, name: encrypt(name, labelCtx(id)), color });
  }
  if (taskId) await attach(user.id, taskId, id, existing?.name ?? name);
  changed();
  return { ok: true, id };
}

async function attach(actorId: string, taskId: string, labelId: string, name: string) {
  const inserted = await db
    .insert(schema.taskLabels)
    .values({ taskId, labelId })
    .onConflictDoNothing()
    .returning({ labelId: schema.taskLabels.labelId });
  if (inserted.length) {
    await recordActivity({ taskId, actorId, kind: "label_added", data: { labelId, name } });
  }
}

async function labelName(labelId: string): Promise<string | null> {
  const [row] = await db.select().from(schema.labels).where(eq(schema.labels.id, labelId));
  if (!row) return null;
  try {
    return decrypt(row.name, labelCtx(row.id));
  } catch {
    return "";
  }
}

export async function addLabelToTask(taskId: string, labelId: string): Promise<LabelActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !Id.safeParse(labelId).success) return fail("Invalid label.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  const name = await labelName(labelId);
  if (name === null) return fail("That label no longer exists.");
  await attach(user.id, taskId, labelId, name);
  changed();
  return { ok: true };
}

export async function removeLabelFromTask(taskId: string, labelId: string): Promise<LabelActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !Id.safeParse(labelId).success) return fail("Invalid label.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  const removed = await db
    .delete(schema.taskLabels)
    .where(and(eq(schema.taskLabels.taskId, taskId), eq(schema.taskLabels.labelId, labelId)))
    .returning({ labelId: schema.taskLabels.labelId });
  if (removed.length) {
    const name = (await labelName(labelId)) ?? "";
    await recordActivity({ taskId, actorId: user.id, kind: "label_removed", data: { labelId, name } });
  }
  changed();
  return { ok: true };
}
