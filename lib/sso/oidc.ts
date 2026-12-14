import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTPayload } from "jose";
import { devOverrideAllowed, type ResolvedProvider } from "./config";
import type { SsoProviderId } from "./types";

/*
 * OpenID Connect authorization-code flow with PKCE (S256), state and nonce,
 * and server-side code exchange (confidential client). The ID token comes
 * straight from the provider's token endpoint over TLS, and its signature is
 * still verified against the provider's published keys (JWKS), together with
 * iss, aud, exp/iat (60 s skew) and nonce.
 *
 * Note on crypto.ts's "no RSA/EC" remark: verifying the provider's RS256
 * signature is the one place an RSA primitive is used. It only checks a
 * third party's signature; none of our own data or secrets depend on it.
 */

/** A refusal with a short reason code for the audit log (never shown to the user). */
export class SsoError extends Error {
  constructor(
    readonly reason: string,
    readonly kind: "denied" | "unavailable" = "denied",
  ) {
    super(reason);
  }
}

const FETCH_TIMEOUT_MS = 10_000;
const DISCOVERY_TTL_MS = 60 * 60_000;
const DISCOVERY_FAIL_TTL_MS = 30_000;
const CLOCK_SKEW_S = 60;
const MAX_TOKEN_AGE = "10m";

export type Discovery = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
};

type DiscoveryCache = Map<string, { at: number; value: Discovery | null; error?: string }>;
type JwksCache = Map<string, ReturnType<typeof createRemoteJWKSet>>;
const g = globalThis as unknown as { __trackerOidcDiscovery?: DiscoveryCache; __trackerOidcJwks?: JwksCache };
const discoveryCache = (g.__trackerOidcDiscovery ??= new Map());
const jwksCache = (g.__trackerOidcJwks ??= new Map());

const b64url = (buf: Buffer) => buf.toString("base64url");
export const newRandom = () => b64url(randomBytes(32));
export const pkceChallenge = (verifier: string) => b64url(createHash("sha256").update(verifier).digest());

export function safeEqualStr(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function endpointOk(url: unknown, issuer: string): url is string {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    if (u.protocol === "https:") return true;
    // Plain http only for a local mock issuer in development.
    return devOverrideAllowed() && u.protocol === "http:" && new URL(issuer).protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Fetches and validates `${issuer}/.well-known/openid-configuration` (cached for
 * an hour; failures for 30 s). `issuer` is always a fixed Google / Microsoft URL
 * (tenant id is GUID-validated), or a dev-only override, so this is not an SSRF
 * vector.
 */
export async function discover(issuer: string, opts?: { fresh?: boolean }): Promise<Discovery> {
  const hit = discoveryCache.get(issuer);
  const ttl = hit?.value ? DISCOVERY_TTL_MS : DISCOVERY_FAIL_TTL_MS;
  if (!opts?.fresh && hit && Date.now() - hit.at < ttl) {
    if (hit.value) return hit.value;
    throw new SsoError(hit.error ?? "discovery_failed", "unavailable");
  }
  try {
    const res = await fetch(`${issuer}/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: "application/json" },
      cache: "no-store",
      redirect: "error",
    });
    if (!res.ok) throw new SsoError(`discovery_http_${res.status}`, "unavailable");
    const doc = (await res.json()) as Partial<Discovery>;
    if (doc.issuer !== issuer) throw new SsoError("discovery_issuer_mismatch", "unavailable");
    for (const k of ["authorization_endpoint", "token_endpoint", "jwks_uri"] as const) {
      if (!endpointOk(doc[k], issuer)) throw new SsoError(`discovery_bad_${k}`, "unavailable");
    }
    const value: Discovery = {
      issuer: doc.issuer,
      authorization_endpoint: doc.authorization_endpoint!,
      token_endpoint: doc.token_endpoint!,
      jwks_uri: doc.jwks_uri!,
    };
    discoveryCache.set(issuer, { at: Date.now(), value });
    return value;
  } catch (err) {
    const reason = err instanceof SsoError ? err.reason : "discovery_unreachable";
    discoveryCache.set(issuer, { at: Date.now(), value: null, error: reason });
    throw new SsoError(reason, "unavailable");
  }
}

function jwks(uri: string) {
  let set = jwksCache.get(uri);
  if (!set) {
    // jose caches the keys and refetches (at most every 30 s) when a token
    // carries an unknown key id, which handles provider key rotation.
    set = createRemoteJWKSet(new URL(uri), { timeoutDuration: FETCH_TIMEOUT_MS, cacheMaxAge: 60 * 60_000 });
    jwksCache.set(uri, set);
  }
  return set;
}

export function authorizationUrl(
  p: ResolvedProvider,
  d: Discovery,
  a: { state: string; nonce: string; verifier: string; redirectUri: string },
): string {
  const u = new URL(d.authorization_endpoint);
  const q = u.searchParams;
  q.set("client_id", p.clientId);
  q.set("response_type", "code");
  q.set("scope", "openid email profile");
  q.set("redirect_uri", a.redirectUri);
  q.set("state", a.state);
  q.set("nonce", a.nonce);
  q.set("code_challenge", pkceChallenge(a.verifier));
  q.set("code_challenge_method", "S256");
  q.set("prompt", "select_account");
  // Hint only (the user can still pick another account); enforced on the token.
  if (p.id === "google" && p.allowedDomains.length === 1) q.set("hd", p.allowedDomains[0]);
  return u.toString();
}

/** Server-side code exchange with the client secret. Returns the raw ID token. */
export async function exchangeCode(
  p: ResolvedProvider,
  d: Discovery,
  a: { code: string; verifier: string; redirectUri: string },
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(d.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: a.code,
        redirect_uri: a.redirectUri,
        client_id: p.clientId,
        client_secret: p.clientSecret,
        code_verifier: a.verifier,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    throw new SsoError("token_unreachable", "unavailable");
  }
  let body: { id_token?: unknown; error?: unknown } = {};
  try {
    body = await res.json();
  } catch {}
  if (!res.ok) {
    // e.g. invalid_grant (code already used / expired), invalid_client (bad secret).
    const code = typeof body.error === "string" ? body.error.replace(/[^a-z_]/gi, "").slice(0, 40) : `http_${res.status}`;
    throw new SsoError(`token_${code}`, code === "invalid_client" ? "unavailable" : "denied");
  }
  if (typeof body.id_token !== "string") throw new SsoError("token_no_id_token");
  return body.id_token;
}

const EMAILISH = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1);

/**
 * Verifies the ID token and applies the provider's rules. Returns the
 * lower-cased email address the user proved control of.
 */
export async function verifyIdToken(p: ResolvedProvider, d: Discovery, idToken: string, nonce: string): Promise<string> {
  let claims: JWTPayload;
  try {
    ({ payload: claims } = await jwtVerify(idToken, jwks(d.jwks_uri), {
      // Google documents both forms of its issuer.
      issuer: p.issuer === "https://accounts.google.com" ? [p.issuer, "accounts.google.com"] : p.issuer,
      audience: p.clientId,
      algorithms: ["RS256"],
      clockTolerance: CLOCK_SKEW_S,
      maxTokenAge: MAX_TOKEN_AGE, // also makes `iat` required
      requiredClaims: ["exp", "iat", "sub", "nonce"],
    }));
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired) throw new SsoError("token_expired");
    if (err instanceof joseErrors.JWTClaimValidationFailed) throw new SsoError(`token_claim_${err.claim}`.slice(0, 40));
    if (err instanceof joseErrors.JWSSignatureVerificationFailed) throw new SsoError("token_bad_signature");
    if (err instanceof joseErrors.JWKSNoMatchingKey) throw new SsoError("token_unknown_key");
    if (err instanceof joseErrors.JWKSTimeout) throw new SsoError("jwks_timeout", "unavailable");
    throw new SsoError("token_invalid");
  }
  if (typeof claims.nonce !== "string" || !safeEqualStr(claims.nonce, nonce)) throw new SsoError("token_bad_nonce");
  // With several audiences, the authorised party must be us.
  if (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== p.clientId) throw new SsoError("token_bad_azp");

  return p.id === "google" ? googleEmail(p, claims) : microsoftEmail(p, claims);
}

function googleEmail(p: ResolvedProvider, c: JWTPayload): string {
  const email = typeof c.email === "string" ? c.email.trim().toLowerCase() : "";
  if (!EMAILISH.test(email)) throw new SsoError("no_email");
  // Google asserts ownership of the address only when email_verified is true.
  if (c.email_verified !== true) throw new SsoError("email_not_verified");
  if (p.allowedDomains.length) {
    // `hd` is set only for Google Workspace accounts and is the domain Google
    // vouches for; require it *and* the address's domain to be allowed, so a
    // consumer account with a look-alike address can't get through.
    const hd = typeof c.hd === "string" ? c.hd.toLowerCase() : "";
    if (!p.allowedDomains.includes(hd) || !p.allowedDomains.includes(domainOf(email))) throw new SsoError("domain_not_allowed");
  }
  return email;
}

function microsoftEmail(p: ResolvedProvider, c: JWTPayload): string {
  // Microsoft's `email` claim is whatever is in the user's directory entry and
  // is NOT verified by Microsoft in general: in a multi-tenant ("common") app,
  // any tenant admin could set someone else's address on an account they
  // control. So we only accept tokens from the one tenant the admin configured
  // (its issuer and `tid`), and only addresses in domains the admin lists,
  // which should be domains verified in that tenant.
  const tid = typeof c.tid === "string" ? c.tid.toLowerCase() : "";
  if (!p.tenantId || tid !== p.tenantId) throw new SsoError("wrong_tenant");
  const raw =
    typeof c.email === "string" && EMAILISH.test(c.email.trim())
      ? c.email
      : typeof c.preferred_username === "string" && EMAILISH.test(c.preferred_username.trim())
        ? c.preferred_username
        : "";
  const email = raw.trim().toLowerCase();
  if (!email) throw new SsoError("no_email");
  if (!p.allowedDomains.length || !p.allowedDomains.includes(domainOf(email))) throw new SsoError("domain_not_allowed");
  return email;
}

/** For the admin "Check" button: is the provider's discovery document reachable and sane? */
export async function checkDiscovery(id: SsoProviderId, issuer: string): Promise<{ ok: true; issuer: string } | { ok: false; error: string }> {
  try {
    const d = await discover(issuer, { fresh: true });
    return { ok: true, issuer: d.issuer };
  } catch (err) {
    const reason = err instanceof SsoError ? err.reason : "unknown";
    const name = id === "google" ? "Google" : "Microsoft";
    if (reason === "discovery_http_400" || reason === "discovery_http_404") {
      return { ok: false, error: `${name} didn't recognise this configuration${id === "microsoft" ? " (check the Directory (tenant) ID)" : ""}.` };
    }
    if (reason === "discovery_unreachable") return { ok: false, error: `Couldn't reach ${name}'s sign-in service from the server.` };
    return { ok: false, error: `${name}'s sign-in configuration looks wrong (${reason}).` };
  }
}
