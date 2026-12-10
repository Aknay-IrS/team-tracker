import { timingSafeEqual } from "node:crypto";
import { runDigests } from "@/lib/jobs/digests";
import { runBlockerRadar } from "@/lib/jobs/blockers";
import { runFridayReports } from "@/lib/jobs/reports";
import { rollCycles } from "@/lib/jobs/cycles";
import { syncDbConfig } from "@/lib/db/external";

/** Constant-time check of `Authorization: Bearer ${CRON_SECRET}`. */
function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const JOBS: [string, (now: Date) => Promise<string>][] = [
  ["cycles", rollCycles],
  ["blockers", runBlockerRadar],
  ["digests", runDigests],
  ["reports", runFridayReports],
];

/** Daily jobs, triggered by Vercel Cron (vercel.json) at 03:00 UTC = 08:30 IST. */
export async function GET(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  await syncDbConfig(); // route jobs to the external database when one is configured
  const now = new Date();
  const results: Record<string, string> = {};
  for (const [name, job] of JOBS) {
    try {
      results[name] = await job(now);
    } catch (err) {
      console.error(`[cron] ${name} failed`, err);
      results[name] = "failed";
    }
  }
  return Response.json({ ok: true, ranAt: now.toISOString(), results });
}
