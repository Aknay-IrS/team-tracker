import "server-only";
import { runDigests } from "@/lib/jobs/digests";
import { runBlockerRadar } from "@/lib/jobs/blockers";
import { runFridayReports } from "@/lib/jobs/reports";
import { rollCycles } from "@/lib/jobs/cycles";
import { syncDbConfig } from "@/lib/db/external";
import { runWebhookRetries } from "@/lib/webhooks/deliver";
import { runReminders } from "@/lib/jobs/reminders";
import { runChannelDigests } from "@/lib/jobs/channel-digest";
import { runUpdateCheck } from "@/lib/license";

/**
 * Single entry point for scheduled work, shared by every trigger:
 *  - Vercel Cron → GET /api/cron/daily (once a day, 03:00 UTC), which calls
 *    runDailyJobs() and then runHourlyJobs() once.
 *  - The built-in scheduler of self-hosted installs (lib/scheduler.ts), which
 *    calls runHourlyJobs() every hour and runDailyJobs() once a day.
 *
 * Every job must be idempotent (safe to run twice for the same period) and
 * must never throw for one bad row. Add jobs by appending to the arrays.
 */
export type Job = [name: string, run: (now: Date) => Promise<string>];

export const DAILY_JOBS: Job[] = [
  ["cycles", rollCycles],
  ["blockers", runBlockerRadar],
  ["digests", runDigests],
  ["reports", runFridayReports],
  ["chat-digests", runChannelDigests],
  ["update-check", runUpdateCheck], // only when an admin switched it on; version numbers only
];

/** Hourly jobs (reminders that respect each person's time zone, retries, …). */
export const HOURLY_JOBS: Job[] = [
  ["reminders", runReminders],
  ["webhooks", runWebhookRetries],
];

async function runAll(jobs: Job[], now: Date) {
  await syncDbConfig(); // route jobs to the external database when one is configured
  const results: Record<string, string> = {};
  for (const [name, job] of jobs) {
    try {
      results[name] = await job(now);
    } catch (err) {
      console.error(`[jobs] ${name} failed`, err);
      results[name] = "failed";
    }
  }
  return results;
}

export const runDailyJobs = (now = new Date()) => runAll(DAILY_JOBS, now);
export const runHourlyJobs = (now = new Date()) => runAll(HOURLY_JOBS, now);
