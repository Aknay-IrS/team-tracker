"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { canAccessProject, canAccessTask, canManageProject } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import { fieldCtx, loadFieldValues, loadFields, loadTransitions, type FieldDef } from "@/lib/workflow";
import type { FieldKind, TaskStatus } from "@/lib/db/schema";
import type { ActionResult } from "./work";

const changed = () => revalidatePath("/", "layout");
const fail = (error: string): ActionResult => ({ ok: false, error });
const Id = z.string().uuid();
const MANAGE = "Only the project owner or an admin can change fields and workflow.";
const STATUSES = ["todo", "in_progress", "blocked", "done"] as const;

/* ─── Project setup ───────────────────────────────────────────────────────── */

export type WorkflowSetup = { fields: FieldDef[]; transitions: { from: TaskStatus; to: TaskStatus }[] | null };

export async function getWorkflowSetup(projectId: string): Promise<{ ok: true; data: WorkflowSetup } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!Id.safeParse(projectId).success || !(await canAccessProject(user, projectId))) return { ok: false, error: "Project not found." };
  const [fields, transitions] = await Promise.all([loadFields(projectId), loadTransitions(projectId)]);
  return { ok: true, data: { fields, transitions } };
}

const FieldInput = z
  .object({
    id: Id.optional(),
    projectId: Id,
    name: z.string().trim().min(1, "Give the field a name.").max(60, "Keep the name under 60 characters."),
    kind: z.enum(["text", "number", "select", "date", "checkbox"]),
    options: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    requiredForDone: z.boolean().default(false),
  })
  .refine((f) => f.kind !== "select" || f.options.length >= 2, { message: "A pick-list needs at least two options." });
export type FieldInput = z.input<typeof FieldInput>;

export async function saveField(input: FieldInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = FieldInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const f = parsed.data;
  if (!(await canManageProject(user, f.projectId))) return fail(MANAGE);
  const options = f.kind === "select" ? [...new Set(f.options)] : [];
  if (f.id) {
    const [prev] = await db.select().from(schema.projectFields).where(eq(schema.projectFields.id, f.id));
    if (!prev || prev.projectId !== f.projectId) return fail("Field not found.");
    if (prev.kind !== f.kind) return fail("A field's type can't change. Add a new field instead.");
    await db
      .update(schema.projectFields)
      .set({
        name: encrypt(f.name, fieldCtx.name(f.id)),
        options: options.length ? encrypt(JSON.stringify(options), fieldCtx.options(f.id)) : null,
        requiredForDone: f.requiredForDone,
      })
      .where(eq(schema.projectFields.id, f.id));
    changed();
    return { ok: true, id: f.id };
  }
  const count = (await db.select({ id: schema.projectFields.id }).from(schema.projectFields).where(eq(schema.projectFields.projectId, f.projectId))).length;
  if (count >= 25) return fail("A project can have up to 25 custom fields.");
  const id = randomUUID();
  await db.insert(schema.projectFields).values({
    id,
    projectId: f.projectId,
    name: encrypt(f.name, fieldCtx.name(id)),
    kind: f.kind as FieldKind,
    options: options.length ? encrypt(JSON.stringify(options), fieldCtx.options(id)) : null,
    requiredForDone: f.requiredForDone,
    position: count,
  });
  changed();
  return { ok: true, id };
}

export async function deleteField(fieldId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(fieldId).success) return fail("Field not found.");
  const [f] = await db.select().from(schema.projectFields).where(eq(schema.projectFields.id, fieldId));
  if (!f || !(await canManageProject(user, f.projectId))) return fail(MANAGE);
  await db.delete(schema.projectFields).where(eq(schema.projectFields.id, fieldId));
  changed();
  return { ok: true };
}

/** Replaces the project's allowed moves. An empty list removes the rules (any move allowed). */
export async function saveTransitions(projectId: string, pairs: { from: TaskStatus; to: TaskStatus }[]): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = z.array(z.object({ from: z.enum(STATUSES), to: z.enum(STATUSES) })).max(16).safeParse(pairs);
  if (!Id.safeParse(projectId).success || !parsed.success) return fail("Invalid workflow.");
  if (!(await canManageProject(user, projectId))) return fail(MANAGE);
  const list = parsed.data.filter((p, i, a) => p.from !== p.to && a.findIndex((q) => q.from === p.from && q.to === p.to) === i);
  if (list.length) {
    // Every status must stay reachable and leavable, or tasks get stuck.
    for (const s of STATUSES) {
      if (s !== "todo" && !list.some((p) => p.to === s)) return fail(`Nothing can move into ${label(s)}. Allow at least one move into it.`);
      if (s !== "done" && !list.some((p) => p.from === s)) return fail(`Tasks in ${label(s)} would be stuck. Allow at least one move out of it.`);
    }
  }
  await db.delete(schema.projectTransitions).where(eq(schema.projectTransitions.projectId, projectId));
  if (list.length) {
    await db.insert(schema.projectTransitions).values(list.map((p) => ({ projectId, fromStatus: p.from, toStatus: p.to })));
  }
  changed();
  return { ok: true };
}

const label = (s: TaskStatus) => ({ todo: "To do", in_progress: "In progress", blocked: "Blocked", done: "Done" })[s];

/* ─── Values on a task ────────────────────────────────────────────────────── */

export type TaskFields = { fields: FieldDef[]; values: Record<string, string> };

export async function getTaskFields(taskId: string): Promise<{ ok: true; data: TaskFields } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return { ok: false, error: "Task not found." };
  const [t] = await db.select({ projectId: schema.tasks.projectId }).from(schema.tasks).where(eq(schema.tasks.id, taskId));
  if (!t?.projectId) return { ok: true, data: { fields: [], values: {} } };
  const [fields, values] = await Promise.all([loadFields(t.projectId), loadFieldValues(taskId)]);
  return { ok: true, data: { fields, values: Object.fromEntries(values) } };
}

export async function setTaskField(taskId: string, fieldId: string, value: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !Id.safeParse(fieldId).success) return fail("Invalid field.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  const [t] = await db.select({ projectId: schema.tasks.projectId }).from(schema.tasks).where(eq(schema.tasks.id, taskId));
  const [f] = await db.select().from(schema.projectFields).where(eq(schema.projectFields.id, fieldId));
  if (!t?.projectId || !f || f.projectId !== t.projectId) return fail("That field isn't in this task's project.");
  const def = (await loadFields(t.projectId)).find((x) => x.id === fieldId)!;
  const v = value.trim();
  if (v.length > 2000) return fail("That value is too long.");
  if (v) {
    if (def.kind === "number" && !/^-?\d+(\.\d+)?$/.test(v)) return fail(`${def.name} must be a number.`);
    if (def.kind === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return fail(`${def.name} must be a date.`);
    if (def.kind === "select" && !def.options.includes(v)) return fail(`Pick one of the options for ${def.name}.`);
    if (def.kind === "checkbox" && v !== "true") return fail("Invalid value.");
  }
  const where = and(eq(schema.taskFieldValues.taskId, taskId), eq(schema.taskFieldValues.fieldId, fieldId));
  if (!v) await db.delete(schema.taskFieldValues).where(where);
  else
    await db
      .insert(schema.taskFieldValues)
      .values({ taskId, fieldId, value: encrypt(v, fieldCtx.value(taskId, fieldId)) })
      .onConflictDoUpdate({
        target: [schema.taskFieldValues.taskId, schema.taskFieldValues.fieldId],
        set: { value: encrypt(v, fieldCtx.value(taskId, fieldId)), updatedAt: new Date() },
      });
  await recordActivity({ taskId, actorId: user.id, kind: "field", data: { field: def.name, to: def.kind === "text" ? null : v || null } });
  changed();
  return { ok: true };
}
