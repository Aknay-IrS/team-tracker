import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import { sendMail } from "../mail/transport";
import { dayKey, weekBounds } from "../periods";
import { computeWeeklyReport, renderWeeklyReportEmail, reportCtx, reportSummary } from "../reports";

/**
 * Emails each active project's owner a short weekly summary (titles and counts
 * only, linking to /reports) and writes a `report` notification. Acts only on
 * Fridays (UTC) and at most once per project per day. Returns a cron summary.
 */
export async function runFridayReports(now: Date = new Date()): Promise<string> {
  // The cron runs at 03:00 UTC (08:30 IST), so the UTC weekday is the IST weekday.
  if (now.getUTCDay() !== 5) return "skipped (not Friday)";

  const monday = weekBounds(dayKey(now, "UTC"))[0];
  const projects = await db
    .select({
      id: schema.projects.id,
      ownerId: schema.projects.ownerId,
      ownerName: schema.users.name,
      ownerEmail: schema.users.email,
      ownerTz: schema.users.timezone,
    })
    .from(schema.projects)
    .innerJoin(schema.users, eq(schema.projects.ownerId, schema.users.id))
    .where(and(eq(schema.projects.status, "active"), isNotNull(schema.projects.ownerId), eq(schema.users.status, "active")));
  if (!projects.length) return "0 sent";

  // Idempotency: skip projects whose owner already got today's report notification.
  const dayStart = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  const existing = await db
    .select({ id: schema.notifications.id, userId: schema.notifications.userId, data: schema.notifications.data })
    .from(schema.notifications)
    .where(
      and(
        eq(schema.notifications.kind, "report"),
        inArray(
          schema.notifications.userId,
          projects.map((p) => p.ownerId!),
        ),
        gte(schema.notifications.createdAt, dayStart),
      ),
    );
  const done = new Set<string>();
  for (const n of existing) {
    try {
      const data = JSON.parse(decrypt(n.data ?? "", reportCtx.notificationData(n.id))) as { projectId?: string };
      if (data.projectId) done.add(`${n.userId}|${data.projectId}`);
    } catch {
      /* unreadable: ignore */
    }
  }

  let sent = 0;
  let failed = 0;
  for (const p of projects) {
    const owner = p.ownerId!;
    if (done.has(`${owner}|${p.id}`)) continue;
    try {
      const report = await computeWeeklyReport(p.id, monday, p.ownerTz || "UTC", now);
      if (!report) continue;
      const mail = renderWeeklyReportEmail(report, p.ownerName);
      await sendMail({ to: p.ownerEmail, ...mail });
      const id = randomUUID();
      const data = {
        projectId: p.id,
        projectName: report.project.name,
        title: report.project.name,
        week: report.week.from,
        href: `/reports?project=${p.id}&week=${report.week.from}`,
        ...reportSummary(report),
      };
      await db.insert(schema.notifications).values({
        id,
        userId: owner,
        taskId: null,
        actorId: null,
        kind: "report",
        data: encrypt(JSON.stringify(data), reportCtx.notificationData(id)),
        createdAt: now,
      });
      sent++;
    } catch (err) {
      failed++;
      console.error("[reports] weekly report failed", p.id, err);
    }
  }
  return `${sent} sent${failed ? `, ${failed} failed` : ""}`;
}
