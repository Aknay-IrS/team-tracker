// Pure date helpers for recurring-task periods. Safe on client and server.

export function isValidTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** "YYYY-MM-DD" for `date` as seen in `timeZone`. */
export function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Parse "YYYY-MM-DD" into a UTC-midnight Date (calendar arithmetic only). */
export const parseDay = (key: string) => new Date(`${key}T00:00:00Z`);
export const formatDay = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(key: string, n: number) {
  const d = parseDay(key);
  d.setUTCDate(d.getUTCDate() + n);
  return formatDay(d);
}

/** ISO-8601 week key "YYYY-Www" for a calendar day key. */
export function weekKeyOfDay(key: string): string {
  const d = parseDay(key);
  const dow = d.getUTCDay() || 7; // Mon=1..Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dow); // Thursday of this week decides the year
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Monday (inclusive) and Sunday (inclusive) day keys of the week containing `key`. */
export function weekBounds(key: string): [string, string] {
  const dow = parseDay(key).getUTCDay() || 7;
  const monday = addDays(key, 1 - dow);
  return [monday, addDays(monday, 6)];
}

export function currentPeriods(timeZone: string, now = new Date()) {
  const today = dayKey(now, timeZone);
  return { today, week: weekKeyOfDay(today), weekRange: weekBounds(today) };
}

export function periodKeyFor(cadence: "daily" | "weekly", timeZone: string, now = new Date()) {
  const { today, week } = currentPeriods(timeZone, now);
  return cadence === "daily" ? today : week;
}

/** The last `n` period keys ending with the current one (oldest first). */
export function recentPeriods(cadence: "daily" | "weekly", timeZone: string, n: number, now = new Date()) {
  const today = dayKey(now, timeZone);
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    keys.push(cadence === "daily" ? addDays(today, -i) : weekKeyOfDay(addDays(today, -7 * i)));
  }
  return keys;
}

/** All period keys between two day keys (inclusive). */
export function periodsBetween(cadence: "daily" | "weekly", from: string, to: string) {
  const keys: string[] = [];
  if (cadence === "daily") {
    for (let k = from; k <= to; k = addDays(k, 1)) keys.push(k);
  } else {
    for (let k = weekBounds(from)[0]; k <= to; k = addDays(k, 7)) keys.push(weekKeyOfDay(k));
  }
  return keys;
}
