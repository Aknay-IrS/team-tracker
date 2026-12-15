import "server-only";
import { hostname } from "node:os";
import { sql } from "drizzle-orm";
import { bootstrapDb } from "@/lib/db";
import { runDailyJobs, runHourlyJobs } from "@/lib/jobs/run";

/*
 * Built-in scheduler for self-hosted installs (Docker sets SCHEDULER=on).
 * Vercel uses Vercel Cron → /api/cron/daily instead, so this never starts there.
 *
 *  - Hourly jobs: once per UTC hour, at the first check after the hour starts.
 *  - Daily jobs:  once per UTC day, at the first check at or after
 *                 DAILY_JOBS_HOUR (0–23, default 3 = 03:00 UTC, like the
 *                 Vercel cron). A server that was down at that hour catches up
 *                 later the same day.
 *
 * Several replicas may run this at once: each period is claimed through a
 * lease row in app_settings (key "schedulerLease:<kind>") with a single
 * conditional upsert, so exactly one replica runs it. A lease left "running"
 * by a crashed replica expires after LEASE_MINUTES and is then taken over.
 * Uses the bootstrap database (DATABASE_URL), which every replica shares even
 * when an external database is configured.
 */

type Kind = "hourly" | "daily";
type Lease = { period: string; state: "running" | "done" | "failed"; by: string; until: string };

const LEASE_MINUTES = 30;
const g = globalThis as unknown as { __trackerScheduler?: { timer: NodeJS.Timeout; running: boolean } };
const me = `${hostname()}:${process.pid}`;

/** "2026-12-15T03" (hour) / "2026-12-15" (day), UTC. Sortable as strings. */
const hourKey = (d: Date) => d.toISOString().slice(0, 13);
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export function dailyJobsHour(): number {
  const h = Number(process.env.DAILY_JOBS_HOUR ?? 3);
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 3;
}

/** Which periods are due at `now` (pure; exported for tests). */
export function duePeriods(now: Date): { kind: Kind; period: string }[] {
  const out: { kind: Kind; period: string }[] = [];
  if (now.getUTCHours() >= dailyJobsHour()) out.push({ kind: "daily", period: dayKey(now) });
  out.push({ kind: "hourly", period: hourKey(now) });
  return out;
}

const leaseKey = (kind: Kind) => `schedulerLease:${kind}`;

/**
 * Claims `period` for this process. Succeeds when no lease exists, the last
 * lease is for an older period, or a lease for this period is still "running"
 * past its expiry (its owner died). One atomic statement: safe across replicas.
 */
async function claim(kind: Kind, period: string): Promise<boolean> {
  const lease: Lease = { period, state: "running", by: me, until: new Date(Date.now() + LEASE_MINUTES * 60_000).toISOString() };
  const value = JSON.stringify(lease);
  const rows = await bootstrapDb.execute<{ key: string }>(sql`
    insert into app_settings (key, value, updated_at) values (${leaseKey(kind)}, ${value}, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()
    where (app_settings.value::jsonb ->> 'period') < ${period}
       or ((app_settings.value::jsonb ->> 'period') = ${period}
           and (app_settings.value::jsonb ->> 'state') = 'running'
           and (app_settings.value::jsonb ->> 'until')::timestamptz < now())
    returning key`);
  return rowsOf(rows).length > 0;
}

async function finish(kind: Kind, period: string, state: Lease["state"]) {
  const value = JSON.stringify({ period, state, by: me, until: new Date().toISOString() } satisfies Lease);
  await bootstrapDb.execute(sql`
    update app_settings set value = ${value}, updated_at = now()
    where key = ${leaseKey(kind)} and (value::jsonb ->> 'period') = ${period} and (value::jsonb ->> 'by') = ${me}`);
}

/** drizzle's execute() returns an array (neon-http, pglite) or { rows } (node-postgres). */
function rowsOf<T>(r: unknown): T[] {
  if (Array.isArray(r)) return r as T[];
  return ((r as { rows?: T[] })?.rows ?? []) as T[];
}

/** Locally remembered periods, so a replica doesn't hit the database every minute. */
const seen = new Map<Kind, string>();

/** One scheduler check. Never throws. Exported for tests. */
export async function tick(now = new Date()): Promise<void> {
  for (const { kind, period } of duePeriods(now)) {
    if (seen.get(kind) === period) continue;
    let mine = false;
    try {
      mine = await claim(kind, period);
    } catch (err) {
      console.error(`[scheduler] ${kind} ${period}: could not take the lease:`, err instanceof Error ? err.message : err);
      continue; // retry on the next tick
    }
    seen.set(kind, period);
    if (!mine) continue; // another replica has (or had) it
    const started = Date.now();
    try {
      const results = await (kind === "daily" ? runDailyJobs(now) : runHourlyJobs(now));
      const failed = Object.values(results).filter((v) => v === "failed").length;
      await finish(kind, period, failed ? "failed" : "done").catch(() => {});
      const summary = Object.entries(results).map(([k, v]) => `${k}=${String(v).slice(0, 60)}`).join(" ") || "no jobs";
      console.log(`[scheduler] ${kind} ${period} ${failed ? "finished with errors" : "ok"} in ${Date.now() - started} ms: ${summary}`);
    } catch (err) {
      await finish(kind, period, "failed").catch(() => {});
      console.error(`[scheduler] ${kind} ${period} failed after ${Date.now() - started} ms:`, err instanceof Error ? err.message : err);
    }
  }
}

/**
 * Starts the check loop once per process (from instrumentation.ts). Checks
 * every SCHEDULER_TICK_SECONDS (default 60, min 5) on the minute boundary.
 */
export function startScheduler() {
  if (g.__trackerScheduler) return;
  const secs = Math.max(5, Number(process.env.SCHEDULER_TICK_SECONDS) || 60);
  const state = { timer: undefined as unknown as NodeJS.Timeout, running: false };
  g.__trackerScheduler = state;
  const run = async () => {
    if (state.running) return; // a long job run is still going: skip this check
    state.running = true;
    try {
      await tick();
    } finally {
      state.running = false;
    }
  };
  // First check shortly after boot (lets migrations/DB routing settle), then aligned to the interval.
  setTimeout(() => {
    void run();
    const ms = secs * 1000;
    setTimeout(() => {
      void run();
      state.timer = setInterval(() => void run(), ms);
      state.timer.unref?.();
    }, ms - (Date.now() % ms)).unref?.();
  }, 5_000).unref?.();
  console.log(`[scheduler] started: hourly jobs every hour, daily jobs at ${String(dailyJobsHour()).padStart(2, "0")}:00 UTC (checks every ${secs}s)`);
}
