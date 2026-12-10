import "server-only";
import { and, asc, eq, gte, lt, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { dayKey } from "@/lib/periods";
import { completeCycleCore, projectsWithCycles, startCycleCore } from "@/lib/planning";

/**
 * Daily: completes active cycles whose end date has passed (unfinished tasks roll
 * to the next planned cycle, else the backlog), then starts the earliest planned
 * cycle whose start date has arrived, in projects with no active cycle. Dates are
 * read in the project owner's time zone. Returns a short summary for the cron log.
 */
export async function rollCycles(now: Date = new Date(), opts: { projectId?: string } = {}): Promise<string> {
  let completed = 0;
  let rolled = 0;
  let started = 0;

  const projects = (await projectsWithCycles(["active", "planned"])).filter((p) => !opts.projectId || p.projectId === opts.projectId);
  for (const p of projects) {
    const today = dayKey(now, p.timezone ?? "UTC");

    const ended = await db
      .select({ id: schema.cycles.id })
      .from(schema.cycles)
      .where(and(eq(schema.cycles.projectId, p.projectId), eq(schema.cycles.status, "active"), lt(schema.cycles.endDate, today)));
    for (const c of ended) {
      const res = await completeCycleCore(c.id, null, now);
      if (res) {
        completed++;
        rolled += res.moved;
      }
    }

    const [due] = await db
      .select({ id: schema.cycles.id })
      .from(schema.cycles)
      .where(
        and(
          eq(schema.cycles.projectId, p.projectId),
          eq(schema.cycles.status, "planned"),
          lte(schema.cycles.startDate, today),
          gte(schema.cycles.endDate, today),
        ),
      )
      .orderBy(asc(schema.cycles.startDate))
      .limit(1);
    // startCycleCore refuses if the project still has an active cycle.
    if (due && (await startCycleCore(due.id, today))) started++;
  }

  return `completed ${completed} cycle${completed === 1 ? "" : "s"} (${rolled} task${rolled === 1 ? "" : "s"} rolled over), started ${started}`;
}
