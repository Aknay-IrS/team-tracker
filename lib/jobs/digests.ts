import "server-only";

/** Stub. Daily digest emails of unread notifications (Notifications agent). Returns a short summary for the cron log. */
export async function runDigests(now: Date = new Date()): Promise<string> {
  void now;
  return "stub";
}
