import "server-only";
import { decodeProtectedHeader, decodeJwt, jwtVerify, type JWK, type JWTPayload } from "jose";
import { cachedToken, errorText, fetchWithRetry, findSigningKey, HttpError, TIMEOUT_MS } from "../app-shared";
import { checkServiceUrl, teamsEndpoints, type StoredTeamsConfig } from "./config";

/*
 * Bot Framework authentication without the SDK.
 *
 * Incoming: every request from the Bot Connector carries
 * `Authorization: Bearer <JWT>`. Accepted token shapes:
 *  1. Bot Framework channel tokens: iss https://api.botframework.com, keys from
 *     the Bot Framework OpenID configuration, aud = our app ID, and the
 *     `serviceurl` claim must equal the activity's serviceUrl. When the
 *     signing key lists endorsements, the activity's channel must be one.
 *  2. Single-tenant tokens issued by our own Entra tenant
 *     (iss https://login.microsoftonline.com/<tid>/v2.0 or
 *     https://sts.windows.net/<tid>/), keys from that tenant, aud = our app
 *     ID, tid = our tenant; a `serviceurl` claim, if present, must match.
 * Anything else is rejected. Clock skew allowed: 5 minutes.
 *
 * Outgoing: client-credentials token from our tenant for
 * https://api.botframework.com/.default, cached until shortly before expiry.
 */

export const BOT_FRAMEWORK_ISSUER = "https://api.botframework.com";
const CLOCK_TOLERANCE = 300;

export class TeamsAuthError extends Error {}

type OpenIdCache = { at: number; jwksUri: string };
const g = globalThis as unknown as { __trackerTeamsOpenId?: Map<string, OpenIdCache> };
const openIdCache = (g.__trackerTeamsOpenId ??= new Map());

async function botJwksUri(c: StoredTeamsConfig): Promise<string> {
  const ep = teamsEndpoints(c);
  const cached = openIdCache.get(ep.botOpenId);
  if (cached && Date.now() - cached.at < 24 * 3600_000) return cached.jwksUri;
  const res = await fetch(ep.botOpenId, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new TeamsAuthError(`openid config HTTP ${res.status}`);
  const j = (await res.json()) as { jwks_uri?: unknown };
  if (typeof j.jwks_uri !== "string") throw new TeamsAuthError("openid config has no jwks_uri");
  const u = new URL(j.jwks_uri);
  // Never follow a key URL to some other host.
  if (!ep.botJwksHosts.includes(u.host) || (!ep.dev && u.protocol !== "https:")) throw new TeamsAuthError("unexpected jwks host");
  openIdCache.set(ep.botOpenId, { at: Date.now(), jwksUri: u.toString() });
  return u.toString();
}

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export type IncomingActivityLike = { serviceUrl?: unknown; channelId?: unknown };

/** Verifies the bearer token for an incoming activity. Throws TeamsAuthError when it must be rejected. */
export async function verifyTeamsRequest(authHeader: string | null, activity: IncomingActivityLike, c: StoredTeamsConfig): Promise<JWTPayload> {
  const m = /^Bearer ([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)$/.exec(authHeader ?? "");
  if (!m) throw new TeamsAuthError("missing bearer token");
  const token = m[1];
  let iss: unknown;
  try {
    decodeProtectedHeader(token);
    iss = decodeJwt(token).iss;
  } catch {
    throw new TeamsAuthError("malformed token");
  }
  const tid = c.tenantId.toLowerCase();
  const entraIssuers = [`https://login.microsoftonline.com/${tid}/v2.0`, `https://sts.windows.net/${tid}/`];
  const ep = teamsEndpoints(c);

  let payload: JWTPayload;
  let usedJwk: JWK | null = null;
  try {
    if (iss === BOT_FRAMEWORK_ISSUER) {
      const jwksUri = await botJwksUri(c);
      ({ payload } = await jwtVerify(
        token,
        async (h) => {
          const k = await findSigningKey(jwksUri, h);
          usedJwk = k.jwk;
          return k.key;
        },
        { issuer: BOT_FRAMEWORK_ISSUER, audience: c.appId, algorithms: ["RS256"], clockTolerance: CLOCK_TOLERANCE, requiredClaims: ["exp"] },
      ));
    } else if (typeof iss === "string" && entraIssuers.includes(iss)) {
      ({ payload } = await jwtVerify(token, async (h) => (await findSigningKey(ep.entraJwks, h)).key, {
        issuer: entraIssuers,
        audience: c.appId,
        algorithms: ["RS256"],
        clockTolerance: CLOCK_TOLERANCE,
        requiredClaims: ["exp"],
      }));
      if (String(payload.tid ?? "").toLowerCase() !== tid) throw new TeamsAuthError("wrong tenant");
    } else {
      throw new TeamsAuthError("untrusted issuer");
    }
  } catch (err) {
    if (err instanceof TeamsAuthError) throw err;
    const code = (err as { code?: string }).code ?? (err instanceof Error ? err.message : "invalid");
    throw new TeamsAuthError(`token rejected: ${code}`);
  }

  // Endorsements: a Bot Framework key may only sign for the channels it lists.
  const endorsements = (usedJwk as (JWK & { endorsements?: unknown }) | null)?.endorsements;
  if (Array.isArray(endorsements) && !endorsements.includes(activity.channelId)) throw new TeamsAuthError("key not endorsed for channel");

  const claimUrl = payload.serviceurl ?? payload.serviceUrl;
  const actUrl = checkServiceUrl(activity.serviceUrl);
  if (!actUrl) throw new TeamsAuthError("bad serviceUrl");
  if (iss === BOT_FRAMEWORK_ISSUER && typeof claimUrl !== "string") throw new TeamsAuthError("missing serviceurl claim");
  if (claimUrl !== undefined && (typeof claimUrl !== "string" || trimSlash(claimUrl) !== trimSlash(actUrl))) {
    throw new TeamsAuthError("serviceurl mismatch");
  }
  return payload;
}

/** Access token the bot uses to call the Bot Connector service. */
export async function teamsBotToken(c: StoredTeamsConfig): Promise<string> {
  const ep = teamsEndpoints(c);
  return cachedToken(`teams:${ep.token}:${c.appId}`, async () => {
    const res = await fetchWithRetry(ep.token, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: c.appId,
        client_secret: c.clientSecret,
        scope: "https://api.botframework.com/.default",
      }),
    });
    if (!res.ok) {
      const why = await errorText(res);
      throw new HttpError(res.status, `Microsoft sign-in for the bot failed (HTTP ${res.status})${why ? `: ${why}` : ""}`);
    }
    const j = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof j.access_token !== "string") throw new Error("Microsoft returned no access token.");
    return { token: j.access_token, expiresIn: Number(j.expires_in) || 3600 };
  });
}
