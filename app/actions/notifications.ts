"use server";

import { revalidatePath } from "next/cache";
import { and, count, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { decrypt } from "@/lib/crypto";
import { accessibleProjectIds, canAccessTask, ctx } from "@/lib/data";
import { formatTaskKey } from "@/lib/key-format";
import { decodeNotificationData, unwatch, watch } from "@/lib/notify";
import type { ActionResult } from "@/app/actions/work";
import { safeAppPath, type NotificationData } from "@/components/notifications/format";

const fail = (error: string): ActionResult => ({ ok: false, error });
const changed = () => revalidatePath("/", "layout");

export type NotificationItem = {
  id: string;
  kind: string;
  actorId: string | null;
  actorName: string | null;
  taskId: string | null;
  /** Current task key (falls back to the snapshot). */
  taskKey: string | null;
  taskTitle: string | null;
  data: Pick<NotificationData, "from" | "to" | "reason" | "days">;
  /** Where a task-less item (e.g. the weekly report) leads. */
  href: string | null;
  read: boolean;
  createdAt: string;
};

/** Of `taskIds`, the ones this user can still see, with their current key and title. */
async function visibleTasks(user: CurrentUser, taskIds: string[]) {
  const out = new Map<string, { key: string; title: string | null }>();
  const ids = [...new Set(taskIds)];
  if (!ids.length) return out;
  const [projects, rows] = await Promise.all([
    accessibleProjectIds(user),
    db
      .select({
        id: schema.tasks.id,
        number: schema.tasks.number,
        title: schema.tasks.title,
        projectId: schema.tasks.projectId,
        createdById: schema.tasks.createdById,
        assigneeId: schema.tasks.assigneeId,
        projectKey: schema.projects.key,
      })
      .from(schema.tasks)
      .leftJoin(schema.projects, eq(schema.tasks.projectId, schema.projects.id))
      .where(inArray(schema.tasks.id, ids)),
  ]);
  for (const t of rows) {
    const ok =
      projects === "all" ||
      (t.projectId ? projects.includes(t.projectId) : t.createdById === user.id || t.assigneeId === user.id);
    if (!ok) continue;
    let title: string | null = null;
    try {
      title = decrypt(t.title, ctx.taskTitle(t.id));
    } catch {
      title = null;
    }
    out.set(t.id, { key: formatTaskKey(t.projectId ? t.projectKey : null, t.number), title });
  }
  return out;
}

const ListInput = z
  .object({
    unreadOnly: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).optional(),
    /** ISO timestamp: only items older than this (for "Load more"). */
    before: z.string().datetime().optional(),
  })
  .optional();

export async function listNotifications(
  input?: z.input<typeof ListInput>,
): Promise<{ ok: true; items: NotificationItem[]; hasMore: boolean } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = ListInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const { unreadOnly = false, limit = 30, before } = parsed.data ?? {};

  const rows = await db
    .select({ n: schema.notifications, actorName: schema.users.name })
    .from(schema.notifications)
    .leftJoin(schema.users, eq(schema.notifications.actorId, schema.users.id))
    .where(
      and(
        eq(schema.notifications.userId, user.id),
        unreadOnly ? isNull(schema.notifications.readAt) : undefined,
        before ? lt(schema.notifications.createdAt, new Date(before)) : undefined,
      ),
    )
    .orderBy(desc(schema.notifications.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const tasks = await visibleTasks(
    user,
    page.flatMap((r) => (r.n.taskId ? [r.n.taskId] : [])),
  );

  const items: NotificationItem[] = [];
  for (const { n, actorName } of page) {
    const task = n.taskId ? tasks.get(n.taskId) : null;
    if (n.taskId && !task) continue; // access lost since
    const data = decodeNotificationData(n.id, n.data);
    items.push({
      id: n.id,
      kind: n.kind,
      actorId: n.actorId,
      actorName: actorName ?? null,
      taskId: n.taskId,
      taskKey: task?.key ?? (typeof data.key === "string" ? data.key : null),
      taskTitle:
        task?.title ??
        (typeof data.title === "string" ? data.title : typeof data.projectName === "string" ? data.projectName : null),
      data: { from: data.from ?? null, to: data.to ?? null, reason: data.reason ?? null, days: data.days ?? null },
      href: n.taskId ? null : (safeAppPath(data.href) ?? (n.kind === "report" ? "/reports" : null)),
      read: Boolean(n.readAt),
      createdAt: n.createdAt.toISOString(),
    });
  }
  return { ok: true, items, hasMore };
}

/** Unread notifications on tasks the user can still see. */
export async function unreadCount(): Promise<number> {
  const user = await requireUser();
  const rows = await db
    .select({ taskId: schema.notifications.taskId })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)))
    .limit(1000);
  if (!rows.length) return 0;
  const tasks = await visibleTasks(
    user,
    rows.flatMap((r) => (r.taskId ? [r.taskId] : [])),
  );
  return rows.filter((r) => !r.taskId || tasks.has(r.taskId)).length;
}

const Ids = z.array(z.string().uuid()).min(1).max(200);

export async function markRead(ids: string[]): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = Ids.safeParse(ids);
  if (!parsed.success) return fail("Invalid selection.");
  await db
    .update(schema.notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(schema.notifications.userId, user.id),
        inArray(schema.notifications.id, parsed.data),
        isNull(schema.notifications.readAt),
      ),
    );
  changed();
  return { ok: true };
}

export async function markAllRead(): Promise<ActionResult> {
  const user = await requireUser();
  await db
    .update(schema.notifications)
    .set({ readAt: new Date() })
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
  changed();
  return { ok: true };
}

/* ─── Watching ────────────────────────────────────────────────────────────── */

export async function getWatchState(
  taskId: string,
): Promise<{ ok: true; watching: boolean; count: number } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(taskId).success) return { ok: false, error: "Task not found." };
  if (!(await canAccessTask(user, taskId))) return { ok: false, error: "Task not found." };
  const [[total], [mine]] = await Promise.all([
    db.select({ n: count() }).from(schema.taskWatchers).where(eq(schema.taskWatchers.taskId, taskId)),
    db
      .select({ userId: schema.taskWatchers.userId })
      .from(schema.taskWatchers)
      .where(and(eq(schema.taskWatchers.taskId, taskId), eq(schema.taskWatchers.userId, user.id))),
  ]);
  return { ok: true, watching: Boolean(mine), count: total?.n ?? 0 };
}

export async function setWatch(taskId: string, on: boolean): Promise<ActionResult> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(taskId).success || typeof on !== "boolean") return fail("Invalid request.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  if (on) await watch(taskId, user.id);
  else await unwatch(taskId, user.id);
  changed();
  return { ok: true };
}

/* ─── Email preferences ───────────────────────────────────────────────────── */

export type EmailPrefs = { emailMentions: boolean; emailDigest: boolean };

export async function getEmailPrefs(): Promise<EmailPrefs> {
  const user = await requireUser();
  const [row] = await db
    .select({ emailMentions: schema.users.emailMentions, emailDigest: schema.users.emailDigest })
    .from(schema.users)
    .where(eq(schema.users.id, user.id));
  return { emailMentions: row?.emailMentions ?? true, emailDigest: row?.emailDigest ?? true };
}

const PrefsInput = z.object({ emailMentions: z.boolean().optional(), emailDigest: z.boolean().optional() }).strict();

export async function setEmailPrefs(input: Partial<EmailPrefs>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = PrefsInput.safeParse(input);
  if (!parsed.success) return fail("Invalid preferences.");
  const values = parsed.data;
  if (values.emailMentions === undefined && values.emailDigest === undefined) return { ok: true };
  await db.update(schema.users).set(values).where(eq(schema.users.id, user.id));
  changed();
  return { ok: true };
}
