"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { hashPassword, passwordProblems, verifyPassword } from "@/lib/password";
import { createSession, destroyAllSessions, destroySession } from "@/lib/session";
import { consumeCode, issueCode } from "@/lib/codes";
import { sendAccountExistsEmail } from "@/lib/email";
import { audit } from "@/lib/audit";
import { adminEmails } from "@/lib/env";
import { getSettings } from "@/lib/settings";
import { isValidTimezone } from "@/lib/periods";
import { randomToken, sha256, safeEqualHex } from "@/lib/crypto";
import { ipAllowed, TOO_MANY } from "@/lib/rate-limit";
import { canAddUser } from "@/lib/license";

export type FormState =
  | {
      error?: string;
      message?: string;
      fields?: Record<string, string>;
    }
  | undefined;

const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const MAX_PASSWORD = 256;
const isProd = process.env.NODE_ENV === "production";
const PENDING_COOKIE = isProd ? "__Host-tt_pending" : "tt_pending";

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);

const str = (fd: FormData, key: string, max = 1000) => String(fd.get(key) ?? "").slice(0, max);

async function findUserByEmail(address: string) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, address)).limit(1);
  return user;
}

function safeNext(next: string) {
  // Only same-origin absolute paths; reject protocol-relative and backslash tricks.
  return /^\/(?![\/\\])[^\s]*$/.test(next) ? next : "/dashboard";
}

/** Binds an unverified account's password to this browser (see users.pendingNonceHash). */
async function bindPendingBrowser(userId: string) {
  const nonce = randomToken();
  await db.update(schema.users).set({ pendingNonceHash: sha256(nonce) }).where(eq(schema.users.id, userId));
  (await cookies()).set(PENDING_COOKIE, nonce, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60,
  });
}

const verifyUrl = (address: string) => `/verify?email=${encodeURIComponent(address)}`;

/* ─── Sign up ─────────────────────────────────────────────────────────────── */

export async function signup(_: FormState, fd: FormData): Promise<FormState> {
  const fields = { name: str(fd, "name", 200), email: str(fd, "email", 320) };
  const parsed = z
    .object({ name: z.string().trim().min(1, "Tell us your name.").max(80), email })
    .safeParse(fields);
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields };

  const password = str(fd, "password", MAX_PASSWORD + 1);
  const problem = passwordProblems(password);
  if (problem) return { error: problem, fields };

  if (!(await ipAllowed("signup"))) return { error: TOO_MANY, fields };

  const settings = await getSettings();
  const domain = parsed.data.email.split("@")[1];
  const [{ users: userCount }] = await db.select({ users: count() }).from(schema.users);
  const isFirstUser = userCount === 0;

  if (!isFirstUser) {
    if (settings.signupMode === "invite") {
      return { error: "Sign-up is invite-only. Ask an administrator to add you.", fields };
    }
    if (settings.signupMode === "domain" && settings.allowedDomain && domain !== settings.allowedDomain) {
      return { error: `Only @${settings.allowedDomain} addresses can sign up.`, fields };
    }
  }

  const existing = await findUserByEmail(parsed.data.email);
  if (existing) {
    if (!existing.emailVerifiedAt && existing.passwordHash) {
      // Unverified self-signup: the newest sign-up wins, bound to this browser.
      // Only whoever can read the inbox *and* holds this browser's cookie can verify.
      await db
        .update(schema.users)
        .set({ name: parsed.data.name, passwordHash: await hashPassword(password) })
        .where(eq(schema.users.id, existing.id));
      await bindPendingBrowser(existing.id);
      await issueCode(existing, "verify_email");
    } else if (existing.status === "active") {
      // Verified or invited account: tell the owner by email, reveal nothing here.
      try {
        await sendAccountExistsEmail(existing.email, existing.name);
      } catch {}
    }
    redirect(verifyUrl(parsed.data.email));
  }

  if (!isFirstUser) {
    const seat = await canAddUser();
    if (!seat.ok) return { error: "This workspace has reached its licence limit. Ask an administrator to free up a seat.", fields };
  }

  const tz = str(fd, "timezone", 100);
  const role = isFirstUser || adminEmails().includes(parsed.data.email) ? "admin" : "member";
  const [user] = await db
    .insert(schema.users)
    .values({
      email: parsed.data.email,
      name: parsed.data.name,
      passwordHash: await hashPassword(password),
      role,
      timezone: isValidTimezone(tz) ? tz : "UTC",
    })
    .returning();

  await audit(user.id, "user.signup", { type: "user", id: user.id }, role === "admin" ? "as admin" : undefined);
  await bindPendingBrowser(user.id);
  const sent = await issueCode(user, "verify_email");
  if (!sent.ok) return { error: sent.error, fields };
  redirect(verifyUrl(user.email));
}

/* ─── Email verification ──────────────────────────────────────────────────── */

export async function verifyEmail(_: FormState, fd: FormData): Promise<FormState> {
  const invalid = { error: "That code is invalid or has expired." };
  const address = email.safeParse(str(fd, "email", 320));
  const code = str(fd, "code", 20).replace(/\D/g, "");
  if (!address.success) return { error: "Missing email address." };
  if (!(await ipAllowed("code"))) return { error: TOO_MANY };

  const user = await findUserByEmail(address.data);
  if (!user || user.emailVerifiedAt || !user.pendingNonceHash) return invalid;

  // Must be the same browser that set the password (pre-account-takeover defence).
  const jar = await cookies();
  const nonce = jar.get(PENDING_COOKIE)?.value;
  if (!nonce || !safeEqualHex(sha256(nonce), user.pendingNonceHash)) {
    return { error: "Please finish verification in the browser you signed up with, or sign in again to get a new code." };
  }
  if (!(await consumeCode(user.id, "verify_email", code))) return invalid;

  await db
    .update(schema.users)
    .set({ emailVerifiedAt: new Date(), lastLoginAt: new Date(), pendingNonceHash: null })
    .where(eq(schema.users.id, user.id));
  jar.delete(PENDING_COOKIE);
  await audit(user.id, "user.verified", { type: "user", id: user.id });
  if (user.status !== "active") return { error: "This account has been disabled." };
  await createSession(user.id);
  redirect("/dashboard");
}

export async function resendCode(_: FormState, fd: FormData): Promise<FormState> {
  const address = email.safeParse(str(fd, "email", 320));
  const purpose = str(fd, "purpose") === "reset_password" ? "reset_password" : "verify_email";
  const generic = { message: "If that account needs a code, a new one is on its way." };
  if (!address.success) return generic;
  if (!(await ipAllowed("email"))) return { error: TOO_MANY };
  const user = await findUserByEmail(address.data);
  if (!user || user.status !== "active") return generic;
  if (purpose === "verify_email" && (user.emailVerifiedAt || !user.pendingNonceHash)) return generic;
  await issueCode(user, purpose); // errors are not surfaced: they'd reveal the account exists
  return generic;
}

/* ─── Login / logout ──────────────────────────────────────────────────────── */

export async function login(_: FormState, fd: FormData): Promise<FormState> {
  const fields = { email: str(fd, "email", 320) };
  // One message for unknown email, wrong password and locked account (no enumeration).
  const invalid = {
    error: "Email or password is incorrect. After 5 failed attempts, sign-in pauses for 15 minutes.",
    fields,
  };
  const address = email.safeParse(fields.email);
  if (!address.success) return { error: address.error.issues[0].message, fields };
  const password = String(fd.get("password") ?? "");
  if (!password || password.length > MAX_PASSWORD) return invalid;
  if (!(await ipAllowed("login"))) return { error: TOO_MANY, fields };

  const user = await findUserByEmail(address.data);
  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    await verifyPassword(null, password); // equalise timing
    return invalid;
  }

  const ok = await verifyPassword(user?.passwordHash ?? null, password);
  if (!user || !ok) {
    if (user) {
      const failed = user.failedLogins + 1;
      const lock = failed >= LOCK_AFTER;
      await db
        .update(schema.users)
        .set({
          failedLogins: lock ? 0 : failed,
          lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        })
        .where(eq(schema.users.id, user.id));
      await audit(user.id, lock ? "auth.locked" : "auth.failed", { type: "user", id: user.id });
    }
    return invalid;
  }

  // Password is correct from here on, so account-specific messages are safe.
  if (user.status !== "active") {
    return { error: "This account has been disabled. Contact your administrator.", fields };
  }
  if (!user.emailVerifiedAt) {
    await bindPendingBrowser(user.id);
    await issueCode(user, "verify_email");
    redirect(verifyUrl(user.email));
  }

  await db
    .update(schema.users)
    .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(schema.users.id, user.id));
  await createSession(user.id);
  await audit(user.id, "auth.login", { type: "user", id: user.id });
  redirect(safeNext(str(fd, "next", 2000)));
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

/* ─── Password reset ──────────────────────────────────────────────────────── */

export async function forgotPassword(_: FormState, fd: FormData): Promise<FormState> {
  const address = email.safeParse(str(fd, "email", 320));
  if (!address.success) return { error: address.error.issues[0].message, fields: { email: str(fd, "email", 320) } };
  if (!(await ipAllowed("email"))) return { error: TOO_MANY, fields: { email: address.data } };
  const user = await findUserByEmail(address.data);
  if (user && user.status === "active") {
    await issueCode(user, "reset_password"); // outcome deliberately not surfaced
  }
  // Same outcome whether or not the account exists.
  redirect(`/reset-password?email=${encodeURIComponent(address.data)}`);
}

export async function resetPassword(_: FormState, fd: FormData): Promise<FormState> {
  const fields = { email: str(fd, "email", 320) };
  const address = email.safeParse(fields.email);
  if (!address.success) return { error: address.error.issues[0].message, fields };
  const password = str(fd, "password", MAX_PASSWORD + 1);
  if (password !== str(fd, "confirm", MAX_PASSWORD + 1)) return { error: "The two passwords don't match.", fields };
  const problem = passwordProblems(password);
  if (problem) return { error: problem, fields };
  if (!(await ipAllowed("code"))) return { error: TOO_MANY, fields };

  const user = await findUserByEmail(address.data);
  const code = str(fd, "code", 20).replace(/\D/g, "");
  if (!user || user.status !== "active" || !(await consumeCode(user.id, "reset_password", code))) {
    return { error: "That code is invalid or has expired.", fields };
  }

  await db
    .update(schema.users)
    .set({
      passwordHash: await hashPassword(password),
      // Receiving the code proves control of the inbox.
      emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
      pendingNonceHash: null,
      failedLogins: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
    })
    .where(eq(schema.users.id, user.id));
  await destroyAllSessions(user.id);
  await createSession(user.id);
  await audit(user.id, "auth.password_reset", { type: "user", id: user.id });
  redirect("/dashboard");
}
