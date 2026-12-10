/*
 * Plain date helpers (no "use client"), so server components can call them.
 * Day keys are "YYYY-MM-DD" strings in the user's zone.
 */

/** "YYYY-MM-DD" <-> local Date, without timezone drift. */
export const toDayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const fromDayKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const prettyDay = (k: string) =>
  fromDayKey(k).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Compact, locale-independent label ("Dec 12", or "Dec 12, 2027" outside `today`'s year). Safe to render on server and client. */
export function shortDay(k: string, today?: string) {
  const [y, m, d] = k.split("-").map(Number);
  const label = `${MONTHS[m - 1] ?? "?"} ${d}`;
  return today && today.slice(0, 4) === String(y) ? label : `${label}, ${y}`;
}
