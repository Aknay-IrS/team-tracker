import "server-only";
import { decodeJwt, importPKCS8, jwtVerify, SignJWT, type JWTPayload } from "jose";
import { cachedToken, errorText, fetchWithRetry, findSigningKey, HttpError } from "../app-shared";
import { CHAT_ISSUER, eventsEndpoint, gchatEndpoints, type ServiceAccount, type StoredGchatConfig } from "./config";

/*
 * Google Chat authentication.
 *
 * Incoming: Google Chat sends `Authorization: Bearer <JWT>` with each event.
 *  - "Project number" audience (default in the Chat API configuration):
 *    iss chat@system.gserviceaccount.com, aud = Cloud project number, keys
 *    from the chat@system service-account JWKS.
 *  - "HTTP endpoint URL" audience: a Google-signed OIDC ID token, iss
 *    https://accounts.google.com, aud = our events URL, email
 *    chat@system.gserviceaccount.com (verified). Keys from Google's OIDC JWKS.
 * Only the mode the admin chose is accepted.
 *
 * Outgoing: a service-account JWT assertion (RS256) exchanged for an access
 * token with scope chat.bot, cached until shortly before expiry.
 */

export const CHAT_BOT_SCOPE = "https://www.googleapis.com/auth/chat.bot";
const CLOCK_TOLERANCE = 300;

export class GchatAuthError extends Error {}

export async function verifyGchatRequest(authHeader: string | null, c: StoredGchatConfig): Promise<JWTPayload> {
  const m = /^Bearer ([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)$/.exec(authHeader ?? "");
  if (!m) throw new GchatAuthError("missing bearer token");
  const token = m[1];
  try {
    decodeJwt(token);
  } catch {
    throw new GchatAuthError("malformed token");
  }
  const ep = gchatEndpoints(c);
  try {
    if (c.audienceMode === "url") {
      const { payload } = await jwtVerify(token, async (h) => (await findSigningKey(ep.googleJwks, h)).key, {
        issuer: ["https://accounts.google.com", "accounts.google.com"],
        audience: eventsEndpoint(),
        algorithms: ["RS256"],
        clockTolerance: CLOCK_TOLERANCE,
        requiredClaims: ["exp", "iat"],
      });
      if (payload.email !== CHAT_ISSUER || payload.email_verified !== true) throw new GchatAuthError("not sent by Google Chat");
      return payload;
    }
    const { payload } = await jwtVerify(token, async (h) => (await findSigningKey(ep.chatJwks, h)).key, {
      issuer: CHAT_ISSUER,
      audience: c.projectNumber,
      algorithms: ["RS256"],
      clockTolerance: CLOCK_TOLERANCE,
      requiredClaims: ["exp", "iat"],
    });
    return payload;
  } catch (err) {
    if (err instanceof GchatAuthError) throw err;
    const code = (err as { code?: string }).code ?? (err instanceof Error ? err.message : "invalid");
    throw new GchatAuthError(`token rejected: ${code}`);
  }
}

/** Access token for the Chat API, as the app (scope chat.bot). */
export async function gchatBotToken(c: StoredGchatConfig & { serviceAccount: ServiceAccount }): Promise<string> {
  const sa = c.serviceAccount;
  const ep = gchatEndpoints(c);
  return cachedToken(`gchat:${ep.token}:${sa.clientEmail}:${sa.privateKeyId}`, async () => {
    let key: CryptoKey;
    try {
      key = await importPKCS8(sa.privateKey, "RS256");
    } catch {
      throw new Error("The service-account private key could not be read. Paste a new key.");
    }
    const now = Math.floor(Date.now() / 1000);
    const assertion = await new SignJWT({ scope: CHAT_BOT_SCOPE })
      .setProtectedHeader({ alg: "RS256", typ: "JWT", ...(sa.privateKeyId ? { kid: sa.privateKeyId } : {}) })
      .setIssuer(sa.clientEmail)
      .setSubject(sa.clientEmail)
      .setAudience(ep.tokenAudience)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);
    const res = await fetchWithRetry(ep.token, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    });
    if (!res.ok) {
      const why = await errorText(res);
      throw new HttpError(res.status, `Google sign-in for the Chat app failed (HTTP ${res.status})${why ? `: ${why}` : ""}`);
    }
    const j = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof j.access_token !== "string") throw new Error("Google returned no access token.");
    return { token: j.access_token, expiresIn: Number(j.expires_in) || 3600 };
  });
}
