import "server-only";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "./db";

export { PERSONAL_PREFIX, PROJECT_KEY_RE, formatTaskKey, parseTaskKey, suggestProjectKey } from "./key-format";

/** `app_settings` key holding the last personal task number handed out. */
export const PERSONAL_SEQ_KEY = "personalTaskSeq";

/**
 * Hands out the next task number for a project (or the workspace-wide personal
 * sequence when `projectId` is null). A single atomic `UPDATE … RETURNING`:
 * no interactive transaction needed (the Neon HTTP driver has none).
 */
export async function allocateTaskNumber(projectId: string | null): Promise<number> {
  if (projectId) {
    const [row] = await db
      .update(schema.projects)
      .set({ nextNumber: sql`${schema.projects.nextNumber} + 1` })
      .where(eq(schema.projects.id, projectId))
      .returning({ n: sql<number>`(${schema.projects.nextNumber} - 1)::int` });
    if (!row) throw new Error("Project not found.");
    return Number(row.n);
  }
  const [row] = await db
    .insert(schema.appSettings)
    // Normally seeded by migration 0002; if the row is missing, continue after the highest personal number.
    .values({
      key: PERSONAL_SEQ_KEY,
      value: sql`(select (coalesce(max(${schema.tasks.number}), 0) + 1)::text from ${schema.tasks} where ${schema.tasks.projectId} is null)`,
    })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { value: sql`(cast(${schema.appSettings.value} as integer) + 1)::text`, updatedAt: new Date() },
    })
    .returning({ value: schema.appSettings.value });
  return Number(row.value);
}
