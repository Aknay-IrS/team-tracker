import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import type { ReminderSettings } from "./constants";

const KEY = "reminderSettings";
const DEFAULTS: ReminderSettings = { standupPrompt: false };

export async function loadReminderSettings(): Promise<ReminderSettings> {
  try {
    const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY)).limit(1);
    const v = row ? (JSON.parse(row.value) as Partial<ReminderSettings>) : {};
    return { standupPrompt: v.standupPrompt === true };
  } catch {
    return DEFAULTS;
  }
}

export async function saveReminderSettings(v: ReminderSettings) {
  const value = JSON.stringify({ standupPrompt: v.standupPrompt === true });
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
}
