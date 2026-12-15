import "server-only";
import { and, count, eq, isNotNull, sql } from "drizzle-orm";
import { importJWK, type JWK, type JWTHeaderParameters, type CryptoKey } from "jose";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import { clientIp, hit } from "../rate-limit";

/*
 * Helpers shared by the Microsoft Teams bot (lib/chat/teams/*) and the Google
 * Chat app (lib/chat/gchat/*): encrypted settings, per-person links, outbound
 * HTTP with one retry, token and signing-key caches.
 */

export type AppProvider = "teams" | "gchat";

export const isProd = process.env.NODE_ENV === "production";
/** Development-only base URL overrides (mock servers). Never honoured in production. */
export const devOverrideAllowed = () => !isProd;

// ── Encrypted settings ───────────────────────────────────────────────────────

const TTL_MS = 30_000;
const g = globalThis as unknown as { __trackerChatAppCfg?: Map<string, { at: number; value: unknown; updatedAt: Date | null }> };
const cfgCache = (g.__trackerChatAppCfg ??= new Map());

export async function loadEncryptedSetting<T>(key: string, opts?: { fresh?: boolean }): Promise<{ value: T | null; updatedAt: Date | null }> {
  const c = cfgCache.get(key);
  if (!opts?.fresh && c && Date.now() - c.at < TTL_MS) return { value: c.value as T | null, updatedAt: c.updatedAt };
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).limit(1);
  let value: T | null = null;
  if (row) {
    try {
      value = JSON.parse(decrypt(row.value, `setting:${key}`)) as T;
    } catch (err) {
      console.error(`[chat] setting ${key} could not be decrypted; ignoring it`, err instanceof Error ? err.message : err);
    }
  }
  cfgCache.set(key, { at: Date.now(), value, updatedAt: row?.updatedAt ?? null });
  return { value, updatedAt: row?.updatedAt ?? null };
}

export async function saveEncryptedSetting(key: string, value: unknown | null) {
  cfgCache.delete(key);
  if (value === null) {
    await db.delete(schema.appSettings).where(eq(schema.appSettings.key, key));
    return;
  }
  const enc = encrypt(JSON.stringify(value), `setting:${key}`);
  await db
    .insert(schema.appSettings)
    .values({ key, value: enc })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: enc, updatedAt: new Date() } });
}

// ── Delivery status (not secret: last error / last success) ───────────────────

export type AppStatus = { lastError?: string; lastErrorAt?: string; lastSentAt?: string };
const statusKey = (p: AppProvider) => `chatAppStatus:${p}`;

export async function loadStatus(p: AppProvider): Promise<AppStatus> {
  try {
    const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, statusKey(p))).limit(1);
    return row ? (JSON.parse(row.value) as AppStatus) : {};
  } catch {
    return {};
  }
}

async function writeStatus(p: AppProvider, patch: AppStatus | null) {
  try {
    if (patch === null) {
      await db.delete(schema.appSettings).where(eq(schema.appSettings.key, statusKey(p)));
      return;
    }
    const value = JSON.stringify({ ...(await loadStatus(p)), ...patch });
    await db
      .insert(schema.appSettings)
      .values({ key: statusKey(p), value })
      .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
  } catch (err) {
    console.error("[chat] could not record status", err instanceof Error ? err.message : err);
  }
}

/** Records a failure. `message` must be safe to show admins (no secrets, no tokens). */
export const recordError = (p: AppProvider, message: string) =>
  writeStatus(p, { lastError: message.slice(0, 300), lastErrorAt: new Date().toISOString() });

let lastSentWrite: Partial<Record<AppProvider, number>> = {};
export async function recordSent(p: AppProvider) {
  // At most one write a minute; this is only shown on the settings card.
  const now = Date.now();
  if (now - (lastSentWrite[p] ?? 0) < 60_000) return;
  lastSentWrite = { ...lastSentWrite, [p]: now };
  await writeStatus(p, { lastSentAt: new Date().toISOString() });
}

export const clearStatus = (p: AppProvider) => writeStatus(p, null);

// ── Per-person links (chat_user_links) ───────────────────────────────────────

const linkCtx = (userId: string, p: AppProvider) => `chat_link:${userId}:${p}`;

export async function getLink<T>(userId: string, p: AppProvider): Promise<T | null> {
  const t = schema.chatUserLinks;
  const [row] = await db
    .select({ ref: t.ref })
    .from(t)
    .innerJoin(schema.users, eq(schema.users.id, t.userId))
    .where(and(eq(t.userId, userId), eq(t.provider, p), eq(schema.users.status, "active")))
    .limit(1);
  if (!row) return null;
  try {
    return JSON.parse(decrypt(row.ref, linkCtx(userId, p))) as T;
  } catch {
    return null;
  }
}

export async function saveLink(userId: string, p: AppProvider, ref: unknown) {
  const value = encrypt(JSON.stringify(ref), linkCtx(userId, p));
  const t = schema.chatUserLinks;
  await db
    .insert(t)
    .values({ userId, provider: p, ref: value })
    .onConflictDoUpdate({ target: [t.userId, t.provider], set: { ref: value, updatedAt: new Date() } });
}

export async function deleteLink(userId: string, p: AppProvider) {
  const t = schema.chatUserLinks;
  await db.delete(t).where(and(eq(t.userId, userId), eq(t.provider, p)));
}

export async function deleteAllLinks(p: AppProvider): Promise<number> {
  const t = schema.chatUserLinks;
  const rows = await db.delete(t).where(eq(t.provider, p)).returning({ userId: t.userId });
  return rows.length;
}

/** Deletes this provider's links whose decrypted ref matches (e.g. the app was uninstalled from a conversation). */
export async function deleteLinksWhere<T>(p: AppProvider, match: (ref: T) => boolean): Promise<number> {
  const t = schema.chatUserLinks;
  const rows = await db.select({ userId: t.userId, ref: t.ref }).from(t).where(eq(t.provider, p));
  let n = 0;
  for (const r of rows) {
    let ref: T;
    try {
      ref = JSON.parse(decrypt(r.ref, linkCtx(r.userId, p))) as T;
    } catch {
      continue;
    }
    if (match(ref)) {
      await deleteLink(r.userId, p);
      n++;
    }
  }
  return n;
}

/** Reads a request body as JSON, refusing anything over `max` bytes. */
export async function readJsonBody(req: Request, max = 256 * 1024): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > max) throw new Error("too large");
  const buf = await req.arrayBuffer();
  if (buf.byteLength > max) throw new Error("too large");
  return JSON.parse(new TextDecoder().decode(buf));
}

export async function countLinks(p: AppProvider): Promise<number> {
  const t = schema.chatUserLinks;
  const [row] = await db.select({ n: count() }).from(t).where(eq(t.provider, p));
  return Number(row?.n ?? 0);
}

export type MatchedUser = { id: string; email: string; name: string };

/** An active, verified Team Tracker account with exactly this email, else null. */
export async function findActiveVerifiedUser(email: string | null | undefined): Promise<MatchedUser | null> {
  const e = (email ?? "").trim().toLowerCase();
  if (!e || e.length > 320 || !/^[^\s@]+@[^\s@]+$/.test(e)) return null;
  const u = schema.users;
  const [row] = await db
    .select({ id: u.id, email: u.email, name: u.name })
    .from(u)
    .where(and(sql`lower(${u.email}) = ${e}`, eq(u.status, "active"), isNotNull(u.emailVerifiedAt)))
    .limit(1);
  return row ?? null;
}

/** By email, without the active/verified condition (to remove a link when someone uninstalls). */
export async function findUserIdByEmail(email: string | null | undefined): Promise<string | null> {
  const e = (email ?? "").trim().toLowerCase();
  if (!e) return null;
  const [row] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.email}) = ${e}`).limit(1);
  return row?.id ?? null;
}

// ── Incoming endpoints ───────────────────────────────────────────────────────

/** Per-IP limit for the incoming chat endpoints: 240 requests a minute. */
export async function incomingAllowed(p: AppProvider): Promise<boolean> {
  try {
    return await hit(`chat-${p}-incoming`, await clientIp(), 240, 60_000);
  } catch {
    return true;
  }
}

// ── Outbound HTTP ────────────────────────────────────────────────────────────

export const TIMEOUT_MS = 10_000;
const MAX_RETRY_WAIT_MS = 8_000;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function retryAfterMs(res: Response): number {
  const h = res.headers.get("retry-after");
  if (!h) return 1_000;
  const secs = Number(h);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : 1_000;
}

/**
 * fetch with a timeout and one retry on 429 / 5xx (honouring Retry-After up to
 * 8 s; longer waits are not retried). Redirects are not followed.
 */
export async function fetchWithRetry(url: string, init: RequestInit, opts?: { timeoutMs?: number }): Promise<Response> {
  const once = () => fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(opts?.timeoutMs ?? TIMEOUT_MS) });
  const res = await once();
  if (res.status !== 429 && res.status < 500) return res;
  const wait = retryAfterMs(res);
  if (wait > MAX_RETRY_WAIT_MS) return res;
  await res.body?.cancel().catch(() => {});
  await new Promise((r) => setTimeout(r, wait));
  return once();
}

/** Short, admin-safe description of a failed call (no bodies, no tokens). */
export function describeFailure(err: unknown): string {
  if (err instanceof HttpError) return err.message;
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") return "The request timed out.";
    return err.message.slice(0, 200);
  }
  return "Unknown error.";
}

/** Reads a provider's JSON error message (bounded), for admin-facing errors only. */
export async function errorText(res: Response): Promise<string> {
  try {
    const text = (await res.text()).slice(0, 2000);
    const j = JSON.parse(text) as { error?: unknown; error_description?: unknown; message?: unknown };
    const e = j.error as { message?: unknown } | string | undefined;
    const msg =
      (typeof j.error_description === "string" && j.error_description) ||
      (typeof e === "object" && e && typeof e.message === "string" && e.message) ||
      (typeof e === "string" && e) ||
      (typeof j.message === "string" && j.message) ||
      "";
    return msg.split("\n")[0].replace(/\s+/g, " ").slice(0, 160);
  } catch {
    return "";
  }
}

// ── Access-token cache ───────────────────────────────────────────────────────

type CachedToken = { token: string; expiresAt: number };
const tg = globalThis as unknown as {
  __trackerChatTokens?: Map<string, CachedToken>;
  __trackerChatTokenFlights?: Map<string, Promise<CachedToken>>;
};
const tokens = (tg.__trackerChatTokens ??= new Map());
const flights = (tg.__trackerChatTokenFlights ??= new Map());

/** Returns a cached token until 5 minutes before it expires; concurrent callers share one request. */
export async function cachedToken(key: string, fetcher: () => Promise<{ token: string; expiresIn: number }>): Promise<string> {
  const c = tokens.get(key);
  if (c && c.expiresAt - 5 * 60_000 > Date.now()) return c.token;
  let flight = flights.get(key);
  if (!flight) {
    flight = fetcher()
      .then((t) => {
        const v = { token: t.token, expiresAt: Date.now() + Math.max(60, Math.min(t.expiresIn, 24 * 3600)) * 1000 };
        tokens.set(key, v);
        return v;
      })
      .finally(() => flights.delete(key));
    flights.set(key, flight);
  }
  return (await flight).token;
}

/** Forgets cached tokens whose key starts with `prefix` (after config changes or a 401). */
export function dropTokens(prefix: string) {
  for (const k of tokens.keys()) if (k.startsWith(prefix)) tokens.delete(k);
}

// ── Signing keys (JWKS) ──────────────────────────────────────────────────────

type JwksEntry = { at: number; keys: JWK[] };
const kg = globalThis as unknown as { __trackerChatJwks?: Map<string, JwksEntry>; __trackerChatJwksTried?: Map<string, number> };
const jwksCache: Map<string, JwksEntry> = (kg.__trackerChatJwks ??= new Map());
const jwksTried: Map<string, number> = (kg.__trackerChatJwksTried ??= new Map());
const JWKS_TTL = 6 * 3600_000;

async function fetchJwks(url: string): Promise<JWK[]> {
  const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!res.ok) throw new HttpError(res.status, `Signing keys could not be loaded (HTTP ${res.status}).`);
  const j = (await res.json()) as { keys?: unknown };
  if (!Array.isArray(j.keys)) throw new Error("Signing keys document is malformed.");
  const keys = (j.keys as JWK[]).filter((k) => k && typeof k === "object" && typeof k.kid === "string" && k.kty === "RSA");
  jwksCache.set(url, { at: Date.now(), keys });
  return keys;
}

/**
 * Finds the signing key `kid` in the JWKS at `url` (cached 6 h; an unknown kid
 * refetches at most every 30 s, for key rollover). Returns the JWK too, so
 * callers can check Bot Framework endorsements.
 */
export async function findSigningKey(url: string, header: JWTHeaderParameters): Promise<{ jwk: JWK; key: CryptoKey | Uint8Array }> {
  if (header.alg !== "RS256") throw new Error("unsupported alg");
  const kid = header.kid;
  if (!kid) throw new Error("missing kid");
  let entry = jwksCache.get(url);
  let jwk = entry && Date.now() - entry.at < JWKS_TTL ? entry.keys.find((k) => k.kid === kid) : undefined;
  if (!jwk) {
    const tried = jwksTried.get(url) ?? 0;
    if (!entry || Date.now() - entry.at >= JWKS_TTL || Date.now() - tried > 30_000) {
      jwksTried.set(url, Date.now());
      await fetchJwks(url);
      entry = jwksCache.get(url);
      jwk = entry?.keys.find((k) => k.kid === kid);
    }
  }
  if (!jwk) throw new Error("unknown signing key");
  const { alg: _alg, use: _use, key_ops: _ops, ...bare } = jwk;
  void _alg;
  void _use;
  void _ops;
  return { jwk, key: await importJWK(bare, "RS256") };
}

// ── Validation ───────────────────────────────────────────────────────────────

/** Dev-only base URL (http(s), no credentials, no query). Returns normalised value or an error. */
export function parseDevBase(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const v = raw.trim();
  if (!v) return { ok: true, value: "" };
  if (!devOverrideAllowed()) return { ok: false, error: "The test server override is only available in development." };
  try {
    const u = new URL(v);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.search || u.hash) throw new Error();
    return { ok: true, value: u.toString().replace(/\/$/, "") };
  } catch {
    return { ok: false, error: "The test server override must be a plain http(s) URL." };
  }
}

export const isLoopbackUrl = (u: URL) => u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
