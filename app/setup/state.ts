import "server-only";
import { db, schema } from "@/lib/db";
import { syncDbConfig } from "@/lib/db/external";

/*
 * First-run state. A brand-new install has no users: the first visitor sets
 * the site up at /setup (and /, /login and /signup send them there). Once any
 * user exists, setup is over for good (/setup returns 404).
 */

const g = globalThis as unknown as { __trackerSetupDone?: boolean };

/** True while the install has no users yet. Cached once false (users are never all deleted). */
export async function needsSetup(): Promise<boolean> {
  if (g.__trackerSetupDone) return false;
  await syncDbConfig();
  const [row] = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
  if (row) {
    g.__trackerSetupDone = true;
    return false;
  }
  return true;
}

export function markSetupDone() {
  g.__trackerSetupDone = true;
}

/** Where the encryption key lives, for the "back up your key" step. Never the key itself. */
export function secretsLocation(): { file: string | null } {
  const file = process.env.SECRETS_FILE?.trim();
  return { file: file || null };
}
