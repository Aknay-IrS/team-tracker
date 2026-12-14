import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import { appUrl } from "../env";
import type { SsoProviderId, SsoProviderView, SsoView, StoredSsoConfig, StoredSsoProvider } from "./types";

/*
 * Single sign-on configuration. Admin settings live encrypted in
 * app_settings.ssoConfig; environment variables are the fallback:
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_ALLOWED_DOMAINS (optional)
 *   MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, MICROSOFT_TENANT_ID,
 *   MICROSOFT_ALLOWED_DOMAINS (required)
 * A provider saved in settings (with a client ID) wins over the environment.
 */

export const SSO_CONFIG_KEY = "ssoConfig";
const CTX = `setting:${SSO_CONFIG_KEY}`;
const TTL_MS = 30_000;

export const isProd = process.env.NODE_ENV === "production";
export const devOverrideAllowed = () => !isProd;

export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMAIN = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** "Acme.com, @foo.org bar.io" → ["acme.com", "foo.org", "bar.io"], or an error. */
export function parseDomains(raw: string): { ok: true; domains: string[] } | { ok: false; error: string } {
  const parts = String(raw ?? "")
    .split(/[\s,;]+/)
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  const domains = [...new Set(parts)];
  if (domains.length > 20) return { ok: false, error: "Enter at most 20 domains." };
  const bad = domains.find((d) => !DOMAIN.test(d));
  if (bad) return { ok: false, error: `“${bad.slice(0, 60)}” isn't a valid domain (use e.g. yourcompany.com).` };
  return { ok: true, domains };
}

type Cache = { at: number; value: StoredSsoConfig; updatedAt: Date | null };
const g = globalThis as unknown as { __trackerSsoConfig?: Cache };

export async function loadSsoConfig(opts?: { fresh?: boolean }): Promise<StoredSsoConfig> {
  const c = g.__trackerSsoConfig;
  if (!opts?.fresh && c && Date.now() - c.at < TTL_MS) return c.value;
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, SSO_CONFIG_KEY)).limit(1);
  let value: StoredSsoConfig = {};
  if (row) {
    try {
      value = JSON.parse(decrypt(row.value, CTX)) as StoredSsoConfig;
    } catch (err) {
      console.error("[sso] stored SSO config could not be decrypted; ignoring it", err instanceof Error ? err.message : err);
    }
  }
  g.__trackerSsoConfig = { at: Date.now(), value, updatedAt: row?.updatedAt ?? null };
  return value;
}

export async function saveSsoConfig(cfg: StoredSsoConfig) {
  const value = encrypt(JSON.stringify(cfg), CTX);
  await db
    .insert(schema.appSettings)
    .values({ key: SSO_CONFIG_KEY, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
  g.__trackerSsoConfig = undefined;
}

function envProvider(id: SsoProviderId): StoredSsoProvider | null {
  const e = process.env;
  const domains = (v: string | undefined) => {
    const p = parseDomains(v ?? "");
    return p.ok ? p.domains : [];
  };
  if (id === "google") {
    if (!e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET) return null;
    return {
      enabled: true,
      clientId: e.GOOGLE_CLIENT_ID.trim(),
      clientSecret: e.GOOGLE_CLIENT_SECRET.trim(),
      allowedDomains: domains(e.GOOGLE_ALLOWED_DOMAINS),
    };
  }
  if (!e.MICROSOFT_CLIENT_ID || !e.MICROSOFT_CLIENT_SECRET || !e.MICROSOFT_TENANT_ID) return null;
  return {
    enabled: true,
    clientId: e.MICROSOFT_CLIENT_ID.trim(),
    clientSecret: e.MICROSOFT_CLIENT_SECRET.trim(),
    tenantId: e.MICROSOFT_TENANT_ID.trim(),
    allowedDomains: domains(e.MICROSOFT_ALLOWED_DOMAINS),
  };
}

/** The effective config for a provider (settings win over env), plus where it came from. */
function effective(cfg: StoredSsoConfig, id: SsoProviderId): { p: StoredSsoProvider | null; source: SsoProviderView["source"] } {
  const stored = cfg[id];
  if (stored?.clientId) return { p: stored, source: "settings" };
  const env = envProvider(id);
  return env ? { p: env, source: "env" } : { p: null, source: "none" };
}

/** Complete enough to offer on the login page? (Shape only; see oidc.ts for the protocol.) */
export function isUsable(id: SsoProviderId, p: StoredSsoProvider | null): p is StoredSsoProvider {
  if (!p || !p.enabled || !p.clientId || !p.clientSecret) return false;
  if (id === "microsoft") return GUID.test(p.tenantId ?? "") && p.allowedDomains.length > 0;
  return true;
}

export type ResolvedProvider = {
  id: SsoProviderId;
  clientId: string;
  clientSecret: string;
  tenantId: string | null;
  allowedDomains: string[];
  /** Expected `iss` of ID tokens and base of the discovery document. */
  issuer: string;
};

export function issuerFor(id: SsoProviderId, p: Pick<StoredSsoProvider, "tenantId" | "devIssuer">): string {
  // The override exists only so the full flow can be tested against a local mock
  // provider. It is never honoured in production, even if a value was stored.
  if (devOverrideAllowed() && p.devIssuer) return p.devIssuer.replace(/\/$/, "");
  return id === "google" ? "https://accounts.google.com" : `https://login.microsoftonline.com/${p.tenantId}/v2.0`;
}

/** Runtime config for a provider that is enabled and complete, else null. */
export async function resolveSsoProvider(id: SsoProviderId): Promise<ResolvedProvider | null> {
  const { p } = effective(await loadSsoConfig(), id);
  if (!isUsable(id, p)) return null;
  return {
    id,
    clientId: p.clientId,
    clientSecret: p.clientSecret,
    tenantId: id === "microsoft" ? (p.tenantId ?? "").toLowerCase() : null,
    allowedDomains: p.allowedDomains,
    issuer: issuerFor(id, p),
  };
}

/** Providers to offer on the login page. Never throws (the login page must always render). */
export async function enabledSsoProviders(): Promise<SsoProviderId[]> {
  try {
    const cfg = await loadSsoConfig();
    return (["google", "microsoft"] as const).filter((id) => isUsable(id, effective(cfg, id).p));
  } catch (err) {
    console.error("[sso] could not load providers", err instanceof Error ? err.message : err);
    return [];
  }
}

export const callbackPath = (id: SsoProviderId) => `/api/auth/sso/${id}/callback`;

/** This app's public origin. Production always uses APP_URL; development may use the request's origin. */
export function appBase(requestOrigin?: string): string {
  return !isProd && !process.env.APP_URL && requestOrigin ? requestOrigin.replace(/\/$/, "") : appUrl();
}

/** The redirect URI registered with the provider. */
export const redirectUri = (id: SsoProviderId, requestOrigin?: string) => appBase(requestOrigin) + callbackPath(id);

export async function ssoView(): Promise<SsoView> {
  const cfg = await loadSsoConfig({ fresh: true });
  const view = (id: SsoProviderId): SsoProviderView => {
    const { p, source } = effective(cfg, id);
    const stored = cfg[id];
    // The form edits the stored settings; env values are shown read-only via `source`.
    const shown = stored ?? (source === "env" ? p : null);
    return {
      id,
      enabled: shown?.enabled ?? false,
      clientId: shown?.clientId ?? "",
      hasSecret: !!shown?.clientSecret,
      tenantId: shown?.tenantId ?? "",
      allowedDomains: (shown?.allowedDomains ?? []).join(", "),
      devIssuer: devOverrideAllowed() ? (stored?.devIssuer ?? "") : "",
      source,
      active: isUsable(id, p),
      redirectUri: redirectUri(id),
    };
  };
  return {
    providers: { google: view("google"), microsoft: view("microsoft") },
    devOverrideAllowed: devOverrideAllowed(),
    updatedAt: g.__trackerSsoConfig?.updatedAt?.toISOString() ?? null,
  };
}
