"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin, type CurrentUser } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { devOverrideAllowed, GUID, issuerFor, loadSsoConfig, parseDomains, saveSsoConfig, ssoView } from "@/lib/sso/config";
import { checkDiscovery } from "@/lib/sso/oidc";
import { isSsoProvider, ssoLabel, type SsoProviderId, type SsoProviderInput, type SsoView, type StoredSsoProvider } from "@/lib/sso/types";

type Fail = { ok: false; error: string };
type Result<T extends object = object> = ({ ok: true } & T) | Fail;
const fail = (error: string): Fail => ({ ok: false, error });
const MIN = 60_000;

/**
 * Admin + re-entered password, same rules as the Integrations page's
 * confirmAdmin (and the same per-admin attempt counter).
 */
async function confirmAdmin(password: unknown): Promise<{ admin: CurrentUser } | Fail> {
  const admin = await requireAdmin();
  if (typeof password !== "string" || !password || password.length > 256) return fail("Enter your password to confirm.");
  if (!(await hit("integrations-password", admin.id, 10, 15 * MIN))) {
    return fail("Too many password attempts. Wait 15 minutes and try again.");
  }
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, admin.id));
  if (!(await verifyPassword(row?.hash ?? null, password))) {
    await audit(admin.id, "admin.integration_password_failed");
    return fail("That password isn't right.");
  }
  return { admin };
}

const GOOGLE_CLIENT_ID = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;

/**
 * Validates the form for one provider and merges it with what's stored (a
 * blank secret keeps the saved one, but only for the same client ID).
 */
function resolveInput(
  id: SsoProviderId,
  input: SsoProviderInput | undefined,
  stored: StoredSsoProvider | undefined,
): { ok: true; value: StoredSsoProvider } | Fail {
  if (!input || typeof input !== "object") return fail("Invalid settings.");
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const enabled = input.enabled === true;
  const clientId = str(input.clientId, 200);
  const tenantId = str(input.tenantId, 36).toLowerCase();
  const devIssuer = str(input.devIssuer, 300);
  const domains = parseDomains(str(input.allowedDomains, 2000));
  if (!domains.ok) return fail(domains.error);

  if (clientId) {
    if (id === "google" && !GOOGLE_CLIENT_ID.test(clientId) && !devIssuer) {
      return fail("The Google client ID should end in .apps.googleusercontent.com.");
    }
    if (id === "microsoft" && !GUID.test(clientId)) return fail("The Application (client) ID must be a GUID.");
  }
  if (id === "microsoft" && tenantId && !GUID.test(tenantId)) {
    return fail("The Directory (tenant) ID must be a GUID (copy it from the app registration's overview page).");
  }
  if (devIssuer) {
    if (!devOverrideAllowed()) return fail("The issuer override is only available in development.");
    try {
      const u = new URL(devIssuer);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
    } catch {
      return fail("The issuer override must be an http(s) URL.");
    }
  }

  const secretInput = typeof input.clientSecret === "string" ? input.clientSecret.trim() : "";
  if (secretInput.length > 500) return fail("That client secret is too long.");
  const sameApp = !!stored?.clientId && stored.clientId === clientId;
  const clientSecret = secretInput || (sameApp ? stored?.clientSecret : "") || "";

  if (enabled) {
    if (!clientId) return fail(`Enter the ${id === "google" ? "client ID" : "Application (client) ID"}.`);
    if (!clientSecret) return fail("Enter the client secret.");
    if (id === "microsoft") {
      if (!tenantId) return fail("Enter the Directory (tenant) ID.");
      if (!domains.domains.length) return fail("Enter at least one allowed email domain (e.g. yourcompany.com).");
    }
  }

  return {
    ok: true,
    value: {
      enabled,
      clientId,
      clientSecret,
      ...(id === "microsoft" ? { tenantId } : {}),
      allowedDomains: domains.domains,
      ...(devIssuer ? { devIssuer } : {}),
    },
  };
}

export async function getSsoSettings(): Promise<SsoView> {
  await requireAdmin();
  return ssoView();
}

export async function saveSsoSettings(input: {
  provider: SsoProviderId;
  config: SsoProviderInput;
  password: string;
}): Promise<Result<{ view: SsoView }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  if (!isSsoProvider(input?.provider)) return fail("Unknown provider.");
  const id = input.provider;
  const cfg = await loadSsoConfig({ fresh: true });
  const r = resolveInput(id, input.config, cfg[id]);
  if (!r.ok) return r;
  await saveSsoConfig({ ...cfg, [id]: r.value });
  const v = r.value;
  const detail = [
    v.enabled ? "enabled" : "disabled",
    v.clientId ? `client=${v.clientId}` : "",
    v.tenantId ? `tenant=${v.tenantId}` : "",
    v.allowedDomains.length ? `domains=${v.allowedDomains.join(",")}` : "",
    v.devIssuer ? "dev issuer override" : "",
  ]
    .filter(Boolean)
    .join(" ");
  await audit(auth.admin.id, "admin.integration_sso_saved", { type: "sso", id }, detail);
  revalidatePath("/", "layout");
  return { ok: true, view: await ssoView() };
}

/**
 * There's no way to test a sign-in without a real user, so this checks the
 * form's shape and that the provider's OIDC discovery document is reachable.
 */
export async function checkSsoProvider(input: {
  provider: SsoProviderId;
  config: SsoProviderInput;
}): Promise<Result<{ message: string }>> {
  const admin = await requireAdmin();
  if (!isSsoProvider(input?.provider)) return fail("Unknown provider.");
  if (!(await hit("integrations-sso-check", admin.id, 30, 15 * MIN))) return fail("Too many checks. Wait a few minutes.");
  const id = input.provider;
  const cfg = await loadSsoConfig({ fresh: true });
  const r = resolveInput(id, { ...input.config, enabled: true }, cfg[id]);
  if (!r.ok) return r;
  const d = await checkDiscovery(id, issuerFor(id, r.value));
  if (!d.ok) return d;
  const label = ssoLabel(id);
  return {
    ok: true,
    message: `The settings look complete and ${label} is reachable (${d.issuer}). Save, then try “Continue with ${label}” on the sign-in page from a private window.`,
  };
}
