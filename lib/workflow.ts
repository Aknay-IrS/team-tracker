import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt } from "./crypto";
import type { FieldKind, TaskStatus } from "./db/schema";
import { parseDod, scrumCtx } from "./scrum";

export const STATUS_NAME: Record<TaskStatus, string> = { todo: "To do", in_progress: "In progress", blocked: "Blocked", done: "Done" };

export const fieldCtx = {
  name: (id: string) => `field:${id}:name`,
  options: (id: string) => `field:${id}:options`,
  value: (taskId: string, fieldId: string) => `task:${taskId}:field:${fieldId}`,
};

export type FieldDef = { id: string; name: string; kind: FieldKind; options: string[]; requiredForDone: boolean; position: number };

function safe(v: string, ctx: string) {
  try {
    return decrypt(v, ctx);
  } catch {
    return "";
  }
}

export async function loadFields(projectId: string): Promise<FieldDef[]> {
  const rows = await db
    .select()
    .from(schema.projectFields)
    .where(eq(schema.projectFields.projectId, projectId))
    .orderBy(asc(schema.projectFields.position), asc(schema.projectFields.createdAt));
  return rows.map((f) => {
    let options: string[] = [];
    if (f.options) {
      try {
        const parsed = JSON.parse(safe(f.options, fieldCtx.options(f.id)));
        if (Array.isArray(parsed)) options = parsed.filter((o): o is string => typeof o === "string");
      } catch {
        options = [];
      }
    }
    return { id: f.id, name: safe(f.name, fieldCtx.name(f.id)) || "(unnamed)", kind: f.kind, options, requiredForDone: f.requiredForDone, position: f.position };
  });
}

export async function loadFieldValues(taskId: string): Promise<Map<string, string>> {
  const rows = await db.select().from(schema.taskFieldValues).where(eq(schema.taskFieldValues.taskId, taskId));
  return new Map(rows.map((r) => [r.fieldId, safe(r.value, fieldCtx.value(taskId, r.fieldId))]));
}

/** Allowed moves for a project; null = no rules (anything goes). */
export async function loadTransitions(projectId: string): Promise<{ from: TaskStatus; to: TaskStatus }[] | null> {
  const rows = await db.select().from(schema.projectTransitions).where(eq(schema.projectTransitions.projectId, projectId));
  return rows.length ? rows.map((r) => ({ from: r.fromStatus, to: r.toStatus })) : null;
}

/** Pure check used by the server and tests. */
export function transitionError(rules: { from: TaskStatus; to: TaskStatus }[] | null, from: TaskStatus, to: TaskStatus): string | null {
  if (!rules || from === to) return null;
  if (rules.some((r) => r.from === from && r.to === to)) return null;
  const next = rules.filter((r) => r.from === from).map((r) => STATUS_NAME[r.to]);
  return `This project's workflow doesn't allow ${STATUS_NAME[from]} → ${STATUS_NAME[to]}.${next.length ? ` From ${STATUS_NAME[from]} it can go to ${next.join(", ")}.` : ""}`;
}

/**
 * Can this task move from `from` to `to`? Checks the project's workflow rules and,
 * when moving to Done, the custom fields required before Done. Returns an error or null.
 */
export async function checkStatusChange(task: { id: string; projectId: string | null; cadence: string }, from: TaskStatus, to: TaskStatus): Promise<string | null> {
  if (!task.projectId || task.cadence !== "once" || from === to) return null;
  const rules = await loadTransitions(task.projectId);
  const err = transitionError(rules, from, to);
  if (err) return err;
  if (to === "done") {
    const dodError = await dodCheck(task.id, task.projectId);
    if (dodError) return dodError;
    const required = (await loadFields(task.projectId)).filter((f) => f.requiredForDone && f.kind !== "checkbox");
    if (required.length) {
      const values = await loadFieldValues(task.id);
      const missing = required.filter((f) => !(values.get(f.id) ?? "").trim());
      if (missing.length) return `Fill in ${missing.map((f) => f.name).join(", ")} before marking this done.`;
    }
    const requiredChecks = (await loadFields(task.projectId)).filter((f) => f.requiredForDone && f.kind === "checkbox");
    if (requiredChecks.length) {
      const values = await loadFieldValues(task.id);
      const unticked = requiredChecks.filter((f) => values.get(f.id) !== "true");
      if (unticked.length) return `Tick ${unticked.map((f) => f.name).join(", ")} before marking this done.`;
    }
  }
  return null;
}

/** With "Done means Done" on, every Definition of Done item must be ticked on the task. */
async function dodCheck(taskId: string, projectId: string): Promise<string | null> {
  const [p] = await db
    .select({ enforce: schema.projects.enforceDod, dod: schema.projects.definitionOfDone })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  if (!p?.enforce || !p.dod) return null;
  let raw: string;
  try {
    raw = decrypt(p.dod, scrumCtx.dod(projectId));
  } catch {
    return null;
  }
  const items = parseDod(raw);
  if (!items.length) return null;
  const ticked = new Set(
    (await db.select({ key: schema.taskDodChecks.itemKey }).from(schema.taskDodChecks).where(eq(schema.taskDodChecks.taskId, taskId))).map((r) => r.key),
  );
  const open = items.filter((i) => !ticked.has(i.key));
  if (!open.length) return null;
  return `Tick the Definition of Done first: ${open.length === 1 ? open[0].text : `${open.length} items are open`}.`;
}

/** For bulk moves: the ids that may move to `to` (others are skipped). */
export async function allowedForBulk(ids: string[], to: TaskStatus): Promise<{ allowed: string[]; skipped: number }> {
  if (!ids.length) return { allowed: [], skipped: 0 };
  const rows = await db
    .select({ id: schema.tasks.id, projectId: schema.tasks.projectId, cadence: schema.tasks.cadence, status: schema.tasks.status })
    .from(schema.tasks)
    .where(and(inArray(schema.tasks.id, ids)));
  const allowed: string[] = [];
  let skipped = 0;
  for (const r of rows) {
    if (await checkStatusChange(r, r.status, to)) skipped++;
    else allowed.push(r.id);
  }
  return { allowed, skipped };
}
