"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin, type CurrentUser } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { appUrl } from "@/lib/env";
import {
  DEFAULT_SCOPES,
  devOverrideAllowed,
  GUID,
  issuerFor,
  loadSsoConfig,
  parseDomains,
  saveSsoConfig,
  ssoView,
} from "@/lib/sso/config";
import { certInfo, generateSigningKeyPair, parseIdpCerts } from "@/lib/sso/certs";
import { outboundUrlError, policyFetchText, urlShapeError } from "@/lib/sso/net";
import { checkDiscovery } from "@/lib/sso/oidc";
import { parseIdpMetadata } from "@/lib/sso/saml-xml";
import {
  isBuiltinOidc,
  ssoLabel,
  type BuiltinOidcId,
  type CustomOidcInput,
  type SamlInput,
  type SsoProviderInput,
  type SsoView,
  type StoredCustomOidc,
  type StoredSaml,
  type StoredSsoProvider,
} from "@/lib/sso/types";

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
  id: BuiltinOidcId,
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
  provider: BuiltinOidcId;
  config: SsoProviderInput;
  password: string;
}): Promise<Result<{ view: SsoView }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  if (!isBuiltinOidc(input?.provider)) return fail("Unknown provider.");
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
  provider: BuiltinOidcId;
  config: SsoProviderInput;
}): Promise<Result<{ message: string }>> {
  const admin = await requireAdmin();
  if (!isBuiltinOidc(input?.provider)) return fail("Unknown provider.");
  if (!(await hit("integrations-sso-check", admin.id, 30, 15 * MIN))) return fail("Too many checks. Wait a few minutes.");
  const id = input.provider;
  const cfg = await loadSsoConfig({ fresh: true });
  const r = resolveInput(id, { ...input.config, enabled: true }, cfg[id]);
  if (!r.ok) return r;
  const label = ssoLabel(id);
  const d = await checkDiscovery(id, issuerFor(id, r.value), label);
  if (!d.ok) return d;
  return {
    ok: true,
    message: `The settings look complete and ${label} is reachable (${d.issuer}). Save, then try “Continue with ${label}” on the sign-in page from a private window.`,
  };
}

/* ── Custom OpenID Connect provider ─────────────────────────────────────── */

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function displayNameError(name: string): string | null {
  if (!name) return "Enter a display name (shown as “Continue with …”).";
  if (name.length > 40) return "Keep the display name under 40 characters.";
  if (/[\u0000-\u001f\u007f<>]/.test(name)) return "The display name contains characters that aren't allowed.";
  return null;
}

/** RFC 6749 scope tokens, space-separated, must include openid. */
function parseScopes(raw: string): { ok: true; scopes: string } | Fail {
  const parts = [...new Set(raw.split(/\s+/).filter(Boolean))];
  if (!parts.length) return { ok: true, scopes: DEFAULT_SCOPES };
  if (parts.length > 20) return fail("Enter at most 20 scopes.");
  if (parts.some((p) => !/^[\x21\x23-\x5B\x5D-\x7E]{1,100}$/.test(p))) return fail("Scopes are words separated by spaces (e.g. openid email profile).");
  if (!parts.includes("openid")) return fail("The scopes must include openid.");
  return { ok: true, scopes: parts.join(" ") };
}

async function resolveCustomOidc(
  input: CustomOidcInput | undefined,
  stored: StoredCustomOidc | undefined,
): Promise<{ ok: true; value: StoredCustomOidc } | Fail> {
  if (!input || typeof input !== "object") return fail("Invalid settings.");
  const enabled = input.enabled === true;
  const displayName = str(input.displayName, 60);
  const issuer = str(input.issuer, 500);
  const clientId = str(input.clientId, 300);
  const scopes = parseScopes(str(input.scopes, 600));
  if (!scopes.ok) return scopes;
  const domains = parseDomains(str(input.allowedDomains, 2000));
  if (!domains.ok) return fail(domains.error);
  if (displayName) {
    const e = displayNameError(displayName);
    if (e) return fail(e);
  }
  if (issuer) {
    const e = urlShapeError(issuer, "The issuer URL");
    if (e) return fail(e);
    if (/[?#]/.test(issuer)) return fail("The issuer URL must not contain ? or #.");
  }
  const secretInput = typeof input.clientSecret === "string" ? input.clientSecret.trim() : "";
  if (secretInput.length > 1000) return fail("That client secret is too long.");
  // A blank secret keeps the saved one only for the same app at the same issuer,
  // so the saved secret can never be sent to a different server.
  const sameApp = !!stored?.clientId && stored.clientId === clientId && stored.issuer === issuer;
  const clientSecret = secretInput || (sameApp ? stored?.clientSecret : "") || "";

  if (enabled) {
    const e = displayNameError(displayName);
    if (e) return fail(e);
    if (!issuer) return fail("Enter the issuer URL.");
    if (!clientId) return fail("Enter the client ID.");
    if (!clientSecret) return fail(stored?.clientSecret && !sameApp ? "Re-enter the client secret (the issuer or client ID changed)." : "Enter the client secret.");
    if (!domains.domains.length) return fail("Enter at least one allowed email domain (e.g. yourcompany.com).");
    const host = await outboundUrlError(issuer, "The issuer URL");
    if (host) return fail(host);
  }
  return {
    ok: true,
    value: {
      enabled,
      displayName,
      issuer,
      clientId,
      clientSecret,
      scopes: scopes.scopes,
      allowedDomains: domains.domains,
      requireEmailVerified: input.requireEmailVerified !== false,
      tokenAuth: input.tokenAuth === "client_secret_post" ? "client_secret_post" : "client_secret_basic",
    },
  };
}

export async function saveCustomOidcSettings(input: { config: CustomOidcInput; password: string }): Promise<Result<{ view: SsoView }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const cfg = await loadSsoConfig({ fresh: true });
  const r = await resolveCustomOidc(input?.config, cfg.oidc);
  if (!r.ok) return r;
  await saveSsoConfig({ ...cfg, oidc: r.value });
  const v = r.value;
  const detail = [
    v.enabled ? "enabled" : "disabled",
    v.displayName ? `name=${v.displayName}` : "",
    v.issuer ? `issuer=${v.issuer}` : "",
    v.clientId ? `client=${v.clientId}` : "",
    v.allowedDomains.length ? `domains=${v.allowedDomains.join(",")}` : "",
    v.requireEmailVerified ? "" : "email_verified not required",
  ]
    .filter(Boolean)
    .join(" ");
  await audit(auth.admin.id, "admin.integration_sso_saved", { type: "sso", id: "oidc" }, detail);
  revalidatePath("/", "layout");
  return { ok: true, view: await ssoView() };
}

export async function checkCustomOidc(input: { config: CustomOidcInput }): Promise<Result<{ message: string }>> {
  const admin = await requireAdmin();
  if (!(await hit("integrations-sso-check", admin.id, 30, 15 * MIN))) return fail("Too many checks. Wait a few minutes.");
  const cfg = await loadSsoConfig({ fresh: true });
  const r = await resolveCustomOidc({ ...input?.config, enabled: true }, cfg.oidc);
  if (!r.ok) return r;
  const d = await checkDiscovery("oidc", r.value.issuer, r.value.displayName);
  if (!d.ok) return d;
  return {
    ok: true,
    message: `The settings look complete and ${r.value.displayName} is reachable (${d.issuer}). Save, then try “Continue with ${r.value.displayName}” on the sign-in page from a private window.`,
  };
}

/* ── SAML 2.0 ───────────────────────────────────────────────────────────── */

function resolveSamlInput(input: SamlInput | undefined, stored: StoredSaml | undefined): { ok: true; value: StoredSaml } | Fail {
  if (!input || typeof input !== "object") return fail("Invalid settings.");
  const enabled = input.enabled === true;
  const displayName = str(input.displayName, 60);
  const idpSsoUrl = str(input.idpSsoUrl, 2000);
  const idpEntityId = str(input.idpEntityId, 500);
  const emailAttribute = str(input.emailAttribute, 200);
  const signRequests = input.signRequests === true;
  const domains = parseDomains(str(input.allowedDomains, 2000));
  if (!domains.ok) return fail(domains.error);
  const certs = parseIdpCerts(typeof input.idpCerts === "string" ? input.idpCerts : "");
  if (!certs.ok) return fail(certs.error);
  if (displayName) {
    const e = displayNameError(displayName);
    if (e) return fail(e);
  }
  if (idpSsoUrl) {
    const e = urlShapeError(idpSsoUrl, "The sign-in URL");
    if (e) return fail(e);
  }
  if (/[\u0000-\u001f\u007f]/.test(idpEntityId)) return fail("The entity ID contains characters that aren't allowed.");
  if (emailAttribute && /[\s<>"]/.test(emailAttribute)) return fail("The email attribute name can't contain spaces or quotes.");
  if (enabled) {
    const e = displayNameError(displayName);
    if (e) return fail(e);
    if (!idpSsoUrl) return fail("Enter the identity provider's sign-in (SSO) URL.");
    if (!idpEntityId) return fail("Enter the identity provider's entity ID (issuer).");
    if (!certs.certs.length) return fail("Paste the identity provider's signing certificate.");
    if (!domains.domains.length) return fail("Enter at least one allowed email domain (e.g. yourcompany.com).");
  }
  let spKey = stored?.spKey;
  let spCert = stored?.spCert;
  if (signRequests && !(spKey && spCert)) {
    // Generated once and kept, so the certificate registered at the IdP stays valid.
    let host = "team-tracker";
    try {
      host = new URL(appUrl()).host;
    } catch {}
    try {
      ({ key: spKey, cert: spCert } = generateSigningKeyPair(`${host} SAML signing`));
    } catch (err) {
      console.error("[sso] could not create the SAML signing key:", err instanceof Error ? err.message : err);
      return fail("Couldn't create a signing key for this app. Try again.");
    }
  }
  return {
    ok: true,
    value: {
      enabled,
      displayName,
      idpSsoUrl,
      idpEntityId,
      idpCerts: certs.certs,
      emailAttribute,
      allowedDomains: domains.domains,
      signRequests,
      ...(spKey && spCert ? { spKey, spCert } : {}),
    },
  };
}

export async function saveSamlSettings(input: { config: SamlInput; password: string }): Promise<Result<{ view: SsoView }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const cfg = await loadSsoConfig({ fresh: true });
  const r = resolveSamlInput(input?.config, cfg.saml);
  if (!r.ok) return r;
  await saveSsoConfig({ ...cfg, saml: r.value });
  const v = r.value;
  const detail = [
    v.enabled ? "enabled" : "disabled",
    v.displayName ? `name=${v.displayName}` : "",
    v.idpEntityId ? `idp=${v.idpEntityId}` : "",
    `certs=${v.idpCerts.length}`,
    v.allowedDomains.length ? `domains=${v.allowedDomains.join(",")}` : "",
    v.signRequests ? "signed requests" : "",
  ]
    .filter(Boolean)
    .join(" ");
  await audit(auth.admin.id, "admin.integration_sso_saved", { type: "sso", id: "saml" }, detail);
  revalidatePath("/", "layout");
  return { ok: true, view: await ssoView() };
}

/** Checks the form only (a SAML IdP has nothing to fetch). */
export async function checkSamlSettings(input: { config: SamlInput }): Promise<Result<{ message: string }>> {
  const admin = await requireAdmin();
  if (!(await hit("integrations-sso-check", admin.id, 30, 15 * MIN))) return fail("Too many checks. Wait a few minutes.");
  const cfg = await loadSsoConfig({ fresh: true });
  const r = resolveSamlInput({ ...input?.config, enabled: true, signRequests: false }, cfg.saml);
  if (!r.ok) return r;
  const expired = r.value.idpCerts.filter((c) => certInfo(c).expired).length;
  const name = r.value.displayName;
  return {
    ok: true,
    message:
      `The settings look complete (${r.value.idpCerts.length} signing certificate${r.value.idpCerts.length > 1 ? "s" : ""}). ` +
      (expired ? "Note: a certificate has expired; most identity providers still sign with it, but check it's the current one. " : "") +
      `Save, then try “Continue with ${name}” on the sign-in page from a private window.`,
  };
}

/** Reads IdP metadata (pasted XML or a URL) to fill in the SAML form. Nothing is saved. */
export async function importSamlMetadata(input: { xml?: string; url?: string }): Promise<
  Result<{ entityId: string; ssoUrl: string; certs: string; signRequests: boolean; notes: string[] }>
> {
  const admin = await requireAdmin();
  if (!(await hit("integrations-sso-check", admin.id, 30, 15 * MIN))) return fail("Too many checks. Wait a few minutes.");
  let xml = typeof input?.xml === "string" ? input.xml.trim() : "";
  const url = typeof input?.url === "string" ? input.url.trim() : "";
  if (!xml && !url) return fail("Paste the metadata XML or its URL.");
  if (!xml) {
    if (url.length > 2000) return fail("That URL is too long.");
    try {
      xml = await policyFetchText(url, { accept: "application/samlmetadata+xml, application/xml, text/xml", maxBytes: 1024 * 1024, what: "The metadata URL" });
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Couldn't download the metadata.");
    }
  }
  if (xml.length > 1024 * 1024) return fail("That metadata is too large (over 1 MB).");
  const m = parseIdpMetadata(xml);
  if (!m.ok) return m;
  const v = m.value;
  const shape = urlShapeError(v.ssoUrl, "The sign-in URL in the metadata");
  if (shape) return fail(shape);
  return { ok: true, entityId: v.entityId, ssoUrl: v.ssoUrl, certs: v.certs.join(""), signRequests: v.wantsSignedRequests, notes: v.notes };
}
