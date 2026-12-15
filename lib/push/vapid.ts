import "server-only";
import { eq } from "drizzle-orm";
import { generateVAPIDKeys } from "web-push";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import { appUrl } from "../env";

/*
 * VAPID keys identify this Team Tracker install to browser push services.
 * They are generated once per install on first use and kept in
 * app_settings.pushVapid (encrypted, context "setting:pushVapid").
 * Nothing to configure: every self-hosted copy gets its own pair.
 */

export const VAPID_KEY = "pushVapid";
const CTX = `setting:${VAPID_KEY}`;
const TTL_MS = 5 * 60_000;

export type Vapid = { publicKey: string; privateKey: string; subject: string };

const g = globalThis as unknown as { __trackerVapid?: { at: number; value: Omit<Vapid, "subject"> } };

/** mailto: from EMAIL_FROM ("Name <a@b.c>" or "a@b.c"), else the app URL (https only). */
export function vapidSubject(): string {
  const from = process.env.EMAIL_FROM ?? "";
  const email = /<([^<>\s]+@[^<>\s]+)>/.exec(from)?.[1] ?? (/^[^\s<>]+@[^\s<>]+$/.test(from.trim()) ? from.trim() : "");
  if (email) return `mailto:${email}`;
  const url = appUrl();
  // Push services require mailto: or https:. Local development has neither.
  return url.startsWith("https://") ? url : "mailto:admin@localhost.invalid";
}

async function read(): Promise<Omit<Vapid, "subject"> | null> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, VAPID_KEY)).limit(1);
  if (!row) return null;
  const parsed = JSON.parse(decrypt(row.value, CTX)) as { publicKey?: unknown; privateKey?: unknown };
  if (typeof parsed.publicKey !== "string" || typeof parsed.privateKey !== "string") throw new Error("Stored VAPID keys are malformed.");
  return { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
}

/** Returns this install's VAPID keys, creating them on first use. Throws if the database is unavailable. */
export async function getVapid(): Promise<Vapid> {
  const c = g.__trackerVapid;
  if (c && Date.now() - c.at < TTL_MS) return { ...c.value, subject: vapidSubject() };
  let value = await read();
  if (!value) {
    const keys = generateVAPIDKeys();
    await db
      .insert(schema.appSettings)
      .values({ key: VAPID_KEY, value: encrypt(JSON.stringify(keys), CTX) })
      .onConflictDoNothing({ target: schema.appSettings.key });
    // Re-read: a concurrent first request may have won the insert.
    value = await read();
    if (!value) throw new Error("Could not store VAPID keys.");
  }
  g.__trackerVapid = { at: Date.now(), value };
  return { ...value, subject: vapidSubject() };
}
