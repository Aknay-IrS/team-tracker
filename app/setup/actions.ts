"use server";

import { redirect } from "next/navigation";
import { count, sql } from "drizzle-orm";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";
import { db, schema } from "@/lib/db";
import { hashPassword, passwordProblems } from "@/lib/password";
import { createSession } from "@/lib/session";
import { audit } from "@/lib/audit";
import { isValidTimezone } from "@/lib/periods";
import { clientIp, hit, TOO_MANY } from "@/lib/rate-limit";
import { markSetupDone, needsSetup } from "./state";

export type SetupState = { error?: string; fields?: Record<string, string> } | undefined;

const CLAIM_KEY = "setupClaim";
const ALREADY = "This site is already set up. Sign in instead.";

const str = (fd: FormData, key: string, max = 1000) => String(fd.get(key) ?? "").slice(0, max);

const rowsOf = <T,>(r: unknown): T[] => (Array.isArray(r) ? (r as T[]) : (((r as { rows?: T[] })?.rows ?? []) as T[]));

/** Optional one-time setup code (SETUP_CODE, printed in the server log by the Docker entrypoint). */
function setupCodeOk(given: string): boolean {
  const expected = process.env.SETUP_CODE?.trim();
  if (!expected) return true;
  const a = Buffer.from(given.trim().toUpperCase());
  const b = Buffer.from(expected.toUpperCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Atomically claims the right to create the first admin. Works on every
 * driver (Neon HTTP has no interactive transactions, so this is a single
 * conditional upsert on app_settings rather than a lock): of two concurrent
 * submissions exactly one gets a row back. A claim left behind by a crashed
 * request (never marked done) is taken over after 2 minutes.
 */
async function claimSetup(token: string): Promise<boolean> {
  const value = JSON.stringify({ token, at: new Date().toISOString() });
  const rows = await db.execute<{ key: string }>(sql`
    insert into app_settings (key, value, updated_at) values (${CLAIM_KEY}, ${value}, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()
    where app_settings.updated_at < now() - interval '2 minutes'
      and (app_settings.value::jsonb ->> 'done') is null
    returning key`);
  return rowsOf(rows).length > 0;
}

async function releaseClaim(token: string) {
  await db.execute(sql`delete from app_settings where key = ${CLAIM_KEY} and (value::jsonb ->> 'token') = ${token}`);
}

export async function createFirstAdmin(_: SetupState, fd: FormData): Promise<SetupState> {
  const fields = { name: str(fd, "name", 200), email: str(fd, "email", 320) };
  if (!(await needsSetup())) return { error: ALREADY };

  // 10 attempts per 15 minutes per IP (wrong setup codes included).
  if (!(await hit("setup", await clientIp(), 10, 15 * 60_000))) return { error: TOO_MANY, fields };
  if (!setupCodeOk(str(fd, "setupCode", 64))) {
    return { error: "That setup code is wrong. It's printed in the server log when the app starts.", fields };
  }

  const parsed = z
    .object({
      name: z.string().trim().min(1, "Tell us your name.").max(80),
      email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
    })
    .safeParse(fields);
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields };
  const password = str(fd, "password", 257);
  const problem = passwordProblems(password);
  if (problem) return { error: problem, fields };
  if (password !== str(fd, "confirm", 257)) return { error: "The two passwords don't match.", fields };

  // Hash before claiming, so the claim is held only for a few quick queries.
  const passwordHash = await hashPassword(password);
  const token = crypto.randomUUID();
  if (!(await claimSetup(token))) {
    return { error: "Someone else is finishing setup right now. Wait a moment, then sign in.", fields };
  }

  let userId: string;
  try {
    // Re-check under the claim: a user may have appeared since the first check.
    const [{ n }] = await db.select({ n: count() }).from(schema.users);
    if (n > 0) {
      markSetupDone();
      return { error: ALREADY };
    }
    const tz = str(fd, "timezone", 100);
    const [user] = await db
      .insert(schema.users)
      .values({
        email: parsed.data.email,
        name: parsed.data.name,
        passwordHash,
        role: "admin",
        timezone: isValidTimezone(tz) ? tz : "UTC",
        // Marked verified now, on purpose: on a fresh self-hosted install email
        // is usually not configured yet, so a verification code could not be
        // delivered and the owner would be locked out of their own site. The
        // risk a code guards against (someone claiming another person's
        // address) doesn't apply here: this person controls the server (and,
        // with SETUP_CODE, proved it by reading the server log), and is
        // creating the only account. Everyone after them verifies by email
        // (or is invited) as usual.
        emailVerifiedAt: new Date(),
        lastLoginAt: new Date(),
      })
      .returning({ id: schema.users.id });
    userId = user.id;
    // Keep the claim forever, marked done: setup can never be claimed again.
    await db.execute(sql`update app_settings set value = ${JSON.stringify({ token, done: new Date().toISOString() })}, updated_at = now()
      where key = ${CLAIM_KEY}`);
    markSetupDone();
  } catch (err) {
    await releaseClaim(token).catch(() => {});
    console.error("[setup] creating the first admin failed:", err instanceof Error ? err.message : err);
    return { error: "Couldn't create the account. Check the server log, then try again.", fields };
  }

  await audit(userId, "setup.first_admin", { type: "user", id: userId }, "first-run setup");
  await createSession(userId);
  redirect("/setup/done");
}
