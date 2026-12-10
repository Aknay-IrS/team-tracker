import "server-only";

/** Stub. Emails Friday project reports to owners; acts only on Fridays (Reports agent). Returns a short summary for the cron log. */
export async function runFridayReports(now: Date = new Date()): Promise<string> {
  // The cron runs at 03:00 UTC (08:30 IST), so the UTC weekday is the IST weekday.
  if (now.getUTCDay() !== 5) return "skipped (not Friday)";
  return "stub";
}
