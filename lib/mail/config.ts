import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import type { MailConfigInput, MailConfigView, StoredMailConfig } from "./types";

export const MAIL_CONFIG_KEY = "mailConfig";
const CTX = `setting:${MAIL_CONFIG_KEY}`;
const TTL_MS = 30_000;

type Cache = { at: number; value: StoredMailConfig | null; updatedAt: Date | null };
const g = globalThis as unknown as { __trackerMailConfig?: Cache };

/** Reads the stored mail provider config (decrypted), cached for 30 s per instance. */
export async function loadMailConfig(opts?: { fresh?: boolean }): Promise<StoredMailConfig | null> {
  const c = g.__trackerMailConfig;
  if (!opts?.fresh && c && Date.now() - c.at < TTL_MS) return c.value;
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, MAIL_CONFIG_KEY)).limit(1);
  let value: StoredMailConfig | null = null;
  if (row) {
    try {
      value = JSON.parse(decrypt(row.value, CTX)) as StoredMailConfig;
    } catch (err) {
      console.error("[mail] stored mail config could not be decrypted; using the default provider", err);
    }
  }
  g.__trackerMailConfig = { at: Date.now(), value, updatedAt: row?.updatedAt ?? null };
  return value;
}

export function invalidateMailConfig() {
  g.__trackerMailConfig = undefined;
}

export async function saveMailConfig(cfg: StoredMailConfig) {
  const value = encrypt(JSON.stringify(cfg), CTX);
  await db
    .insert(schema.appSettings)
    .values({ key: MAIL_CONFIG_KEY, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
  invalidateMailConfig();
}

export const envFallback = (): "resend" | "console" => (process.env.RESEND_API_KEY ? "resend" : "console");

export async function mailConfigView(): Promise<MailConfigView> {
  const cfg = await loadMailConfig({ fresh: true });
  return {
    provider: cfg?.provider ?? "default",
    graph: {
      tenantId: cfg?.graph?.tenantId ?? "",
      clientId: cfg?.graph?.clientId ?? "",
      sender: cfg?.graph?.sender ?? "",
      hasSecret: !!cfg?.graph?.clientSecret,
    },
    smtp: {
      host: cfg?.smtp?.host ?? "",
      port: cfg?.smtp?.port ?? 587,
      security: cfg?.smtp?.security ?? "starttls",
      username: cfg?.smtp?.username ?? "",
      from: cfg?.smtp?.from ?? "",
      hasPassword: !!cfg?.smtp?.password,
    },
    envFallback: envFallback(),
    updatedAt: g.__trackerMailConfig?.updatedAt?.toISOString() ?? null,
  };
}

// ── Validation ────────────────────────────────────────────────────────────────

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT_DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const email = z.string().trim().toLowerCase().max(254).email("Enter a valid email address.");

const graphSchema = z.object({
  tenantId: z
    .string()
    .trim()
    .max(120)
    .refine((v) => GUID.test(v) || TENANT_DOMAIN.test(v), "Tenant ID must be a GUID or a domain like contoso.onmicrosoft.com."),
  clientId: z.string().trim().refine((v) => GUID.test(v), "Client (application) ID must be a GUID."),
  clientSecret: z.string().max(500),
  sender: email,
});

const smtpSchema = z.object({
  host: z.string().trim().toLowerCase().min(1, "Enter the SMTP host.").max(253),
  port: z.coerce.number().int().min(1, "Port must be 1–65535.").max(65535, "Port must be 1–65535."),
  security: z.enum(["starttls", "tls"]),
  username: z.string().trim().max(254),
  password: z.string().max(500),
  from: email,
});

/**
 * Validates form input and merges it with the stored config (blank secrets keep
 * the stored value). Returns a full config or a user-safe error.
 */
export async function resolveMailInput(
  input: MailConfigInput,
): Promise<{ ok: true; config: StoredMailConfig } | { ok: false; error: string }> {
  const provider = z.enum(["default", "graph", "smtp"]).safeParse(input?.provider);
  if (!provider.success) return { ok: false, error: "Choose a provider." };
  const stored = await loadMailConfig({ fresh: true });
  const out: StoredMailConfig = { provider: provider.data, graph: stored?.graph, smtp: stored?.smtp };

  if (provider.data === "graph") {
    const p = graphSchema.safeParse(input.graph);
    if (!p.success) return { ok: false, error: p.error.issues[0].message };
    const sameApp = stored?.graph?.tenantId === p.data.tenantId && stored?.graph?.clientId === p.data.clientId;
    const secret = p.data.clientSecret || (sameApp ? stored?.graph?.clientSecret : "") || "";
    if (!secret) return { ok: false, error: "Enter the client secret." };
    out.graph = { ...p.data, clientSecret: secret };
  }
  if (provider.data === "smtp") {
    const p = smtpSchema.safeParse(input.smtp);
    if (!p.success) return { ok: false, error: p.error.issues[0].message };
    const sameAccount = stored?.smtp?.host === p.data.host && stored?.smtp?.username === p.data.username;
    const password = p.data.password || (sameAccount ? stored?.smtp?.password : "") || "";
    if (p.data.username && !password) return { ok: false, error: "Enter the SMTP password." };
    out.smtp = { ...p.data, password };
  }
  return { ok: true, config: out };
}
