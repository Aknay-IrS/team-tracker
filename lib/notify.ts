import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt, encrypt } from "./crypto";
import { canAccessTask, ctx } from "./data";
import { formatTaskKey } from "./key-format";
import { sendNotificationEmail } from "./email";
import { appUrl } from "./env";
import { sendPushToUser } from "./push/send";
import { sendDm } from "./chat/dm";
import { postActivityToChannels } from "./chat/events";
import { notificationSentence } from "@/components/notifications/format";
import type { CurrentUser } from "./auth";
import type { ActivityEvent } from "./activity";
import type { NotificationData, NotificationKind } from "@/components/notifications/format";

export type { NotificationData, NotificationKind };

/* ─── Encryption ──────────────────────────────────────────────────────────── */

/** Encryption context for `notifications.data`. */
export const notificationCtx = (id: string) => `notification:${id}:data`;

export function decodeNotificationData(id: string, data: string | null): NotificationData {
  if (!data) return {};
  try {
    return JSON.parse(decrypt(data, notificationCtx(id))) as NotificationData;
  } catch {
    return {};
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/* ─── Watching ────────────────────────────────────────────────────────────── */

/** Subscribes a user to a task's updates (idempotent). */
export async function watch(taskId: string, userId: string): Promise<void> {
  await db.insert(schema.taskWatchers).values({ taskId, userId }).onConflictDoNothing();
}

export async function unwatch(taskId: string, userId: string): Promise<void> {
  await db
    .delete(schema.taskWatchers)
    .where(and(eq(schema.taskWatchers.taskId, taskId), eq(schema.taskWatchers.userId, userId)));
}

/* ─── Creating notifications ──────────────────────────────────────────────── */

type Recipient = {
  id: string;
  name: string;
  email: string;
  role: CurrentUser["role"];
  timezone: string;
  emailMentions: boolean;
  notifyPush: boolean;
  notifyChat: boolean;
};

/** Active, verified users among `ids` who can still see the task. */
async function eligibleRecipients(taskId: string, ids: string[]): Promise<Recipient[]> {
  if (!ids.length) return [];
  const rows = await db
    .select({
      id: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      role: schema.users.role,
      timezone: schema.users.timezone,
      status: schema.users.status,
      verified: schema.users.emailVerifiedAt,
      emailMentions: schema.users.emailMentions,
      notifyPush: schema.users.notifyPush,
      notifyChat: schema.users.notifyChat,
    })
    .from(schema.users)
    .where(inArray(schema.users.id, ids));
  const active = rows.filter((u) => u.status === "active" && u.verified);
  const allowed = await Promise.all(
    active.map((u) =>
      canAccessTask({ id: u.id, role: u.role, sessionId: "", email: u.email, name: u.name, timezone: u.timezone }, taskId),
    ),
  );
  return active.filter((_, i) => allowed[i]);
}

/** Key + title snapshot of a task (null if it no longer exists). */
export async function taskSnapshot(taskId: string): Promise<{ key: string; title: string } | null> {
  const [row] = await db
    .select({ title: schema.tasks.title, number: schema.tasks.number, projectId: schema.tasks.projectId, projectKey: schema.projects.key })
    .from(schema.tasks)
    .leftJoin(schema.projects, eq(schema.tasks.projectId, schema.projects.id))
    .where(eq(schema.tasks.id, taskId));
  if (!row) return null;
  let title = "";
  try {
    title = decrypt(row.title, ctx.taskTitle(taskId));
  } catch {
    title = "";
  }
  return { key: formatTaskKey(row.projectId ? row.projectKey : null, row.number), title };
}

/** Runs `fn` after the response when inside a request, otherwise right away (cron, scripts). */
function later(fn: () => Promise<void>) {
  const safe = () => fn().catch((err) => console.error("[notify] background work failed", err));
  try {
    after(safe);
  } catch {
    void safe();
  }
}

/**
 * Inserts notifications (data encrypted). For `mention` / `assigned`, also sends
 * the instant email to users with `email_mentions` on and stamps `emailed_at`.
 * Callers are responsible for access checks (see `onActivity`); other jobs
 * (blocker radar, weekly report) may use this directly.
 */
export async function createNotifications(
  items: { userId: string; taskId: string | null; actorId: string | null; kind: NotificationKind; data: NotificationData }[],
): Promise<string[]> {
  if (!items.length) return [];
  const rows = items.map((n) => {
    const id = randomUUID();
    return {
      id,
      userId: n.userId,
      taskId: n.taskId,
      actorId: n.actorId,
      kind: n.kind,
      data: encrypt(JSON.stringify(n.data), notificationCtx(id)),
    };
  });
  await db.insert(schema.notifications).values(rows);
  return rows.map((r) => r.id);
}

async function sendInstantEmails(
  sends: { notificationId: string; to: Recipient; kind: "mention" | "assigned" }[],
  actorId: string | null,
  snap: { key: string; title: string },
) {
  if (!sends.length) return;
  let actorName = "Someone";
  if (actorId) {
    const [a] = await db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, actorId));
    if (a) actorName = a.name;
  }
  await Promise.all(
    sends.map(async (s) => {
      try {
        await sendNotificationEmail({
          to: s.to.email,
          name: s.to.name,
          kind: s.kind,
          actorName,
          taskKey: snap.key,
          taskTitle: snap.title,
        });
        await db
          .update(schema.notifications)
          .set({ emailedAt: new Date() })
          .where(eq(schema.notifications.id, s.notificationId));
      } catch (err) {
        console.error("[notify] instant email failed", s.kind, err);
      }
    }),
  );
}

/**
 * Push + personal chat message for each new notification (one per person per
 * event), honoring notify_push / notify_chat. Runs after the response; each
 * delivery is isolated so one failure never affects the others.
 */
async function deliverElsewhere(
  items: { to: Recipient; kind: NotificationKind }[],
  actorId: string | null,
  data: NotificationData,
  taskId: string,
) {
  const wanted = items.filter((i) => i.to.notifyPush || i.to.notifyChat);
  if (!wanted.length) return;
  let actorName: string | null = null;
  if (actorId) {
    const [a] = await db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, actorId));
    actorName = a?.name ?? null;
  }
  const key = String(data.key ?? "");
  const title = String(data.title ?? "");
  const path = `/t/${encodeURIComponent(key)}`;
  await Promise.all(
    wanted.map(async ({ to, kind }) => {
      const sentence = notificationSentence(kind, data, actorName);
      const subject = `${key} ${title}`.trim();
      if (to.notifyPush) {
        await sendPushToUser(to.id, { title: sentence, body: subject, url: path, tag: `task:${taskId}` }).catch((err) =>
          console.error("[notify] push failed", err instanceof Error ? err.message : err),
        );
      }
      if (to.notifyChat) {
        await sendDm(to, { title: sentence, text: subject, url: `${appUrl()}${path}`, linkLabel: "Open task" });
      }
    }),
  );
}

/* ─── Fan-out ─────────────────────────────────────────────────────────────── */

async function watcherIds(taskId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: schema.taskWatchers.userId })
    .from(schema.taskWatchers)
    .where(eq(schema.taskWatchers.taskId, taskId));
  return rows.map((r) => r.userId);
}

/**
 * Called by `recordActivity` after every activity row is written. Never throws.
 * - `assignee` → the new assignee gets `assigned`
 * - `comment`  → watchers get `comment`, mentioned users get `mention` (wins);
 *                the commenter and mentioned users start watching
 * - `status`   → watchers get `status`
 * The actor is never notified; recipients must be active and able to see the task.
 */
export async function onActivity(event: ActivityEvent): Promise<void> {
  try {
    // Team chat channels (Slack / Teams / Google Chat) subscribed to this project.
    if (event.kind === "created" || event.kind === "status" || event.kind === "assignee" || event.kind === "comment") {
      later(() => postActivityToChannels(event));
    }
    if (event.kind !== "assignee" && event.kind !== "comment" && event.kind !== "status") return;
    const { taskId, actorId, data } = event;
    const wanted = new Map<string, NotificationKind>();

    if (event.kind === "assignee") {
      if (isId(data.to)) wanted.set(data.to, "assigned");
    } else if (event.kind === "comment") {
      const mentions = Array.isArray(data.mentions) ? [...new Set(data.mentions.filter(isId))].slice(0, 50) : [];
      // An edit only notifies people newly mentioned in it.
      if (!data.edited) for (const id of await watcherIds(taskId)) wanted.set(id, "comment");
      for (const id of mentions) wanted.set(id, "mention");
      // Commenters and mentioned people follow the conversation from now on.
      const followers = (await eligibleRecipients(taskId, mentions)).map((u) => u.id);
      if (actorId) followers.push(actorId);
      await Promise.all(followers.map((id) => watch(taskId, id).catch(() => undefined)));
    } else {
      for (const id of await watcherIds(taskId)) wanted.set(id, "status");
    }

    if (actorId) wanted.delete(actorId);
    if (!wanted.size) return;

    const [recipients, snap] = await Promise.all([eligibleRecipients(taskId, [...wanted.keys()]), taskSnapshot(taskId)]);
    if (!recipients.length || !snap) return;

    const payload: NotificationData = { key: snap.key, title: snap.title };
    if (event.kind === "status") Object.assign(payload, { from: data.from ?? null, to: data.to ?? null });

    const list = recipients.map((u) => ({ user: u, kind: wanted.get(u.id)! }));
    const ids = await createNotifications(
      list.map((r) => ({ userId: r.user.id, taskId, actorId, kind: r.kind, data: payload })),
    );

    const sends = list
      .map((r, i) => ({ notificationId: ids[i], to: r.user, kind: r.kind }))
      .filter((s): s is { notificationId: string; to: Recipient; kind: "mention" | "assigned" } =>
        (s.kind === "mention" || s.kind === "assigned") && s.to.emailMentions,
      );
    if (sends.length) later(() => sendInstantEmails(sends, actorId, snap));
    later(() => deliverElsewhere(list.map((r) => ({ to: r.user, kind: r.kind })), actorId, payload, taskId));
  } catch (err) {
    console.error("[notify] onActivity failed", event.kind, err);
  }
}
