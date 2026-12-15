// Client-safe formatting helpers for licence screens.

/** "2027-12-31" → "31 Dec 2027" (UTC, so a date never shifts by a day). */
export function formatDay(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(d);
}

export const seatsLabel = (seats: number) => (seats === 0 ? "Unlimited" : String(seats));

export const planLabel = (plan: string) => (plan ? plan[0].toUpperCase() + plan.slice(1) : plan);
