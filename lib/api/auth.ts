import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { clientIp } from "@/lib/rate-limit";
import { syncDbConfig } from "@/lib/db/external";
import type { CurrentUser } from "@/lib/auth";
import { runAsApiUser } from "./context";
import { ApiError, BASE_HEADERS, errorResponse } from "./errors";
import { hashToken, parseScopes, TOKEN_RE, type Scope } from "./tokens";

const MIN = 60_000;
/** Per token: 600 requests per 10 minutes. */
export const TOKEN_LIMIT = { limit: 600, windowMs: 10 * MIN };
/** Per IP: 30 failed authentications per 15 minutes, then every request from it gets 429 until the window ends. */
export const AUTH_FAIL_LIMIT = { limit: 30, windowMs: 15 * MIN };
/** last_used_at is written at most this often per token. */
const LAST_USED_EVERY = MIN;

export type ApiToken = { id: string; prefix: string; scopes: Scope[]; expiresAt: Date | null };
export type ApiContext = { user: CurrentUser; token: ApiToken; req: Request };

/** Counts a hit in rate_limits (same table and key scheme as lib/rate-limit.ts) and returns the window state. */
async function count(bucket: string, id: string, windowMs: number): Promise<{ count: number; resetAt: Date }> {
  const key = `${bucket}:${sha256(id)}`;
  const resetAt = new Date(Date.now() + windowMs);
  const t = schema.rateLimits;
  const [row] = await db
    .insert(t)
    .values({ key, count: 1, resetAt })
    .onConflictDoUpdate({
      target: t.key,
      set: {
        count: sql`case when ${t.resetAt} < now() then 1 else ${t.count} + 1 end`,
        resetAt: sql`case when ${t.resetAt} < now() then ${resetAt.toISOString()}::timestamptz else ${t.resetAt} end`,
      },
    })
    .returning({ count: t.count, resetAt: t.resetAt });
  return { count: row.count, resetAt: row.resetAt };
}

async function peek(bucket: string, id: string) {
  const [row] = await db
    .select({ count: schema.rateLimits.count, resetAt: schema.rateLimits.resetAt })
    .from(schema.rateLimits)
    .where(and(eq(schema.rateLimits.key, `${bucket}:${sha256(id)}`), gt(schema.rateLimits.resetAt, new Date())));
  return row ?? null;
}

const retryAfter = (resetAt: Date) => String(Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000)));

const unauthorized = (message: string) =>
  new ApiError(401, "unauthorized", message, { "WWW-Authenticate": 'Bearer realm="team-tracker"' });

/** Resolves the Bearer token to its active user, or throws ApiError (401 / 429). */
async function authenticate(req: Request): Promise<{ user: CurrentUser; token: ApiToken }> {
  const ip = (await clientIp()).slice(0, 64);
  const blocked = await peek("api-auth-fail", ip);
  if (blocked && blocked.count >= AUTH_FAIL_LIMIT.limit) {
    throw new ApiError(429, "rate_limited", "Too many failed authentication attempts from your network. Try again later.", {
      "Retry-After": retryAfter(blocked.resetAt),
    });
  }

  const failed = async (message: string) => {
    await count("api-auth-fail", ip, AUTH_FAIL_LIMIT.windowMs);
    return unauthorized(message);
  };

  const header = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!m) throw await failed("Missing API token. Send it as: Authorization: Bearer tt_…");
  const raw = m[1];
  if (!TOKEN_RE.test(raw)) throw await failed("The API token is malformed.");

  const [row] = await db
    .select({ token: schema.apiTokens, user: schema.users })
    .from(schema.apiTokens)
    .innerJoin(schema.users, eq(schema.users.id, schema.apiTokens.userId))
    .where(eq(schema.apiTokens.tokenHash, hashToken(raw)))
    .limit(1);
  // One generic message for unknown / revoked / expired / disabled, so a token's state can't be probed.
  const invalid = "The API token is invalid, expired or revoked.";
  if (!row || !raw.startsWith(row.token.prefix + "_")) throw await failed(invalid);
  const { token, user } = row;
  if (token.revokedAt) throw await failed(invalid);
  if (token.expiresAt && token.expiresAt.getTime() <= Date.now()) throw await failed(invalid);
  if (user.status !== "active" || !user.emailVerifiedAt) throw await failed(invalid);

  const now = Date.now();
  if (!token.lastUsedAt || now - token.lastUsedAt.getTime() >= LAST_USED_EVERY) {
    await db.update(schema.apiTokens).set({ lastUsedAt: new Date(now) }).where(eq(schema.apiTokens.id, token.id));
  }

  return {
    user: {
      id: user.id,
      sessionId: `api:${token.id}`,
      email: user.email,
      name: user.name,
      role: user.role,
      timezone: user.timezone,
    },
    token: { id: token.id, prefix: token.prefix, scopes: parseScopes(token.scopes), expiresAt: token.expiresAt },
  };
}

/**
 * Wraps a public API route handler: authenticates the token, enforces the rate
 * limit and the scope, and runs `fn` as the token's user. `fn` returns either a
 * Response or a JSON-serialisable value (sent with `status`, default 200).
 */
export async function handleApi(
  req: Request,
  opts: { scope: Scope; status?: number },
  fn: (ctx: ApiContext) => Promise<Response | object | null>,
): Promise<Response> {
  let rate: Record<string, string> = {};
  try {
    await syncDbConfig();
    const { user, token } = await authenticate(req);

    const used = await count("api-token", token.id, TOKEN_LIMIT.windowMs);
    rate = {
      "X-RateLimit-Limit": String(TOKEN_LIMIT.limit),
      "X-RateLimit-Remaining": String(Math.max(0, TOKEN_LIMIT.limit - used.count)),
      "X-RateLimit-Reset": String(Math.ceil(used.resetAt.getTime() / 1000)),
    };
    if (used.count > TOKEN_LIMIT.limit) {
      throw new ApiError(429, "rate_limited", "Rate limit exceeded for this token. Slow down and retry later.", {
        "Retry-After": retryAfter(used.resetAt),
      });
    }
    if (!token.scopes.includes(opts.scope)) {
      throw new ApiError(403, "insufficient_scope", `This token doesn't have the "${opts.scope}" scope.`);
    }

    const result = await runAsApiUser(user, () => fn({ user, token, req }));
    if (result instanceof Response) {
      for (const [k, v] of Object.entries({ ...BASE_HEADERS, ...rate })) result.headers.set(k, v);
      return result;
    }
    if (result === null) return new Response(null, { status: 204, headers: { ...BASE_HEADERS, ...rate } });
    return Response.json(result, { status: opts.status ?? 200, headers: { ...BASE_HEADERS, ...rate } });
  } catch (err) {
    if (err instanceof ApiError) return errorResponse(err.status, err.code, err.message, { ...rate, ...err.headers });
    console.error("[api] request failed:", req.method, new URL(req.url).pathname, err instanceof Error ? err.message : err);
    return errorResponse(500, "internal_error", "Something went wrong on our side.", rate);
  }
}

const MAX_BODY = 64 * 1024;

/** Reads a JSON object body (≤ 64 KB). */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) {
    throw new ApiError(415 as number, "invalid_json", "Send the body as JSON with Content-Type: application/json.");
  }
  const text = await req.text();
  if (text.length > MAX_BODY) throw new ApiError(413, "validation_failed", "The request body is too large (max 64 KB).");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "The request body isn't valid JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "invalid_json", "The request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}
