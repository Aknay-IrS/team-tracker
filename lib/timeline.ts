/**
 * Forecast against a deadline: at the team's recent pace, when will the open work be done, and is
 * that before the release date / project target date? Pure, so the browser can use the types too.
 */

/** How fast the team goes: average done points of the last 3 finished sprints, and the usual sprint length. */
export type Pace = { avgVelocity: number | null; sprintDays: number };

export type DeadlineStatus =
  /** Nothing left. */
  | "done"
  /** Forecast lands before the deadline with some slack. */
  | "on_track"
  /** Forecast lands within a few days of the deadline. */
  | "at_risk"
  /** Forecast lands after the deadline, or the deadline has passed with work left. */
  | "late"
  /** No pace yet (no finished sprint), so no forecast. */
  | "unknown"
  /** A forecast, but no date to compare it with. */
  | "no_deadline";

export type TimelineForecast = {
  remaining: number;
  /** Open items with no points (not counted). */
  unpointed: number;
  avgVelocity: number | null;
  sprintDays: number;
  /** Sprints still needed at this pace (fractional rounded up). */
  sprintsLeft: number | null;
  /** Day the work should be done at this pace. */
  finishBy: string | null;
  deadline: string | null;
  status: DeadlineStatus;
  /** Days after the deadline (late) or before it (positive slack = negative value), when both dates exist. */
  slipDays: number | null;
};

/** Slack under which an on-time forecast still counts as "at risk". */
export const AT_RISK_DAYS = 3;

const parse = (d: string) => new Date(`${d}T00:00:00Z`).getTime();
const between = (a: string, b: string) => Math.round((parse(b) - parse(a)) / 86_400_000);
const plus = (d: string, n: number) => new Date(parse(d) + n * 86_400_000).toISOString().slice(0, 10);

export function timelineForecast(input: {
  remaining: number;
  unpointed: number;
  pace: Pace;
  today: string;
  deadline: string | null;
}): TimelineForecast {
  const { remaining, unpointed, pace, today, deadline } = input;
  const base = { remaining, unpointed, avgVelocity: pace.avgVelocity, sprintDays: pace.sprintDays, deadline };
  if (remaining <= 0 && unpointed === 0) {
    return { ...base, sprintsLeft: 0, finishBy: null, status: "done", slipDays: null };
  }
  if (remaining <= 0) return { ...base, sprintsLeft: null, finishBy: null, status: deadline && deadline < today ? "late" : "unknown", slipDays: null };
  const v = pace.avgVelocity;
  const sprints = v && v > 0 ? remaining / v : null;
  const finishBy = sprints === null ? null : plus(today, Math.max(1, Math.ceil(sprints * pace.sprintDays)));
  const sprintsLeft = sprints === null ? null : Math.ceil(sprints);
  // A passed deadline with work left is late whatever the pace says.
  if (deadline && deadline < today) {
    return { ...base, sprintsLeft, finishBy, status: "late", slipDays: between(deadline, finishBy ?? today) };
  }
  if (!finishBy) return { ...base, sprintsLeft, finishBy, status: "unknown", slipDays: null };
  if (!deadline) return { ...base, sprintsLeft, finishBy, status: "no_deadline", slipDays: null };
  const slip = between(deadline, finishBy);
  const status: DeadlineStatus = slip > 0 ? "late" : -slip < AT_RISK_DAYS ? "at_risk" : "on_track";
  return { ...base, sprintsLeft, finishBy, status, slipDays: slip };
}

/** Average pace from finished sprints: done points per sprint (oldest first) and their lengths in days. */
export function paceFrom(velocities: number[], sprintLengths: number[]): Pace {
  const last = velocities.slice(-3).filter((v) => v > 0);
  const avg = last.length ? Math.round((last.reduce((s, v) => s + v, 0) / last.length) * 10) / 10 : null;
  const lens = sprintLengths.slice(-3);
  const sprintDays = lens.length ? Math.round(lens.reduce((s, d) => s + d, 0) / lens.length) : 14;
  return { avgVelocity: avg, sprintDays };
}
