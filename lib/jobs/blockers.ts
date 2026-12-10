import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "../db";
import { encrypt } from "../crypto";
import { radarForAllProjects, reportCtx } from "../reports";

/**
 * Blocker radar: tasks blocked (since their last status change) or overdue for
 * 2+ days. Each affected project's owner gets one `blocker` notification per
 * task per (UTC) day. Returns a short summary for the cron log.
 */
export async function runBlockerRadar(now: Date = new Date()): Promise<string> {
  const items = (await radarForAllProjects(now, "UTC")).filter((i) => i.ownerId);
  if (!items.length) return "0 flagged";

  const ownerIds = [...new Set(items.map((i) => i.ownerId!))];
  const activeOwners = new Set(
    (
      await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(and(inArray(schema.users.id, ownerIds), eq(schema.users.status, "active")))
    ).map((u) => u.id),
  );

  const dayStart = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  const already = new Set(
    (
      await db
        .select({ userId: schema.notifications.userId, taskId: schema.notifications.taskId })
        .from(schema.notifications)
        .where(
          and(
            eq(schema.notifications.kind, "blocker"),
            inArray(
              schema.notifications.taskId,
              items.map((i) => i.task.id),
            ),
            gte(schema.notifications.createdAt, dayStart),
          ),
        )
    ).map((n) => `${n.userId}|${n.taskId}`),
  );

  let created = 0;
  for (const item of items) {
    const owner = item.ownerId!;
    if (!activeOwners.has(owner) || already.has(`${owner}|${item.task.id}`)) continue;
    const id = randomUUID();
    const data = { key: item.task.key, title: item.task.title, reason: item.reason, days: item.days };
    await db.insert(schema.notifications).values({
      id,
      userId: owner,
      taskId: item.task.id,
      actorId: null,
      kind: "blocker",
      data: encrypt(JSON.stringify(data), reportCtx.notificationData(id)),
      createdAt: now,
    });
    already.add(`${owner}|${item.task.id}`);
    created++;
  }
  return `${items.length} flagged, ${created} notified`;
}
