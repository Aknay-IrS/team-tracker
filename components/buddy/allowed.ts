import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/** Workspace switch (Admin → Workspace): may people turn on the desk buddy? Stored in app_settings; default allowed. */
export const BUDDY_ALLOWED_KEY = "buddyAllowed";

export async function getBuddyAllowed(): Promise<boolean> {
  try {
    const [row] = await db
      .select({ value: schema.appSettings.value })
      .from(schema.appSettings)
      .where(eq(schema.appSettings.key, BUDDY_ALLOWED_KEY))
      .limit(1);
    return row?.value !== "false";
  } catch {
    // A purely decorative feature never takes a page down; if the setting can't be read, keep it hidden.
    return false;
  }
}

export async function saveBuddyAllowed(allowed: boolean) {
  const value = String(allowed);
  await db
    .insert(schema.appSettings)
    .values({ key: BUDDY_ALLOWED_KEY, value })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { value, updatedAt: new Date() },
    });
}
