"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/crypto";
import { canAccessTask, ctx, getTask, listTasks } from "@/lib/data";
import { allocateTaskNumber } from "@/lib/keys";
import { recordActivity } from "@/lib/activity";
import { watch } from "@/lib/notify";
import type { TaskStatus } from "@/lib/db/schema";

export type ChecklistItemView = { id: string; text: string; done: boolean };
export type LinkedTask = { id: string; key: string; title: string; status: TaskStatus };
export type ChecklistData = {
  items: ChecklistItemView[];
  /** The task this one was promoted from (when visible to the viewer). */
  parent: LinkedTask | null;
  /** Tasks promoted from this task's checklist (visible ones only). */
  children: LinkedTask[];
};
export type ChecklistResult = { ok: true; data: ChecklistData } | { ok: false; error: string };
export type ChecklistActionResult = { ok: true; id?: string; key?: string } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });
const Id = z.string().uuid();
const ItemText = z.string().trim().min(1, "Write something first.").max(300, "Checklist items are at most 300 characters.");
/** Encryption context for `checklist_items.text`. */
const itemCtx = (id: string) => `checklist:${id}:text`;

function readText(id: string, value: string) {
  try {
    return decrypt(value, itemCtx(id));
  } catch {
    return "";
  }
}

/** Loads an item and checks the viewer may edit its task. */
async function editableItem(user: CurrentUser, itemId: string) {
  if (!Id.safeParse(itemId).success) return null;
  const [item] = await db.select().from(schema.checklistItems).where(eq(schema.checklistItems.id, itemId));
  if (!item || !(await canAccessTask(user, item.taskId))) return null;
  return item;
}

export async function getChecklist(taskId: string): Promise<ChecklistResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success) return fail("Task not found.");
  const task = await getTask(user, taskId);
  if (!task) return fail("Task not found.");

  const [rows, childRows] = await Promise.all([
    db
      .select()
      .from(schema.checklistItems)
      .where(eq(schema.checklistItems.taskId, taskId))
      .orderBy(asc(schema.checklistItems.position), asc(schema.checklistItems.createdAt)),
    db.select({ id: schema.tasks.id }).from(schema.tasks).where(eq(schema.tasks.parentId, taskId)),
  ]);
  const [parent, children] = await Promise.all([
    task.parentId ? getTask(user, task.parentId) : Promise.resolve(null),
    childRows.length ? listTasks(user, { ids: childRows.map((c) => c.id), includePaused: true }) : Promise.resolve([]),
  ]);
  const link = (t: { id: string; key: string; title: string; status: TaskStatus }): LinkedTask => ({
    id: t.id,
    key: t.key,
    title: t.title,
    status: t.status,
  });
  return {
    ok: true,
    data: {
      items: rows.map((r) => ({ id: r.id, text: readText(r.id, r.text), done: r.done })),
      parent: parent ? link(parent) : null,
      children: children.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(link),
    },
  };
}

export async function addChecklistItem(taskId: string, text: string): Promise<ChecklistActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const parsed = ItemText.safeParse(text);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const [{ top }] = await db
    .select({ top: max(schema.checklistItems.position) })
    .from(schema.checklistItems)
    .where(eq(schema.checklistItems.taskId, taskId));
  const id = randomUUID();
  await db.insert(schema.checklistItems).values({
    id,
    taskId,
    text: encrypt(parsed.data, itemCtx(id)),
    position: (top ?? 0) + 1,
  });
  await recordActivity({ taskId, actorId: user.id, kind: "checklist_added", data: { itemId: id, text: parsed.data } });
  changed();
  return { ok: true, id };
}

/** Ticks / un-ticks an item. Activity (`checklist_done`) is recorded when ticking. */
export async function setChecklistItemDone(itemId: string, done: boolean): Promise<ChecklistActionResult> {
  const user = await requireUser();
  const item = await editableItem(user, itemId);
  if (!item) return fail("Checklist item not found.");
  if (typeof done !== "boolean") return fail("Invalid value.");
  if (item.done === done) return { ok: true };
  await db
    .update(schema.checklistItems)
    .set({ done, doneAt: done ? new Date() : null, doneById: done ? user.id : null })
    .where(eq(schema.checklistItems.id, item.id));
  if (done) {
    await recordActivity({
      taskId: item.taskId,
      actorId: user.id,
      kind: "checklist_done",
      data: { itemId: item.id, text: readText(item.id, item.text) },
    });
  }
  changed();
  return { ok: true };
}

export async function editChecklistItem(itemId: string, text: string): Promise<ChecklistActionResult> {
  const user = await requireUser();
  const item = await editableItem(user, itemId);
  if (!item) return fail("Checklist item not found.");
  const parsed = ItemText.safeParse(text);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  await db
    .update(schema.checklistItems)
    .set({ text: encrypt(parsed.data, itemCtx(item.id)) })
    .where(eq(schema.checklistItems.id, item.id));
  changed();
  return { ok: true };
}

export async function deleteChecklistItem(itemId: string): Promise<ChecklistActionResult> {
  const user = await requireUser();
  const item = await editableItem(user, itemId);
  if (!item) return fail("Checklist item not found.");
  await db.delete(schema.checklistItems).where(eq(schema.checklistItems.id, item.id));
  changed();
  return { ok: true };
}

/** Saves a new order. `orderedIds` must be exactly the task's items. */
export async function reorderChecklist(taskId: string, orderedIds: string[]): Promise<ChecklistActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const ids = z.array(Id).max(500).safeParse(orderedIds);
  if (!ids.success) return fail("Invalid order.");
  const rows = await db
    .select({ id: schema.checklistItems.id })
    .from(schema.checklistItems)
    .where(eq(schema.checklistItems.taskId, taskId));
  const current = new Set(rows.map((r) => r.id));
  if (ids.data.length !== current.size || new Set(ids.data).size !== ids.data.length || !ids.data.every((id) => current.has(id))) {
    return fail("The checklist changed. Reload and try again.");
  }
  for (const [i, id] of ids.data.entries()) {
    await db
      .update(schema.checklistItems)
      .set({ position: i + 1 })
      .where(and(eq(schema.checklistItems.id, id), eq(schema.checklistItems.taskId, taskId)));
  }
  changed();
  return { ok: true };
}

/**
 * Turns a checklist item into its own one-off task in the same project (or
 * personal space) with `parent_id` set, then removes the item.
 */
export async function promoteChecklistItem(itemId: string): Promise<ChecklistActionResult> {
  const user = await requireUser();
  const item = await editableItem(user, itemId);
  if (!item) return fail("Checklist item not found.");
  const [parent] = await db
    .select({ id: schema.tasks.id, projectId: schema.tasks.projectId })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, item.taskId));
  if (!parent) return fail("Task not found.");
  const title = readText(item.id, item.text).trim();
  if (!title) return fail("This item has no text to use as a title.");

  const id = randomUUID();
  const number = await allocateTaskNumber(parent.projectId);
  await db.insert(schema.tasks).values({
    id,
    projectId: parent.projectId,
    number,
    title: encrypt(title, ctx.taskTitle(id)),
    cadence: "once",
    status: "todo",
    priority: "medium",
    assigneeId: user.id,
    createdById: user.id,
    parentId: parent.id,
  });
  await db.delete(schema.checklistItems).where(eq(schema.checklistItems.id, item.id));
  await recordActivity({ taskId: id, actorId: user.id, kind: "created", data: { parentId: parent.id } });
  try {
    await watch(id, user.id);
  } catch (err) {
    console.error("[watch] failed", err);
  }
  const created = await getTask(user, id);
  changed();
  return { ok: true, id, key: created?.key };
}
