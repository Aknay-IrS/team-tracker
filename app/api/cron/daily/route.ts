import { timingSafeEqual } from "node:crypto";
import { runDailyJobs, runHourlyJobs } from "@/lib/jobs/run";

/** Constant-time check of `Authorization: Bearer ${CRON_SECRET}`. */
function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Daily jobs, triggered by Vercel Cron (vercel.json) at 03:00 UTC = 08:30 IST. Self-hosted installs use lib/scheduler.ts instead. */
export async function GET(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  const now = new Date();
  const daily = await runDailyJobs(now);
  const hourly = await runHourlyJobs(now);
  return Response.json({ ok: true, ranAt: now.toISOString(), results: { ...daily, ...hourly } });
}
