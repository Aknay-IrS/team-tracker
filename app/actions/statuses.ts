"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/crypto";
import { canAccessProject, canManageProject } from "@/lib/data";
import { audit } from "@/lib/audit";
import { STATUS_LABEL, STATUSES } from "@/lib/constants";
import type { TaskStatus } from "@/lib/db/schema";
import type { ActionResult } from "./work";

export type ManagedStatus = {
  id: string;
  name: string;
  category: TaskStatus;
  position: number;
  /** One-off tasks currently in this column. */
  taskCount: number;
  /** Shown as a column on sprint and release taskboards. */
  onTaskboard: boolean;
};

/** Encryption context for `project_statuses.name` (same as app/actions/board.ts). */
const statusNameCtx = (id: string) => `project_status:${id}:name`;

const UUID = z.string().uuid();
const CATEGORY = z.enum(["todo", "in_progress", "blocked", "done"]);
const NAME = z.string().trim().min(1, "Give the status a name.").max(40, "Keep status names under 40 characters.");
const MAX_STATUSES = 12;
const GAP = 1024;

const fail = (error: string): ActionResult => ({ ok: false, error });
const changed = () => revalidatePath("/", "layout");

function safeDecrypt(value: string, context: string) {
  try {
    return decrypt(value, context);
  } catch {
    return "Status";
  }
}

async function rows(projectId: string) {
  return db
    .select()
    .from(schema.projectStatuses)
    .where(eq(schema.projectStatuses.projectId, projectId))
    .orderBy(asc(schema.projectStatuses.position), asc(schema.projectStatuses.createdAt));
}

/** The status row plus a manage-permission check on its project. */
async function manageable(statusId: string) {
  const user = await requireUser();
  if (!UUID.safeParse(statusId).success) return { error: "Invalid status." } as const;
  const [row] = await db.select().from(schema.projectStatuses).where(eq(schema.projectStatuses.id, statusId));
  if (!row) return { error: "That status no longer exists." } as const;
  if (!(await canManageProject(user, row.projectId))) {
    return { error: "Only the project owner or an admin can change statuses." } as const;
  }
  return { user, row } as const;
}

/** Which column a task sits in (mirrors the board). */
function columnOf(t: { status: TaskStatus; customStatusId: string | null }, list: { id: string; category: TaskStatus }[]) {
  const own = list.find((s) => s.id === t.customStatusId);
  if (own && own.category === t.status) return own.id;
  return (list.find((s) => s.category === t.status) ?? list[0])?.id ?? null;
}

export async function listStatuses(
  projectId: string,
): Promise<{ ok: true; statuses: ManagedStatus[] } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!UUID.safeParse(projectId).success) return { ok: false, error: "Invalid project." };
  if (!(await canAccessProject(user, projectId))) return { ok: false, error: "Project not found." };
  const list = await rows(projectId);
  const tasks = list.length
    ? await db
        .select({ status: schema.tasks.status, customStatusId: schema.tasks.customStatusId })
        .from(schema.tasks)
        .where(and(eq(schema.tasks.projectId, projectId), eq(schema.tasks.cadence, "once")))
    : [];
  const counts = new Map<string, number>();
  for (const t of tasks) {
    const col = columnOf(t, list);
    if (col) counts.set(col, (counts.get(col) ?? 0) + 1);
  }
  return {
    ok: true,
    statuses: list.map((s) => ({
      id: s.id,
      name: safeDecrypt(s.name, statusNameCtx(s.id)),
      category: s.category,
      position: s.position,
      taskCount: counts.get(s.id) ?? 0,
      onTaskboard: s.onTaskboard,
    })),
  };
}

/** Turns on custom columns by creating the four defaults, ready to rename and extend. */
export async function startCustomStatuses(projectId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!UUID.safeParse(projectId).success) return fail("Invalid project.");
  if (!(await canManageProject(user, projectId))) return fail("Only the project owner or an admin can change statuses.");
  if ((await rows(projectId)).length) return { ok: true };
  const created = STATUSES.map((category, i) => ({ id: randomUUID(), category, position: (i + 1) * GAP }));
  await db.insert(schema.projectStatuses).values(
    created.map((s) => ({
      id: s.id,
      projectId,
      category: s.category,
      position: s.position,
      name: encrypt(STATUS_LABEL[s.category], statusNameCtx(s.id)),
    })),
  );
  // Pin existing tasks to the column matching their status.
  for (const s of created) {
    await db
      .update(schema.tasks)
      .set({ customStatusId: s.id })
      .where(and(eq(schema.tasks.projectId, projectId), eq(schema.tasks.status, s.category)));
  }
  await audit(user.id, "project.statuses.enable", { type: "project", id: projectId });
  changed();
  return { ok: true };
}

const AddInput = z.object({ name: NAME, category: CATEGORY });

export async function addStatus(projectId: string, input: z.input<typeof AddInput>): Promise<ActionResult> {
  const user = await requireUser();
  if (!UUID.safeParse(projectId).success) return fail("Invalid project.");
  const parsed = AddInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  if (!(await canManageProject(user, projectId))) return fail("Only the project owner or an admin can change statuses.");
  const list = await rows(projectId);
  if (list.length >= MAX_STATUSES) return fail(`A board can have up to ${MAX_STATUSES} columns.`);
  const id = randomUUID();
  await db.insert(schema.projectStatuses).values({
    id,
    projectId,
    category: parsed.data.category,
    position: (list.at(-1)?.position ?? 0) + GAP,
    name: encrypt(parsed.data.name, statusNameCtx(id)),
  });
  await audit(user.id, "project.statuses.add", { type: "project", id: projectId });
  changed();
  return { ok: true, id };
}

export async function renameStatus(statusId: string, name: string): Promise<ActionResult> {
  const parsed = NAME.safeParse(name);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const m = await manageable(statusId);
  if ("error" in m) return fail(m.error!);
  await db
    .update(schema.projectStatuses)
    .set({ name: encrypt(parsed.data, statusNameCtx(statusId)) })
    .where(eq(schema.projectStatuses.id, statusId));
  changed();
  return { ok: true, id: statusId };
}

/** Changes what a column means; tasks in it take the new category as their status. */
export async function setStatusCategory(statusId: string, category: TaskStatus): Promise<ActionResult> {
  const parsed = CATEGORY.safeParse(category);
  if (!parsed.success) return fail("Invalid category.");
  const m = await manageable(statusId);
  if ("error" in m) return fail(m.error!);
  const { row } = m;
  if (row.category === parsed.data) return { ok: true };
  const list = await rows(row.projectId);
  const members = (
    await db
      .select({ id: schema.tasks.id, status: schema.tasks.status, customStatusId: schema.tasks.customStatusId })
      .from(schema.tasks)
      .where(and(eq(schema.tasks.projectId, row.projectId), eq(schema.tasks.cadence, "once")))
  ).filter((t) => columnOf(t, list) === statusId);

  await db.update(schema.projectStatuses).set({ category: parsed.data }).where(eq(schema.projectStatuses.id, statusId));
  if (members.length) {
    const done = parsed.data === "done";
    await db
      .update(schema.tasks)
      .set({
        status: parsed.data,
        customStatusId: statusId,
        completedAt: done ? sql`coalesce(${schema.tasks.completedAt}, now())` : null,
        updatedAt: new Date(),
      })
      .where(inArray(schema.tasks.id, members.map((t) => t.id)));
  }
  changed();
  return { ok: true, id: statusId };
}

/** Shows or hides a status as a column on the project's sprint and release taskboards. One must stay shown. */
export async function setStatusOnTaskboard(statusId: string, on: boolean): Promise<ActionResult> {
  if (typeof on !== "boolean") return fail("Invalid choice.");
  const m = await manageable(statusId);
  if ("error" in m) return fail(m.error!);
  const { row, user } = m;
  if (row.onTaskboard === on) return { ok: true };
  if (!on) {
    const shown = (await rows(row.projectId)).filter((x) => x.onTaskboard && x.id !== statusId);
    if (!shown.length) return fail("Keep at least one status on the taskboard.");
  }
  await db.update(schema.projectStatuses).set({ onTaskboard: on }).where(eq(schema.projectStatuses.id, statusId));
  await audit(user.id, on ? "project.statuses.taskboard_show" : "project.statuses.taskboard_hide", { type: "project", id: row.projectId });
  changed();
  return { ok: true, id: statusId };
}

export async function reorderStatuses(projectId: string, orderedIds: string[]): Promise<ActionResult> {
  const user = await requireUser();
  if (!UUID.safeParse(projectId).success) return fail("Invalid project.");
  const ids = z.array(UUID).max(MAX_STATUSES * 2).safeParse(orderedIds);
  if (!ids.success) return fail("Invalid order.");
  if (!(await canManageProject(user, projectId))) return fail("Only the project owner or an admin can change statuses.");
  const list = await rows(projectId);
  const known = new Set(list.map((s) => s.id));
  if (ids.data.length !== list.length || !ids.data.every((id) => known.has(id))) {
    return fail("The statuses changed meanwhile. Reopen the dialog.");
  }
  for (let i = 0; i < ids.data.length; i++) {
    await db
      .update(schema.projectStatuses)
      .set({ position: (i + 1) * GAP })
      .where(and(eq(schema.projectStatuses.id, ids.data[i]), eq(schema.projectStatuses.projectId, projectId)));
  }
  changed();
  return { ok: true };
}

/**
 * Deletes a column. Its tasks move to `moveToId` first (another status of the same
 * project; their status becomes that column's category). Deleting the last column
 * switches the board back to the four default columns.
 */
export async function deleteStatus(statusId: string, moveToId: string | null): Promise<ActionResult> {
  const m = await manageable(statusId);
  if ("error" in m) return fail(m.error!);
  const { row, user } = m;
  const list = await rows(row.projectId);
  const rest = list.filter((s) => s.id !== statusId);
  const tasks = (
    await db
      .select({ id: schema.tasks.id, status: schema.tasks.status, customStatusId: schema.tasks.customStatusId })
      .from(schema.tasks)
      .where(and(eq(schema.tasks.projectId, row.projectId), eq(schema.tasks.cadence, "once")))
  ).filter((t) => columnOf(t, list) === statusId);

  if (rest.length) {
    if (tasks.length) {
      const target = rest.find((s) => s.id === moveToId);
      if (!target) return fail("Choose where this column's tasks should go.");
      const done = target.category === "done";
      await db
        .update(schema.tasks)
        .set({
          status: target.category,
          customStatusId: target.id,
          completedAt: done ? sql`coalesce(${schema.tasks.completedAt}, now())` : null,
          updatedAt: new Date(),
        })
        .where(inArray(schema.tasks.id, tasks.map((t) => t.id)));
    }
  } else {
    // Back to default columns: tasks keep their status, custom ids are cleared by the FK.
  }
  await db.delete(schema.projectStatuses).where(eq(schema.projectStatuses.id, statusId));
  await audit(user.id, "project.statuses.delete", { type: "project", id: row.projectId });
  changed();
  return { ok: true };
}
