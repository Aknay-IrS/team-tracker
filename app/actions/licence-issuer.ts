"use server";

import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { verifyPassword } from "@/lib/password";
import { licenceSummary, type LicencePayload, type LicenceSummary } from "@/lib/license";
import {
  appendToRegister,
  buildPayload,
  isLicenceIssuer,
  issueToken,
  issuerEnv,
  parseSigningKey,
  type IssueInput,
} from "@/lib/license-issuer";

type Fail = { ok: false; error: string; code?: "password" };
const fail = (error: string, code?: Fail["code"]): Fail => ({ ok: false, error, code });
const MIN = 60_000;

/** Same gate as the page: anyone else gets a 404, so the feature's existence isn't revealed. */
async function requireIssuer(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user || !isLicenceIssuer(user)) notFound();
  return user;
}

const inputSchema = z.object({
  licensee: z.string().max(300),
  plan: z.string().max(40),
  seats: z.number().int().nullable(),
  expiresAt: z.string().max(20).nullable(),
  domains: z.array(z.string().max(300)).max(50),
  notes: z.string().max(1000),
  lifetime: z.boolean().optional(),
});

function build(raw: unknown) {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) return fail("Check the form and try again.");
  return buildPayload(parsed.data as IssueInput);
}

export type IssuePreview = { ok: true; summary: LicenceSummary; notes: string | null };

/** Validates the form and shows exactly what will be signed. Nothing is signed or stored. */
export async function previewIssue(raw: unknown): Promise<IssuePreview | Fail> {
  await requireIssuer();
  const built = build(raw);
  if (!built.ok) return built;
  return { ok: true, summary: licenceSummary(built.payload), notes: built.payload.notes ?? null };
}

export type IssueResult = { ok: true; token: string; summary: LicenceSummary };

/** Signs a licence after the admin re-enters their password; records it in the register and audit log (without the token). */
export async function issueLicence(raw: unknown, password: unknown): Promise<IssueResult | Fail> {
  const admin = await requireIssuer();
  if (typeof password !== "string" || !password || password.length > 256) return fail("Enter your password to confirm.", "password");
  if (!(await hit("licence-issue-password", admin.id, 10, 15 * MIN))) {
    return fail("Too many password attempts. Wait 15 minutes and try again.", "password");
  }
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, admin.id));
  if (!(await verifyPassword(row?.hash ?? null, password))) {
    await audit(admin.id, "admin.licence_issue_password_failed");
    return fail("That password isn't right.", "password");
  }
  const built = build(raw);
  if (!built.ok) return built;
  const key = parseSigningKey(issuerEnv().LICENSE_SIGNING_KEY);
  if (!key) notFound();
  const payload: LicencePayload = built.payload;
  let token: string;
  try {
    token = issueToken(payload, key);
  } catch {
    return fail("The licence couldn't be signed. Check LICENSE_SIGNING_KEY.");
  }
  try {
    await appendToRegister({
      id: payload.id,
      licensee: payload.licensee,
      plan: payload.plan,
      seats: payload.seats,
      domains: payload.domains ?? [],
      notes: payload.notes ?? "",
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
      ...(payload.perpetual ? { perpetual: true } : {}),
      createdAt: new Date().toISOString(),
      issuedBy: admin.id,
      token,
    });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "The licence register couldn't be saved.");
  }
  await audit(
    admin.id,
    "admin.licence_issue",
    { type: "licence", id: payload.id },
    `${payload.licensee.slice(0, 120)}: ${payload.perpetual ? "lifetime " : ""}${payload.plan}, ${payload.seats || "unlimited"} seats, expires ${payload.expiresAt ?? "never"}`,
  );
  return { ok: true, token, summary: licenceSummary(payload) };
}
