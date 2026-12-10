"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { hashPassword, passwordProblems, verifyPassword } from "@/lib/password";
import { destroyAllSessions } from "@/lib/session";
import { audit } from "@/lib/audit";
import { isValidTimezone } from "@/lib/periods";
import type { ActionResult } from "./work";

const fail = (error: string): ActionResult => ({ ok: false, error });

export async function updateProfile(input: { name: string; timezone: string }): Promise<ActionResult> {
  const user = await requireUser();
  const p = z
    .object({ name: z.string().trim().min(1, "Enter your name.").max(80), timezone: z.string().refine(isValidTimezone, "Unknown time zone.") })
    .safeParse(input);
  if (!p.success) return fail(p.error.issues[0].message);
  await db.update(schema.users).set(p.data).where(eq(schema.users.id, user.id));
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function changePassword(input: { current: string; next: string; confirm: string }): Promise<ActionResult> {
  const user = await requireUser();
  if (input.next !== input.confirm) return fail("The new passwords don't match.");
  const problem = passwordProblems(input.next);
  if (problem) return fail(problem);
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, user.id));
  if (!(await verifyPassword(row?.hash ?? null, input.current))) return fail("Your current password is incorrect.");
  await db.update(schema.users).set({ passwordHash: await hashPassword(input.next) }).where(eq(schema.users.id, user.id));
  await destroyAllSessions(user.id, user.sessionId);
  await audit(user.id, "account.password_changed", { type: "user", id: user.id });
  return { ok: true };
}

export async function signOutOtherSessions(): Promise<ActionResult> {
  const user = await requireUser();
  await destroyAllSessions(user.id, user.sessionId);
  await audit(user.id, "account.signout_others", { type: "user", id: user.id });
  return { ok: true };
}
