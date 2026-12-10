"use server";

import { redirect } from "next/navigation";
import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { hashPassword, passwordProblems, verifyPassword } from "@/lib/password";
import { createSession, destroyAllSessions, destroySession } from "@/lib/session";
import { consumeCode, issueCode } from "@/lib/codes";
import { audit } from "@/lib/audit";
import { adminEmails } from "@/lib/env";
import { getSettings } from "@/lib/settings";
import { isValidTimezone } from "@/lib/periods";

export type FormState =
  | {
      error?: string;
      message?: string;
      fields?: Record<string, string>;
    }
  | undefined;

const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);

const str = (fd: FormData, key: string) => String(fd.get(key) ?? "");

async function findUserByEmail(address: string) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, address)).limit(1);
  return user;
}

function safeNext(next: string) {
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/dashboard";
}

/* ─── Sign up ─────────────────────────────────────────────────────────────── */

export async function signup(_: FormState, fd: FormData): Promise<FormState> {
  const fields = { name: str(fd, "name"), email: str(fd, "email") };
  const parsed = z
    .object({ name: z.string().trim().min(1, "Tell us your name.").max(80), email })
    .safeParse(fields);
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields };

  const password = str(fd, "password");
  const problem = passwordProblems(password);
  if (problem) return { error: problem, fields };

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
      await issueCode(existing, "verify_email");
      redirect(`/verify?email=${encodeURIComponent(existing.email)}`);
    }
    return { error: "An account with this email already exists. Sign in or reset your password.", fields };
  }

  const tz = str(fd, "timezone");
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
  const sent = await issueCode(user, "verify_email");
  if (!sent.ok) return { error: sent.error, fields };
  redirect(`/verify?email=${encodeURIComponent(user.email)}`);
}

/* ─── Email verification ──────────────────────────────────────────────────── */

export async function verifyEmail(_: FormState, fd: FormData): Promise<FormState> {
  const address = email.safeParse(str(fd, "email"));
  const code = str(fd, "code").replace(/\D/g, "");
  if (!address.success) return { error: "Missing email address." };
  const user = await findUserByEmail(address.data);
  if (!user || !(await consumeCode(user.id, "verify_email", code))) {
    return { error: "That code is invalid or has expired." };
  }
  await db
    .update(schema.users)
    .set({ emailVerifiedAt: new Date(), lastLoginAt: new Date() })
    .where(eq(schema.users.id, user.id));
  await audit(user.id, "user.verified", { type: "user", id: user.id });
  if (user.status !== "active") return { error: "This account has been disabled." };
  await createSession(user.id);
  redirect("/dashboard");
}

export async function resendCode(_: FormState, fd: FormData): Promise<FormState> {
  const address = email.safeParse(str(fd, "email"));
  const purpose = str(fd, "purpose") === "reset_password" ? "reset_password" : "verify_email";
  const generic = { message: "If that account exists, a new code is on its way." };
  if (!address.success) return generic;
  const user = await findUserByEmail(address.data);
  if (!user || user.status !== "active") return generic;
  if (purpose === "verify_email" && user.emailVerifiedAt) return generic;
  const res = await issueCode(user, purpose);
  return res.ok ? generic : { error: res.error };
}

/* ─── Login / logout ──────────────────────────────────────────────────────── */

export async function login(_: FormState, fd: FormData): Promise<FormState> {
  const fields = { email: str(fd, "email") };
  const address = email.safeParse(fields.email);
  if (!address.success) return { error: address.error.issues[0].message, fields };
  const password = str(fd, "password");
  const invalid = { error: "Email or password is incorrect.", fields };

  const user = await findUserByEmail(address.data);
  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
    return { error: `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`, fields };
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

  if (user.status !== "active") {
    return { error: "This account has been disabled. Contact your administrator.", fields };
  }
  if (!user.emailVerifiedAt) {
    await issueCode(user, "verify_email");
    redirect(`/verify?email=${encodeURIComponent(user.email)}`);
  }

  await db
    .update(schema.users)
    .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(schema.users.id, user.id));
  await createSession(user.id);
  await audit(user.id, "auth.login", { type: "user", id: user.id });
  redirect(safeNext(str(fd, "next")));
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

/* ─── Password reset ──────────────────────────────────────────────────────── */

export async function forgotPassword(_: FormState, fd: FormData): Promise<FormState> {
  const address = email.safeParse(str(fd, "email"));
  if (!address.success) return { error: address.error.issues[0].message, fields: { email: str(fd, "email") } };
  const user = await findUserByEmail(address.data);
  if (user && user.status === "active") {
    const res = await issueCode(user, "reset_password");
    if (!res.ok) return { error: res.error, fields: { email: address.data } };
  }
  // Same outcome whether or not the account exists.
  redirect(`/reset-password?email=${encodeURIComponent(address.data)}`);
}

export async function resetPassword(_: FormState, fd: FormData): Promise<FormState> {
  const fields = { email: str(fd, "email") };
  const address = email.safeParse(fields.email);
  if (!address.success) return { error: address.error.issues[0].message, fields };
  const password = str(fd, "password");
  if (password !== str(fd, "confirm")) return { error: "The two passwords don't match.", fields };
  const problem = passwordProblems(password);
  if (problem) return { error: problem, fields };

  const user = await findUserByEmail(address.data);
  const code = str(fd, "code").replace(/\D/g, "");
  if (!user || !(await consumeCode(user.id, "reset_password", code))) {
    return { error: "That code is invalid or has expired.", fields };
  }
  if (user.status !== "active") return { error: "This account has been disabled.", fields };

  await db
    .update(schema.users)
    .set({
      passwordHash: await hashPassword(password),
      emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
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
