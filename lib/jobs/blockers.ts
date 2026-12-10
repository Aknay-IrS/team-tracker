import "server-only";

/** Stub. Blocker radar notifications for project owners (Reports agent). Returns a short summary for the cron log. */
export async function runBlockerRadar(now: Date = new Date()): Promise<string> {
  void now;
  return "stub";
}
