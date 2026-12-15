import "server-only";
import { and, eq, gte, inArray, isNotNull, lt, lte, ne, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt } from "../crypto";
import { ctx } from "../data";
import { appUrl } from "../env";
import { formatTaskKey } from "../key-format";
import { addDays, dayKey, parseDay, weekBounds } from "../periods";
import { buildStandup, computeWeeklyReport, reportSummary, type TaskRef } from "../reports";
import { deliverToChannel, parseEvents } from "../chat/channels";
import type { ChannelEvent } from "../chat/constants";
import type { ChatMessage } from "../chat/types";
import type { CurrentUser } from "../auth";

/*
 * Daily channel summaries (Admin → Chat & reminders), per channel that asked
 * for them, scoped to the channel's project or every active project:
 *   due_summary     – tasks due today and overdue (key, title, assignee)
 *   daily_summary   – counts per project: due today / overdue / done yesterday
 *   standup_summary – weekdays: per person, done yesterday / in progress / blocked
 *   friday_report   – Fridays: the weekly report counts per project
 * Days are UTC (the cron runs at 03:00 UTC). Each channel is claimed once per
 * day in app_settings, so a repeated run never posts twice. Personal tasks are
 * never included; nothing but keys, titles, project names, status, names and
 * links is posted.
 */

const SUMMARY_EVENTS: ChannelEvent[] = ["due_summary", "daily_summary", "standup_summary", "friday_report"];
const MAX_LINES = 20;

/** Synthetic viewer that sees every project (only used to reuse report builders; personal tasks are filtered out). */
const SYSTEM_VIEWER: CurrentUser = {
  id: "00000000-0000-0000-0000-000000000000",
  sessionId: "",
  email: "",
  name: "Team Tracker",
  role: "admin",
  timezone: "UTC",
};

async function claimChannelDay(channelId: string, day: string): Promise<boolean> {
  const key = `chatDigest:${channelId}`;
  const rows = await db
    .insert(schema.appSettings)
    .values({ key, value: day })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { value: day, updatedAt: new Date() },
      setWhere: sql`${schema.appSettings.value} < ${day}`,
    })
    .returning({ key: schema.appSettings.key });
  return rows.length > 0;
}

type Project = { id: string; key: string; name: string };

async function activeProjects(): Promise<Project[]> {
  const rows = await db
    .select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name })
    .from(schema.projects)
    .where(eq(schema.projects.status, "active"));
  return rows.map((p) => {
    let name = p.key;
    try {
      name = decrypt(p.name, ctx.projectName(p.id));
    } catch {}
    return { id: p.id, key: p.key, name };
  });
}

const fmtDay = (day: string) => parseDay(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

type OpenTask = { id: string; key: string; title: string; projectId: string; dueDate: string; assigneeName: string | null };

/** Open one-off project tasks due on or before `today` (not paused). */
async function dueTasks(projectIds: string[], today: string): Promise<OpenTask[]> {
  if (!projectIds.length) return [];
  const rows = await db
    .select({
      id: schema.tasks.id,
      title: schema.tasks.title,
      number: schema.tasks.number,
      projectId: schema.tasks.projectId,
      projectKey: schema.projects.key,
      dueDate: schema.tasks.dueDate,
      assigneeName: schema.users.name,
    })
    .from(schema.tasks)
    .innerJoin(schema.projects, eq(schema.tasks.projectId, schema.projects.id))
    .leftJoin(schema.users, eq(schema.tasks.assigneeId, schema.users.id))
    .where(
      and(
        inArray(schema.tasks.projectId, projectIds),
        eq(schema.tasks.cadence, "once"),
        ne(schema.tasks.status, "done"),
        eq(schema.tasks.paused, false),
        isNotNull(schema.tasks.dueDate),
        lte(schema.tasks.dueDate, today),
      ),
    );
  return rows.map((r) => {
    let title = "";
    try {
      title = decrypt(r.title, ctx.taskTitle(r.id));
    } catch {}
    return { id: r.id, key: formatTaskKey(r.projectKey, r.number), title, projectId: r.projectId!, dueDate: r.dueDate!, assigneeName: r.assigneeName };
  });
}

async function doneYesterday(projectIds: string[], yesterday: string, today: string): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!projectIds.length) return map;
  const rows = await db
    .select({ projectId: schema.tasks.projectId, n: sql<number>`count(*)::int` })
    .from(schema.tasks)
    .where(
      and(
        inArray(schema.tasks.projectId, projectIds),
        eq(schema.tasks.status, "done"),
        gte(schema.tasks.completedAt, new Date(`${yesterday}T00:00:00Z`)),
        lt(schema.tasks.completedAt, new Date(`${today}T00:00:00Z`)),
      ),
    )
    .groupBy(schema.tasks.projectId);
  for (const r of rows) if (r.projectId) map.set(r.projectId, Number(r.n));
  return map;
}

function dailySummary(scope: Project[], due: OpenTask[], done: Map<string, number>, today: string, single: boolean): ChatMessage {
  const facts: [string, string][] = [];
  const lines: string[] = [];
  for (const p of scope) {
    const mine = due.filter((t) => t.projectId === p.id);
    const dueToday = mine.filter((t) => t.dueDate === today).length;
    const overdue = mine.length - dueToday;
    const d = done.get(p.id) ?? 0;
    if (!single && !dueToday && !overdue && !d) continue;
    const text = `${dueToday} due today · ${overdue} overdue · ${d} done yesterday`;
    if (facts.length < 10) facts.push([`${p.name} (${p.key})`, text]);
    else lines.push(`${p.name} (${p.key}): ${text}`);
  }
  return {
    title: `Daily summary for ${fmtDay(today)}${single ? `: ${scope[0].name}` : ""}`,
    text: facts.length ? (lines.length ? lines.join("\n") : undefined) : "Nothing due, overdue or completed yesterday.",
    facts,
    url: single ? `${appUrl()}/projects/${scope[0].id}` : `${appUrl()}/dashboard`,
    linkLabel: single ? "Open project" : "Open Team Tracker",
  };
}

function dueSummary(scope: Project[], due: OpenTask[], today: string, single: boolean): ChatMessage | null {
  if (!due.length) return null;
  const name = new Map(scope.map((p) => [p.id, p.name]));
  const sorted = [...due].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.key.localeCompare(b.key));
  const line = (t: OpenTask) =>
    `• ${t.key} ${t.title} (${t.dueDate === today ? "due today" : `overdue since ${t.dueDate}`}${t.assigneeName ? `, ${t.assigneeName}` : ", unassigned"}${single ? "" : `, ${name.get(t.projectId) ?? ""}`})`;
  const lines = sorted.slice(0, MAX_LINES).map(line);
  if (sorted.length > MAX_LINES) lines.push(`• and ${sorted.length - MAX_LINES} more`);
  const overdue = due.filter((t) => t.dueDate < today).length;
  return {
    title: `Due today: ${due.length - overdue}, overdue: ${overdue}${single ? ` (${scope[0].name})` : ""}`,
    text: lines.join("\n"),
    url: single ? `${appUrl()}/projects/${scope[0].id}` : `${appUrl()}/dashboard`,
    linkLabel: "Open Team Tracker",
  };
}

async function standupSummary(scope: Project[], single: boolean, now: Date): Promise<ChatMessage | null> {
  const s = await buildStandup(SYSTEM_VIEWER, { projectId: single ? scope[0].id : null, now });
  const inScope = new Set(scope.map((p) => p.id));
  const ok = (t: TaskRef) => Boolean(t.projectId && inScope.has(t.projectId));
  const lines: string[] = [];
  for (const p of s.people) {
    const done = p.yesterday.completed.filter(ok).length;
    const doing = p.today.inProgress.filter(ok).length;
    const blocked = p.blocked.filter((b) => ok(b.task)).length;
    if (!done && !doing && !blocked) continue;
    lines.push(`• ${p.name}: ${done} done, ${doing} in progress${blocked ? `, ${blocked} blocked` : ""}`);
  }
  if (!lines.length) return null;
  const more = lines.length > MAX_LINES ? [`• and ${lines.length - MAX_LINES} more people`] : [];
  return {
    title: `Stand-up for ${fmtDay(s.day)}${single ? `: ${scope[0].name}` : ""}`,
    text: [...lines.slice(0, MAX_LINES), ...more].join("\n"),
    url: `${appUrl()}/standup${single ? `?project=${encodeURIComponent(scope[0].id)}` : ""}`,
    linkLabel: "Open stand-up",
  };
}

async function fridayReport(scope: Project[], single: boolean, today: string, now: Date): Promise<ChatMessage | null> {
  const monday = weekBounds(today)[0];
  const facts: [string, string][] = [];
  for (const p of scope.slice(0, 10)) {
    const r = await computeWeeklyReport(p.id, monday, "UTC", now);
    if (!r) continue;
    const s = reportSummary(r);
    facts.push([
      `${p.name} (${p.key})`,
      `${s.completed} completed · ${s.inProgress} in progress · ${s.blocked} blocked · ${s.created} new · ${s.overdue} overdue · ${s.hours}h`,
    ]);
  }
  if (!facts.length) return null;
  return {
    title: `Weekly report, week of ${fmtDay(monday)}`,
    text: scope.length > 10 ? `Showing 10 of ${scope.length} projects.` : undefined,
    facts,
    url: single ? `${appUrl()}/reports?project=${encodeURIComponent(scope[0].id)}&week=${monday}` : `${appUrl()}/reports`,
    linkLabel: "Open report",
  };
}

/** Daily job. Returns a short summary for the cron log. */
export async function runChannelDigests(now: Date = new Date()): Promise<string> {
  const channels = (await db.select().from(schema.chatChannels).where(eq(schema.chatChannels.active, true)))
    .map((c) => ({ c, events: parseEvents(c.events).filter((e) => SUMMARY_EVENTS.includes(e)) }))
    .filter((x) => x.events.length);
  if (!channels.length) return "0 channels";

  const today = dayKey(now, "UTC");
  const yesterday = addDays(today, -1);
  const dow = parseDay(today).getUTCDay();
  const projects = await activeProjects();
  let posted = 0;
  let failed = 0;
  for (const { c, events } of channels) {
    try {
      const scope = c.projectId ? projects.filter((p) => p.id === c.projectId) : projects;
      if (!scope.length) continue;
      if (!(await claimChannelDay(c.id, today))) continue;
      const single = Boolean(c.projectId);
      const ids = scope.map((p) => p.id);
      const msgs: ChatMessage[] = [];
      const needDue = events.includes("due_summary") || events.includes("daily_summary");
      const due = needDue ? await dueTasks(ids, today) : [];
      if (events.includes("daily_summary")) msgs.push(dailySummary(scope, due, await doneYesterday(ids, yesterday, today), today, single));
      if (events.includes("due_summary")) {
        const m = dueSummary(scope, due, today, single);
        if (m) msgs.push(m);
      }
      if (events.includes("standup_summary") && dow >= 1 && dow <= 5) {
        const m = await standupSummary(scope, single, now);
        if (m) msgs.push(m);
      }
      if (events.includes("friday_report") && dow === 5) {
        const m = await fridayReport(scope, single, today, now);
        if (m) msgs.push(m);
      }
      for (const m of msgs) {
        const r = await deliverToChannel(c, m);
        if (r.ok) posted++;
        else failed++;
      }
    } catch (err) {
      failed++;
      console.error("[channel-digest] failed for a channel", err instanceof Error ? err.message : err);
    }
  }
  return `${posted} posted${failed ? `, ${failed} failed` : ""}`;
}
