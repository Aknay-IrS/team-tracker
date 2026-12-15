import "server-only";
import { and, eq, gte, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { listTasks, type TaskView } from "../data";
import { appUrl } from "../env";
import { addDays, dayKey, isValidTimezone, weekKeyOfDay, parseDay } from "../periods";
import { sendReminderEmail, type ReminderEmailSection } from "../email";
import { sendPushToUser } from "../push/send";
import { sendDm } from "../chat/dm";
import { loadReminderSettings } from "../chat/reminder-settings";
import type { CurrentUser } from "../auth";

/*
 * Personal reminders, once a day per person at their local reminder hour
 * (users.reminder_hour in users.timezone):
 *   - tasks due tomorrow, due today and overdue (one-off tasks assigned to them)
 *   - check-in nudges for recurring tasks: daily ones not checked in today,
 *     weekly ones on Friday if not checked in this week
 *   - optional weekday stand-up prompt (workspace setting, off by default)
 * Everything goes in ONE message per person per day (email if email_reminders,
 * push if notify_push, chat if notify_chat).
 *
 * Catch-up: the reminder "occurrence" is today if the local hour has passed,
 * else yesterday; it is sent at the first run that finds it unsent. So hourly
 * runs deliver at the chosen hour, and a once-a-day trigger (Vercel Cron at
 * 03:00 UTC) still delivers one message a day. A run within 12 h of the last
 * one counts as covering the occurrence, so switching from daily to hourly
 * never sends twice in a morning.
 *
 * Dedupe: reminders_sent (user, kind, period, subject). kind "run" marks the
 * occurrence; each task line is claimed with subject = task id so a task is
 * never listed twice for the same period.
 */

const MAX_PER_SECTION = 15;
const COVER_MS = 12 * 60 * 60 * 1000;

const localHour = (now: Date, tz: string) =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(now)) % 24;

const shortDate = (day: string) =>
  parseDay(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

type Claim = { kind: string; periodKey: string; subject: string; taskId: string | null };

/** Inserts dedupe rows; returns the ones that were new (others were already sent). */
async function claim(userId: string, claims: Claim[], now: Date): Promise<Set<string>> {
  if (!claims.length) return new Set();
  const rows = await db
    .insert(schema.remindersSent)
    .values(claims.map((c) => ({ userId, taskId: c.taskId, kind: c.kind, periodKey: c.periodKey, subject: c.subject, createdAt: now })))
    .onConflictDoNothing()
    .returning({ kind: schema.remindersSent.kind, subject: schema.remindersSent.subject });
  return new Set(rows.map((r) => `${r.kind}|${r.subject}`));
}

type UserRow = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
  timezone: string;
  reminderHour: number;
  emailReminders: boolean;
  notifyPush: boolean;
  notifyChat: boolean;
};

export type ReminderOutcome = { userId: string; sent: boolean; items: number; channels: string[] };

/** Builds and sends one person's reminder for occurrence `occ` (already claimed). */
async function remindUser(u: UserRow, tz: string, now: Date, standupPrompt: boolean): Promise<ReminderOutcome> {
  const today = dayKey(now, tz);
  const tomorrow = addDays(today, 1);
  const week = weekKeyOfDay(today);
  const dow = parseDay(today).getUTCDay(); // 0 Sun … 6 Sat, in the person's zone
  const viewer: CurrentUser = { id: u.id, role: u.role, sessionId: "", email: u.email, name: u.name, timezone: tz };

  // One-off tasks assigned to them, not done, not paused, due by tomorrow (listTasks applies access + hides archived projects).
  const due = await listTasks(viewer, {
    assigneeId: u.id,
    cadence: ["once"],
    status: ["todo", "in_progress", "blocked"],
    dueTo: tomorrow,
  });
  const overdue = due.filter((t) => t.dueDate && t.dueDate < today);
  const dueToday = due.filter((t) => t.dueDate === today);
  const dueTomorrow = due.filter((t) => t.dueDate === tomorrow);

  // Recurring tasks: daily every day, weekly on Friday, only when not yet checked in for the period.
  const recurring = (
    await listTasks(viewer, { assigneeId: u.id, cadence: ["daily", "weekly"], status: ["todo", "in_progress", "blocked"] })
  ).filter((t) => t.cadence === "daily" || dow === 5);
  let nudges: TaskView[] = [];
  if (recurring.length) {
    const done = await db
      .select({ taskId: schema.taskCheckins.taskId })
      .from(schema.taskCheckins)
      .where(
        and(
          inArray(
            schema.taskCheckins.taskId,
            recurring.map((t) => t.id),
          ),
          inArray(schema.taskCheckins.periodKey, [today, week]),
        ),
      );
    const doneIds = new Set(done.map((d) => d.taskId));
    nudges = recurring.filter((t) => !doneIds.has(t.id));
  }
  const wantsStandup = standupPrompt && dow >= 1 && dow <= 5;

  const claims: Claim[] = [
    ...overdue.map((t) => ({ kind: "overdue", periodKey: today, subject: t.id, taskId: t.id })),
    ...dueToday.map((t) => ({ kind: "due_today", periodKey: today, subject: t.id, taskId: t.id })),
    ...dueTomorrow.map((t) => ({ kind: "due_tomorrow", periodKey: today, subject: t.id, taskId: t.id })),
    ...nudges.map((t) => ({ kind: "checkin", periodKey: t.cadence === "daily" ? today : week, subject: t.id, taskId: t.id })),
    ...(wantsStandup ? [{ kind: "standup", periodKey: today, subject: "", taskId: null }] : []),
  ];
  const fresh = await claim(u.id, claims, now);
  const keep = (kind: string, list: TaskView[]) => list.filter((t) => fresh.has(`${kind}|${t.id}`));
  const sOverdue = keep("overdue", overdue);
  const sToday = keep("due_today", dueToday);
  const sTomorrow = keep("due_tomorrow", dueTomorrow);
  const sNudges = keep("checkin", nudges);
  const sStandup = fresh.has("standup|");
  const items = sOverdue.length + sToday.length + sTomorrow.length + sNudges.length;
  if (!items && !sStandup) return { userId: u.id, sent: false, items: 0, channels: [] };

  const sections: ReminderEmailSection[] = [];
  const add = (heading: string, list: TaskView[], note: (t: TaskView) => string | undefined) => {
    if (!list.length) return;
    sections.push({
      heading,
      items: list.slice(0, MAX_PER_SECTION).map((t) => ({ key: t.key, title: t.title, note: note(t) })),
      more: Math.max(0, list.length - MAX_PER_SECTION),
    });
  };
  add("Overdue", sOverdue, (t) => (t.dueDate ? `due ${shortDate(t.dueDate)}` : undefined));
  add("Due today", sToday, (t) => t.projectName ?? undefined);
  add("Due tomorrow", sTomorrow, (t) => t.projectName ?? undefined);
  add("Check in", sNudges, (t) => (t.cadence === "daily" ? "today" : "this week"));

  const counts = [
    sOverdue.length && `${sOverdue.length} overdue`,
    sToday.length && `${sToday.length} due today`,
    sTomorrow.length && `${sTomorrow.length} due tomorrow`,
    sNudges.length && `${sNudges.length} to check in`,
  ].filter(Boolean);
  const subject = counts.length ? `Reminder: ${counts.join(", ")}` : "Time for your stand-up";

  const channels: string[] = [];
  if (u.emailReminders) {
    try {
      await sendReminderEmail({ to: u.email, name: u.name, subject, sections, standup: sStandup });
      channels.push("email");
    } catch (err) {
      console.error("[reminders] email failed", err instanceof Error ? err.message : err);
    }
  }
  const lines = sections.flatMap((s) => [
    `${s.heading}:`,
    ...s.items.map((i) => `• ${i.key} ${i.title}${i.note ? ` (${i.note})` : ""}`),
    ...(s.more ? [`• and ${s.more} more`] : []),
  ]);
  if (sStandup) lines.push(counts.length ? "Also: post your stand-up." : "Post what you did yesterday and what's next.");
  const link = sStandup && !counts.length ? "/standup" : "/dashboard";
  if (u.notifyPush) {
    const first = [...sOverdue, ...sToday, ...sTomorrow, ...sNudges].slice(0, 3).map((t) => `${t.key} ${t.title}`);
    try {
      await sendPushToUser(u.id, { title: subject, body: first.join(" · ") || lines.join(" "), url: link, tag: `reminders:${today}` });
      channels.push("push");
    } catch (err) {
      console.error("[reminders] push failed", err instanceof Error ? err.message : err);
    }
  }
  if (u.notifyChat) {
    const r = await sendDm({ ...u, notifyChat: true }, { title: subject, text: lines.join("\n"), url: `${appUrl()}${link}`, linkLabel: sStandup && !counts.length ? "Post stand-up" : "Open" });
    if (r.result === "sent") channels.push(r.provider ?? "chat");
  }
  return { userId: u.id, sent: true, items, channels };
}

/** Hourly job (also safe once a day). Returns a short summary for the cron log. */
export async function runReminders(now: Date = new Date()): Promise<string> {
  const outcomes = await runRemindersDetailed(now);
  const sent = outcomes.filter((o) => o.sent);
  return `${sent.length} reminder${sent.length === 1 ? "" : "s"}, ${sent.reduce((a, o) => a + o.items, 0)} item(s)`;
}

export async function runRemindersDetailed(now: Date = new Date()): Promise<ReminderOutcome[]> {
  const users = (await db
    .select({
      id: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      role: schema.users.role,
      timezone: schema.users.timezone,
      reminderHour: schema.users.reminderHour,
      emailReminders: schema.users.emailReminders,
      notifyPush: schema.users.notifyPush,
      notifyChat: schema.users.notifyChat,
    })
    .from(schema.users)
    .where(and(eq(schema.users.status, "active"), isNotNull(schema.users.emailVerifiedAt)))) as UserRow[];
  const { standupPrompt } = await loadReminderSettings();
  const out: ReminderOutcome[] = [];
  for (const u of users) {
    try {
      if (!u.emailReminders && !u.notifyPush && !u.notifyChat) continue;
      const tz = isValidTimezone(u.timezone) ? u.timezone : "UTC";
      const today = dayKey(now, tz);
      const hour = Math.min(23, Math.max(0, u.reminderHour));
      const occ = localHour(now, tz) >= hour ? today : addDays(today, -1);

      // Claim this occurrence (atomic: a concurrent run gets nothing back).
      const [mark] = await db
        .insert(schema.remindersSent)
        .values({ userId: u.id, kind: "run", periodKey: occ, subject: "", createdAt: now })
        .onConflictDoNothing()
        .returning({ id: schema.remindersSent.id });
      if (!mark) continue;
      // Covered by a run less than 12 h ago (e.g. yesterday's catch-up this morning).
      const [recent] = await db
        .select({ id: schema.remindersSent.id })
        .from(schema.remindersSent)
        .where(
          and(
            eq(schema.remindersSent.userId, u.id),
            eq(schema.remindersSent.kind, "run"),
            ne(schema.remindersSent.id, mark.id),
            gte(schema.remindersSent.createdAt, new Date(now.getTime() - COVER_MS)),
            sql`${schema.remindersSent.createdAt} <= ${now.toISOString()}::timestamptz`,
          ),
        )
        .limit(1);
      if (recent) continue;
      out.push(await remindUser(u, tz, now, standupPrompt));
    } catch (err) {
      console.error("[reminders] failed for a user", err instanceof Error ? err.message : err);
    }
  }
  return out;
}
