import "server-only";
import { and, count, desc, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { hmac, numericCode, safeEqualHex } from "./crypto";
import { sendCodeEmail } from "./email";

type Purpose = "verify_email" | "reset_password";

const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_PER_HOUR = 5;
const MAX_PER_DAY = 15;

const codeHash = (userId: string, purpose: Purpose, code: string) => hmac(`${purpose}:${userId}:${code}`);

export type IssueResult = { ok: true } | { ok: false; error: string };

/** Creates a fresh code (invalidating older ones) and emails it. Rate-limited per user. */
export async function issueCode(
  user: { id: string; email: string; name: string },
  purpose: Purpose,
  opts: { invite?: boolean } = {},
): Promise<IssueResult> {
  const recent = await db
    .select({ createdAt: schema.verificationCodes.createdAt })
    .from(schema.verificationCodes)
    .where(
      and(
        eq(schema.verificationCodes.userId, user.id),
        eq(schema.verificationCodes.purpose, purpose),
        gt(schema.verificationCodes.createdAt, new Date(Date.now() - 60 * 60_000)),
      ),
    )
    .orderBy(desc(schema.verificationCodes.createdAt));

  if (recent[0] && Date.now() - recent[0].createdAt.getTime() < RESEND_COOLDOWN_MS) {
    return { ok: false, error: "A code was just sent. Wait a minute before asking for another." };
  }
  if (recent.length >= MAX_PER_HOUR) {
    return { ok: false, error: "Too many codes requested. Try again in an hour." };
  }
  const [{ today }] = await db
    .select({ today: count() })
    .from(schema.verificationCodes)
    .where(
      and(
        eq(schema.verificationCodes.userId, user.id),
        gt(schema.verificationCodes.createdAt, new Date(Date.now() - 24 * 60 * 60_000)),
      ),
    );
  // 15 codes × 5 attempts = at most 75 guesses/day against a 1,000,000 space.
  if (today >= MAX_PER_DAY) {
    return { ok: false, error: "Too many codes requested today. Try again tomorrow or contact an administrator." };
  }

  // Only the newest code is valid.
  await db
    .update(schema.verificationCodes)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(schema.verificationCodes.userId, user.id),
        eq(schema.verificationCodes.purpose, purpose),
        isNull(schema.verificationCodes.consumedAt),
      ),
    );

  const code = numericCode();
  const ttl = opts.invite ? 24 * 60 * 60_000 : 10 * 60_000;
  await db.insert(schema.verificationCodes).values({
    userId: user.id,
    purpose,
    codeHash: codeHash(user.id, purpose, code),
    expiresAt: new Date(Date.now() + ttl),
  });

  const kind = opts.invite ? "invite" : purpose === "verify_email" ? "verify" : "reset";
  try {
    await sendCodeEmail(user.email, user.name, kind, code);
  } catch (err) {
    console.error("[codes] could not send the code email:", err);
    return { ok: false, error: "We couldn't send the email. Try again in a moment." };
  }
  return { ok: true };
}

/** Checks a code. Each code allows MAX_ATTEMPTS guesses and is single-use. */
export async function consumeCode(userId: string, purpose: Purpose, code: string): Promise<boolean> {
  const [row] = await db
    .select()
    .from(schema.verificationCodes)
    .where(
      and(
        eq(schema.verificationCodes.userId, userId),
        eq(schema.verificationCodes.purpose, purpose),
        isNull(schema.verificationCodes.consumedAt),
        gt(schema.verificationCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(schema.verificationCodes.createdAt))
    .limit(1);
  if (!row) return false;

  const attempts = row.attempts + 1;
  const match = /^\d{6}$/.test(code) && safeEqualHex(row.codeHash, codeHash(userId, purpose, code));
  await db
    .update(schema.verificationCodes)
    .set({
      attempts,
      consumedAt: match || attempts >= MAX_ATTEMPTS ? new Date() : null,
    })
    .where(eq(schema.verificationCodes.id, row.id));
  return match;
}
