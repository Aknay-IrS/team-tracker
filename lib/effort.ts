/**
 * Effort basics shared by server and browser: task types, story points and
 * hour estimates. No database access here.
 */
import type { TaskSize, TaskType } from "./db/schema";

/* ─── Task types ──────────────────────────────────────────────────────────── */

export const TASK_TYPES: { value: TaskType; label: string; plural: string; hint: string }[] = [
  { value: "epic", label: "Epic", plural: "Epics", hint: "A large body of work made of stories" },
  { value: "story", label: "Story", plural: "Stories", hint: "Something a user needs, made of tasks" },
  { value: "task", label: "Task", plural: "Tasks", hint: "A piece of work" },
  { value: "bug", label: "Bug", plural: "Bugs", hint: "Something that's broken" },
  { value: "subtask", label: "Sub-task", plural: "Sub-tasks", hint: "A step of a story or task" },
];
export const TASK_TYPE_LABEL = Object.fromEntries(TASK_TYPES.map((t) => [t.value, t.label])) as Record<TaskType, string>;
export const isTaskType = (v: unknown): v is TaskType => TASK_TYPES.some((t) => t.value === v);

/**
 * Which types may sit directly under a parent of the given type.
 * Epic → story, task, bug · Story / task / bug → sub-task (and task/bug under a story).
 */
export const CHILD_TYPES: Record<TaskType, TaskType[]> = {
  epic: ["story", "task", "bug"],
  story: ["task", "bug", "subtask"],
  task: ["subtask"],
  bug: ["subtask"],
  subtask: [],
};
export const canBeParentOf = (parent: TaskType, child: TaskType) => CHILD_TYPES[parent].includes(child);
/** A sub-task always belongs to a story, task or bug. */
export const SUBTASK_NEEDS_PARENT = "A sub-task needs a parent. Pick the story, task or bug it belongs to.";

/* ─── Story points ────────────────────────────────────────────────────────── */

/** The usual planning-poker scale; any whole number 0–100 is accepted. */
export const POINT_SCALE = [0, 1, 2, 3, 5, 8, 13, 20, 40] as const;
export const MAX_POINTS = 100;
export const SIZE_POINTS: Record<TaskSize, number> = { s: 1, m: 2, l: 3 };

/** A task's points: its own points, else its legacy size (S=1, M=2, L=3), else 0. */
export function pointsOf(t: { points?: number | null; size?: TaskSize | null }): number {
  if (typeof t.points === "number") return t.points;
  return t.size ? SIZE_POINTS[t.size] : 0;
}
export const isEstimatedInPoints = (t: { points?: number | null; size?: TaskSize | null }) =>
  typeof t.points === "number" || !!t.size;

/* ─── Hours ───────────────────────────────────────────────────────────────── */

/** Longest estimate accepted: 1,000 hours. */
export const MAX_ESTIMATE_MINUTES = 1000 * 60;

/** 90 → "1h 30m", 45 → "45m", 120 → "2h", 0 → "0h". */
export function formatMinutes(total: number): string {
  const sign = total < 0 ? "−" : "";
  const abs = Math.abs(Math.round(total));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (!h && !m) return "0h";
  if (!h) return `${sign}${m}m`;
  return `${sign}${m ? `${h}h ${m}m` : `${h}h`}`;
}

/** Hours with at most one decimal, for charts and tables: 90 → 1.5. */
export const toHours = (minutes: number) => Math.round((minutes / 60) * 10) / 10;

/**
 * Parses "6h", "1h 30m", "1.5h", "90m", "1:30", "2d" (a day = 8 hours) or a bare
 * number, which means HOURS here (estimates are usually given in hours).
 * Returns whole minutes, or null if unreadable.
 */
export function parseEstimate(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/,/g, ".").replace(/\s+/g, " ");
  if (!s) return null;
  let m = /^(\d{1,4}):([0-5]\d)$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d+(?:\.\d+)?)$/.exec(s);
  if (m) return Math.round(Number(m[1]) * 60);
  m = /^(?:(\d+(?:\.\d+)?) ?(?:d|day|days))? ?(?:(\d+(?:\.\d+)?) ?(?:h|hr|hrs|hour|hours))? ?(?:(\d+) ?(?:m|min|mins|minute|minutes))?$/.exec(s);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return Math.round(Number(m[1] ?? 0) * 8 * 60 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
}

/**
 * Remaining effort in minutes. Done tasks have none left. Otherwise the value
 * set by hand wins; else estimate minus time logged (never below zero); null
 * when there's no estimate at all.
 */
export function remainingOf(t: { status: string; estimateMinutes: number | null; remainingMinutes: number | null }, loggedMinutes: number): number | null {
  if (t.status === "done") return 0;
  if (typeof t.remainingMinutes === "number") return t.remainingMinutes;
  if (typeof t.estimateMinutes !== "number") return null;
  return Math.max(0, t.estimateMinutes - loggedMinutes);
}

/**
 * How far the time spent is from the estimate: (logged − estimate) / estimate.
 * Positive = took longer than estimated. null without an estimate.
 */
export function variance(estimateMinutes: number | null, loggedMinutes: number): number | null {
  if (!estimateMinutes) return null;
  return (loggedMinutes - estimateMinutes) / estimateMinutes;
}

export const percent = (ratio: number) => `${ratio > 0 ? "+" : ratio < 0 ? "−" : ""}${Math.abs(Math.round(ratio * 100))}%`;
