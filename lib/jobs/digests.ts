import "server-only";
import { and, asc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { listTasks } from "../data";
import { decodeNotificationData } from "../notify";
import { sendDigestEmail, type DigestTask } from "../email";
import { notificationSentence, safeAppPath } from "@/components/notifications/format";

const DAY_MS = 24 * 60 * 60 * 1000;
const MARKER = "digestLastRun";

/**
 * Claims today's run (UTC date) atomically in `app_settings`; false if another
 * run already claimed it, so a repeated cron call never sends twice.
 */
async function claimDay(day: string): Promise<boolean> {
  const rows = await db
    .insert(schema.appSettings)
    .values({ key: MARKER, value: day })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { value: day, updatedAt: new Date() },
      setWhere: sql`${schema.appSettings.value} < ${day}`,
    })
    .returning({ key: schema.appSettings.key });
  return rows.length > 0;
}

/**
 * Daily digest: for each active user with `email_digest` on, one email listing
 * the unread notifications of the last 24 h that weren't already emailed
 * instantly, grouped by task. Sent notifications get `emailed_at`, so nothing
 * is ever emailed twice. Returns a short summary for the cron log.
 */
export async function runDigests(now: Date = new Date()): Promise<string> {
  const day = now.toISOString().slice(0, 10);
  if (!(await claimDay(day))) return `already ran for ${day}`;

  const since = new Date(now.getTime() - DAY_MS);
  const pending = await db
    .select({ n: schema.notifications, actorName: schema.users.name })
    .from(schema.notifications)
    .leftJoin(schema.users, eq(schema.notifications.actorId, schema.users.id))
    .where(
      and(
        isNull(schema.notifications.readAt),
        isNull(schema.notifications.emailedAt),
        gte(schema.notifications.createdAt, since),
      ),
    )
    .orderBy(asc(schema.notifications.createdAt));
  if (!pending.length) return "0 digests (nothing pending)";

  const userIds = [...new Set(pending.map((p) => p.n.userId))];
  const users = await db
    .select()
    .from(schema.users)
    .where(
      and(inArray(schema.users.id, userIds), eq(schema.users.status, "active"), eq(schema.users.emailDigest, true)),
    );

  let sent = 0;
  let items = 0;
  let failed = 0;
  for (const u of users) {
    if (!u.emailVerifiedAt) continue;
    try {
      const mine = pending.filter((p) => p.n.userId === u.id);
      const viewer = { id: u.id, role: u.role, sessionId: "", email: u.email, name: u.name, timezone: u.timezone };
      // Current key/title, and only tasks the user can still see.
      const taskIds = [...new Set(mine.flatMap((p) => (p.n.taskId ? [p.n.taskId] : [])))];
      const visible = taskIds.length ? await listTasks(viewer, { ids: taskIds, includePaused: true }) : [];
      const byId = new Map(visible.map((t) => [t.id, t]));

      const groups = new Map<string, DigestTask>();
      const included: string[] = [];
      for (const { n, actorName } of mine) {
        const data = decodeNotificationData(n.id, n.data);
        const sentence = notificationSentence(n.kind, data, actorName);
        if (!n.taskId) {
          // Task-less items (weekly report) link to their own app path.
          const href = safeAppPath(data.href);
          const title = typeof data.title === "string" ? data.title : null;
          if (!href || !title) continue;
          groups.set(`n:${n.id}`, { key: null, title, href, items: [{ sentence, at: n.createdAt }] });
          included.push(n.id);
          continue;
        }
        const task = byId.get(n.taskId);
        if (!task) continue;
        const group = groups.get(task.id) ?? { key: task.key, title: task.title, items: [] };
        group.items.push({ sentence, at: n.createdAt });
        groups.set(task.id, group);
        included.push(n.id);
      }
      if (!included.length) continue;

      await sendDigestEmail({ to: u.email, name: u.name, tasks: [...groups.values()], total: included.length });
      await db
        .update(schema.notifications)
        .set({ emailedAt: now })
        .where(inArray(schema.notifications.id, included));
      sent++;
      items += included.length;
    } catch (err) {
      failed++;
      console.error("[digests] failed for a user", err);
    }
  }
  return `${sent} digest${sent === 1 ? "" : "s"}, ${items} item${items === 1 ? "" : "s"}${failed ? `, ${failed} failed` : ""}`;
}
