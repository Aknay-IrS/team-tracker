"use server";

import { revalidatePath } from "next/cache";
import { and, count, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { issueCode } from "@/lib/codes";
import { destroyAllSessions } from "@/lib/session";
import { audit } from "@/lib/audit";
import { saveSettings } from "@/lib/settings";
import { canAddUser } from "@/lib/license";
import type { ActionResult } from "./work";

const changed = () => revalidatePath("/", "layout");
const fail = (error: string): ActionResult => ({ ok: false, error });
const uuid = z.string().uuid();

async function otherActiveAdmins(excludeId: string) {
  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.users)
    .where(and(eq(schema.users.role, "admin"), eq(schema.users.status, "active"), ne(schema.users.id, excludeId)));
  return n;
}

export async function inviteUser(input: { name: string; email: string; role: "admin" | "member" }): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = z
    .object({
      name: z.string().trim().min(1, "Enter a name.").max(80),
      email: z.string().trim().toLowerCase().email("Enter a valid email."),
      role: z.enum(["admin", "member"]),
    })
    .safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);

  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, parsed.data.email));
  if (exists) return fail("Someone with that email already has an account.");
  const seat = await canAddUser();
  if (!seat.ok) return fail(seat.error);

  const [user] = await db.insert(schema.users).values({ ...parsed.data, timezone: admin.timezone }).returning();
  const sent = await issueCode(user, "reset_password", { invite: true });
  await audit(admin.id, "admin.invite", { type: "user", id: user.id }, `${parsed.data.email} as ${parsed.data.role}`);
  changed();
  return sent.ok ? { ok: true, id: user.id } : fail(`Account created, but the email failed: ${sent.error}`);
}

export async function resendInvite(id: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!uuid.safeParse(id).success) return fail("Invalid user.");
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, id));
  if (!user) return fail("User not found.");
  const sent = user.passwordHash
    ? await issueCode(user, user.emailVerifiedAt ? "reset_password" : "verify_email")
    : await issueCode(user, "reset_password", { invite: true });
  await audit(admin.id, "admin.resend_code", { type: "user", id });
  return sent.ok ? { ok: true } : fail(sent.error);
}

export async function updateUser(
  id: string,
  patch: { role?: "admin" | "member"; status?: "active" | "disabled"; name?: string },
): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!uuid.safeParse(id).success) return fail("Invalid user.");
  const p = z
    .object({
      role: z.enum(["admin", "member"]).optional(),
      status: z.enum(["active", "disabled"]).optional(),
      name: z.string().trim().min(1).max(80).optional(),
    })
    .safeParse(patch);
  if (!p.success) return fail("Invalid change.");

  if (id === admin.id && (p.data.role === "member" || p.data.status === "disabled")) {
    return fail("You can't demote or disable your own account.");
  }
  if ((p.data.role === "member" || p.data.status === "disabled") && (await otherActiveAdmins(id)) === 0) {
    const [target] = await db.select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, id));
    if (target?.role === "admin") return fail("There must always be at least one active admin.");
  }

  if (p.data.status === "active") {
    // Re-enabling a disabled account takes a licence seat again.
    const [target] = await db.select({ status: schema.users.status }).from(schema.users).where(eq(schema.users.id, id));
    if (target?.status === "disabled") {
      const seat = await canAddUser();
      if (!seat.ok) return fail(seat.error);
    }
  }

  await db.update(schema.users).set(p.data).where(eq(schema.users.id, id));
  if (p.data.status === "disabled") await destroyAllSessions(id);
  await audit(admin.id, "admin.update_user", { type: "user", id }, JSON.stringify(p.data));
  changed();
  return { ok: true };
}

export async function adminUserAction(
  id: string,
  action: "verify" | "unlock" | "logout" | "delete",
): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!uuid.safeParse(id).success) return fail("Invalid user.");
  if (id === admin.id && (action === "delete" || action === "logout")) {
    return fail(action === "delete" ? "You can't delete your own account." : "Use Settings to sign out your own sessions.");
  }
  switch (action) {
    case "verify":
      await db.update(schema.users).set({ emailVerifiedAt: new Date(), pendingNonceHash: null }).where(eq(schema.users.id, id));
      break;
    case "unlock":
      await db.update(schema.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, id));
      break;
    case "logout":
      await destroyAllSessions(id);
      break;
    case "delete": {
      const [target] = await db.select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, id));
      if (target?.role === "admin" && (await otherActiveAdmins(id)) === 0) return fail("You can't delete the last admin.");
      await db.delete(schema.users).where(eq(schema.users.id, id));
      break;
    }
  }
  await audit(admin.id, `admin.${action}_user`, { type: "user", id });
  changed();
  return { ok: true };
}

export async function updateAppSettings(input: {
  signupMode: "open" | "domain" | "invite";
  allowedDomain: string;
  teamName: string;
}): Promise<ActionResult> {
  const admin = await requireAdmin();
  const p = z
    .object({
      signupMode: z.enum(["open", "domain", "invite"]),
      allowedDomain: z
        .string()
        .trim()
        .toLowerCase()
        .transform((d) => d.replace(/^@/, ""))
        .refine((d) => d === "" || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d), "Enter a domain like example.com."),
      teamName: z.string().trim().max(60),
    })
    .safeParse(input);
  if (!p.success) return fail(p.error.issues[0].message);
  if (p.data.signupMode === "domain" && !p.data.allowedDomain) return fail("Enter the domain to allow.");
  await saveSettings(p.data);
  await audit(admin.id, "admin.settings", undefined, JSON.stringify(p.data));
  changed();
  return { ok: true };
}
