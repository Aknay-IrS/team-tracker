import "server-only";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import { audit } from "../audit";
import { createSession } from "../session";
import { hit, ipAllowed } from "../rate-limit";
import { isProd, redirectUri, resolveSsoProvider } from "./config";
import { authorizationUrl, discover, exchangeCode, newRandom, safeEqualStr, SsoError, verifyIdToken } from "./oidc";
import type { OidcProviderId, SsoErrorCode, SsoProviderId } from "./types";

// Short-lived, encrypted, HttpOnly cookie carrying the flow's secrets between
// /start and /callback. SameSite=Lax so it rides along on the provider's
// top-level GET redirect back to us.
const FLOW_COOKIE = isProd ? "__Host-tt_sso" : "tt_sso";
const FLOW_CTX = "sso-flow";
const FLOW_TTL_S = 10 * 60;

type Flow = { p: OidcProviderId; s: string; n: string; v: string; next: string; exp: number };

/** Only same-origin absolute paths; rejects protocol-relative and backslash tricks (same rule as login). */
export function safeNext(next: string | null | undefined): string {
  const n = String(next ?? "").slice(0, 2000);
  return /^\/(?![\/\\])[^\s]*$/.test(n) ? n : "/dashboard";
}

export const loginError = (code: SsoErrorCode, provider: SsoProviderId) =>
  `/login?sso_error=${code}&sso=${provider}`;

/** Builds the provider's authorization URL and sets the flow cookie. Returns where to redirect. */
export async function startSso(provider: OidcProviderId, next: string | null, origin: string): Promise<string> {
  const p = await resolveSsoProvider(provider);
  if (!p) return loginError("unavailable", provider);
  let url: string;
  const flow: Flow = { p: provider, s: newRandom(), n: newRandom(), v: newRandom(), next: safeNext(next), exp: Date.now() + FLOW_TTL_S * 1000 };
  try {
    const d = await discover(p.issuer, { custom: p.custom });
    url = authorizationUrl(p, d, { state: flow.s, nonce: flow.n, verifier: flow.v, redirectUri: redirectUri(provider, origin) });
  } catch (err) {
    console.error(`[sso] ${provider} start failed:`, err instanceof SsoError ? err.reason : err);
    return loginError("unavailable", provider);
  }
  (await cookies()).set(FLOW_COOKIE, encrypt(JSON.stringify(flow), FLOW_CTX), {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: FLOW_TTL_S,
  });
  return url;
}

export async function deny(provider: SsoProviderId, reason: string, userId: string | null, code: SsoErrorCode = "denied") {
  await audit(userId, "auth.sso_denied", userId ? { type: "user", id: userId } : undefined, `${provider}: ${reason}`);
  return loginError(code, provider);
}

/**
 * Handles the provider's redirect back. Signs in only an existing, active,
 * verified, unlocked account whose email matches; never creates or verifies
 * accounts. Returns where to redirect.
 */
export async function finishSso(provider: OidcProviderId, params: URLSearchParams, origin: string): Promise<string> {
  const jar = await cookies();
  const raw = jar.get(FLOW_COOKIE)?.value;
  jar.delete(FLOW_COOKIE); // one attempt per flow, whatever happens next

  if (!(await ipAllowed("sso"))) return loginError("rate", provider);

  let flow: Flow | null = null;
  if (raw) {
    try {
      flow = JSON.parse(decrypt(raw, FLOW_CTX)) as Flow;
    } catch {
      flow = null;
    }
  }
  const state = params.get("state") ?? "";
  if (!flow || flow.p !== provider || flow.exp < Date.now() || !state || !safeEqualStr(state, flow.s)) {
    return deny(provider, flow ? "state_mismatch" : "no_flow", null, "expired");
  }
  // Server-side one-time use of the state, so a captured callback URL plus
  // cookie can't be replayed even within the cookie's lifetime.
  if (!(await hit("sso-state", flow.s, 1, 15 * 60_000))) return deny(provider, "state_replayed", null, "expired");

  const providerError = params.get("error");
  if (providerError) {
    const cancelled = providerError === "access_denied";
    return deny(provider, `provider_${providerError.replace(/[^a-z_]/gi, "").slice(0, 40)}`, null, cancelled ? "cancelled" : "denied");
  }
  const code = params.get("code");
  if (!code || code.length > 4096) return deny(provider, "no_code", null);

  const p = await resolveSsoProvider(provider);
  if (!p) return loginError("unavailable", provider);

  let email: string;
  try {
    const d = await discover(p.issuer, { custom: p.custom });
    const idToken = await exchangeCode(p, d, { code, verifier: flow.v, redirectUri: redirectUri(provider, origin) });
    email = await verifyIdToken(p, d, idToken, flow.n);
  } catch (err) {
    if (err instanceof SsoError) return deny(provider, err.reason, null, err.kind === "unavailable" ? "unavailable" : "denied");
    console.error(`[sso] ${provider} callback failed:`, err);
    return deny(provider, "error", null, "unavailable");
  }

  return signInByEmail(provider, email, flow.next);
}

/**
 * The account rules shared by every provider (OIDC and SAML): only an existing,
 * active, verified, unlocked account whose email matches. Never creates or
 * verifies accounts. `email` must already be lower-cased and come from a
 * verified token / assertion. Returns where to redirect.
 */
export async function signInByEmail(provider: SsoProviderId, email: string, next: string): Promise<string> {
  // Same lookup as password login: emails are stored lower-cased in plain text.
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (!user) return deny(provider, "no_account", null);
  if (user.status !== "active") return deny(provider, "disabled", user.id);
  if (!user.emailVerifiedAt) return deny(provider, "unverified", user.id);
  if (user.lockedUntil && user.lockedUntil > new Date()) return deny(provider, "locked", user.id);

  // No second sign-in step exists for password login either (no 2FA / new-device
  // codes), so the session is created exactly as login() does.
  await db
    .update(schema.users)
    .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(schema.users.id, user.id));
  await createSession(user.id);
  await audit(user.id, "auth.sso_login", { type: "user", id: user.id }, provider);
  return safeNext(next);
}
