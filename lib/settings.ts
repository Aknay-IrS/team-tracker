import "server-only";
import { db, schema } from "./db";

export type SignupMode = "open" | "domain" | "invite";

export type AppSettings = {
  signupMode: SignupMode;
  allowedDomain: string;
  teamName: string;
};

const DEFAULTS: AppSettings = { signupMode: "open", allowedDomain: "", teamName: "" };

export async function getSettings(): Promise<AppSettings> {
  const rows = await db.select().from(schema.appSettings);
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    signupMode: (map.signupMode as SignupMode) ?? DEFAULTS.signupMode,
    allowedDomain: map.allowedDomain ?? DEFAULTS.allowedDomain,
    teamName: map.teamName ?? DEFAULTS.teamName,
  };
}

export async function saveSettings(values: Partial<AppSettings>) {
  for (const [key, value] of Object.entries(values)) {
    await db
      .insert(schema.appSettings)
      .values({ key, value: String(value) })
      .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: String(value), updatedAt: new Date() } });
  }
}
