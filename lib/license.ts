import "server-only";
import { createPublicKey, verify as edVerify, type KeyObject } from "node:crypto";

/*
 * Offline licence keys for self-hosted installs.
 *
 * Token: TTL1.<base64url(JSON payload)>.<base64url(Ed25519 signature over the
 * payload segment)>. Signed by the product owner with scripts/license/issue.mjs;
 * verified here against the embedded public key. Nothing is sent anywhere.
 *
 * The app ALWAYS keeps working, whatever the licence says: a missing, expired
 * or invalid licence only shows admins a notice. The single restriction is that
 * a verified licence's seat limit blocks adding NEW people (canAddUser()).
 *
 * GUARANTEE — NO REVOCATION, BY DESIGN (keep it this way):
 *  - Verification is purely local: an Ed25519 signature check against the
 *    public key below, plus the token's own dates/seats/domains and this
 *    server's APP_URL host and user count. No network call, ever.
 *  - There is no revocation list, no remote check and no phone-home of the
 *    licence. The optional update check (fetchUpdateInfo) only compares version
 *    numbers; it never reads, sends or changes licence status, and no job does.
 *  - So a genuine licence with no expiry (e.g. a lifetime free licence,
 *    `perpetual: true`) can only stop being valid if someone edits this code.
 *  - Without a domain lock, moving to another server or domain needs no new key.
 *
 * The first half of this file is pure (no database) so it can be unit-tested;
 * the server half loads its dependencies lazily.
 */

/** The product owner's licence-signing public key (Ed25519, SPKI DER, base64). */
export const LICENSE_PUBLIC_KEY = "MCowBQYDK2VwAyEAcBnub6+hQHur7d5f1MwfTM1mL+9Y4tiQ+wTtfscpw+U=";

export const TOKEN_PREFIX = "TTL1";
export const EXPIRING_DAYS = 30;
const MAX_TOKEN = 4096;
const DAY = 86_400_000;

export type LicencePayload = {
  v: 1;
  id: string;
  licensee: string;
  domains?: string[];
  /** Max active (non-disabled) users; 0 = unlimited. */
  seats: number;
  /** "standard", "free", … A free licence is a full licence granted at no cost. */
  plan: string;
  issuedAt: string;
  /** ISO date. null = never expires, allowed only for the free plan. */
  expiresAt: string | null;
  /** Lifetime licence: free, never expires, cannot be revoked (there is no revocation at all). */
  perpetual?: boolean;
  notes?: string;
};

export const FREE_PLAN = "free";
export const isFreePlan = (l: Pick<LicencePayload, "plan"> | null | undefined) => l?.plan === FREE_PLAN;

export type LicenceStatus = "none" | "valid" | "expiring" | "expired" | "invalid" | "over_seats";

export type LicenceState = {
  status: LicenceStatus;
  /** Verified payload (absent for none / invalid). */
  licence: LicencePayload | null;
  /** Why the licence is invalid. */
  error: string | null;
  /** Whole days until expiry (negative once expired). */
  daysLeft: number | null;
  seatsUsed: number;
  /** True when the signature checks out but APP_URL's host isn't listed. */
  domainMismatch: boolean;
  host: string;
};

// ── Encoding ──────────────────────────────────────────────────────────────────


let defaultKey: KeyObject | undefined;
function keyFrom(spkiB64: string): KeyObject {
  return createPublicKey({ key: Buffer.from(spkiB64, "base64"), format: "der", type: "spki" });
}
function publicKeys(extra?: string[]): KeyObject[] {
  if (extra) return extra.map(keyFrom);
  return [(defaultKey ??= keyFrom(LICENSE_PUBLIC_KEY))];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/;

function validPayload(p: unknown): p is LicencePayload {
  if (!p || typeof p !== "object") return false;
  const o = p as Record<string, unknown>;
  const str = (v: unknown, max: number) => typeof v === "string" && v.length > 0 && v.length <= max;
  return (
    o.v === 1 &&
    str(o.id, 100) &&
    str(o.licensee, 200) &&
    str(o.plan, 40) &&
    typeof o.seats === "number" &&
    Number.isInteger(o.seats) &&
    o.seats >= 0 &&
    o.seats <= 1_000_000 &&
    typeof o.issuedAt === "string" &&
    ISO_DATE.test(o.issuedAt) &&
    ((o.expiresAt === null && o.plan === FREE_PLAN) ||
      (typeof o.expiresAt === "string" && ISO_DATE.test(o.expiresAt) && !Number.isNaN(Date.parse(o.expiresAt)))) &&
    (o.perpetual === undefined || o.perpetual === false || (o.perpetual === true && o.plan === FREE_PLAN && o.expiresAt === null)) &&
    (o.notes === undefined || (typeof o.notes === "string" && o.notes.length <= 500)) &&
    (o.domains === undefined ||
      (Array.isArray(o.domains) && o.domains.length <= 50 && o.domains.every((d) => str(d, 253))))
  );
}

/** Removes whitespace/line breaks people pick up when copying from email. */
export const normaliseToken = (raw: string) => String(raw ?? "").replace(/\s+/g, "");

export type ParseResult = { ok: true; licence: LicencePayload } | { ok: false; error: string };

/** Checks format and signature only (not expiry, domain or seats). */
export function parseLicence(raw: string, keys?: string[]): ParseResult {
  const token = normaliseToken(raw);
  if (!token) return { ok: false, error: "Paste a licence key." };
  if (token.length > MAX_TOKEN) return { ok: false, error: "That licence key is too long." };
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX || !parts[1] || !parts[2]) {
    return { ok: false, error: "That doesn't look like a Team Tracker licence key. It should start with TTL1." };
  }
  const [, body, sig] = parts;
  let ok = false;
  try {
    const signature = Buffer.from(sig, "base64url");
    const data = Buffer.from(`${TOKEN_PREFIX}.${body}`);
    ok = publicKeys(keys).some((k) => edVerify(null, data, k, signature));
  } catch {
    ok = false;
  }
  if (!ok) return { ok: false, error: "This licence key isn't genuine or was changed after it was issued." };
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, error: "This licence key is damaged." };
  }
  if (!validPayload(payload)) return { ok: false, error: "This licence key is from a newer or unknown format, or is missing its expiry date." };
  return { ok: true, licence: payload };
}

/** Hostname match: exact, or "*.example.com" for any subdomain. Case-insensitive. */
export function hostAllowed(host: string, domains: string[] | undefined): boolean {
  if (!domains || domains.length === 0) return true;
  const h = host.toLowerCase().replace(/\.$/, "");
  return domains.some((d) => {
    const dom = d.toLowerCase().replace(/\.$/, "");
    if (dom.startsWith("*.")) return h.endsWith(dom.slice(1)) && h.length > dom.length - 1;
    return h === dom;
  });
}

/** End of the expiry day (UTC) for a date-only value, else the exact instant. */
export function expiryInstant(expiresAt: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(expiresAt) ? Date.parse(`${expiresAt}T23:59:59.999Z`) : Date.parse(expiresAt);
}

export type EvaluateInput = {
  token: string | null | undefined;
  host: string;
  activeUsers: number;
  now?: Date;
  /** Override the embedded public key (tests only). */
  keys?: string[];
};

/** Licence status. Precedence: invalid > expired > over_seats > expiring > valid. */
export function evaluateLicence({ token, host, activeUsers, now = new Date(), keys }: EvaluateInput): LicenceState {
  const base = { licence: null, error: null, daysLeft: null, seatsUsed: activeUsers, domainMismatch: false, host };
  if (!token || !normaliseToken(token)) return { ...base, status: "none" };
  const parsed = parseLicence(token, keys);
  if (!parsed.ok) return { ...base, status: "invalid", error: parsed.error };
  const licence = parsed.licence;
  const msLeft = licence.expiresAt === null ? Infinity : expiryInstant(licence.expiresAt) - now.getTime();
  const daysLeft = Number.isFinite(msLeft) ? Math.ceil(msLeft / DAY) : null;
  const withLicence = { ...base, licence, daysLeft };
  if (!hostAllowed(host, licence.domains)) {
    return {
      ...withLicence,
      status: "invalid",
      domainMismatch: true,
      error: `This licence is for ${licence.domains!.join(", ")}, but this copy runs at ${host}.`,
    };
  }
  if (msLeft < 0) return { ...withLicence, status: "expired" };
  if (licence.seats > 0 && activeUsers > licence.seats) return { ...withLicence, status: "over_seats" };
  if (daysLeft !== null && daysLeft <= EXPIRING_DAYS) return { ...withLicence, status: "expiring" };
  return { ...withLicence, status: "valid" };
}

/**
 * Seat check for adding ONE more person. Blocks only when a genuine licence for
 * this host is installed and its seat limit is already reached. A missing,
 * invalid or expired-and-unrenewed licence never blocks anything.
 */
export function seatCheck(state: Pick<LicenceState, "licence" | "seatsUsed" | "domainMismatch">):
  | { ok: true }
  | { ok: false; error: string } {
  const l = state.licence;
  if (!l || state.domainMismatch || l.seats === 0) return { ok: true };
  if (state.seatsUsed + 1 <= l.seats) return { ok: true };
  return {
    ok: false,
    error: `Your licence covers ${l.seats} ${l.seats === 1 ? "person" : "people"} and all seats are in use. Disable an account that's no longer needed, or ask your supplier for more seats.`,
  };
}

/** Public, safe-to-display subset of a licence. */
export function licenceSummary(l: LicencePayload) {
  return {
    id: l.id,
    licensee: l.licensee,
    plan: l.plan,
    free: isFreePlan(l),
    perpetual: l.perpetual === true,
    seats: l.seats,
    domains: l.domains ?? [],
    issuedAt: l.issuedAt,
    expiresAt: l.expiresAt,
  };
}
export type LicenceSummary = ReturnType<typeof licenceSummary>;

// ── Versions and the update check (pure) ─────────────────────────────────────

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(v: string) {
  const m = SEMVER.exec(String(v ?? "").trim());
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ?? "" };
}

/** -1, 0, 1 like a comparator; null when either side isn't semver. Pre-releases sort before their release. */
export function compareSemver(a: string, b: string): -1 | 0 | 1 | null {
  const x = parseSemver(a);
  const y = parseSemver(b);
  if (!x || !y) return null;
  for (const k of ["major", "minor", "patch"] as const) {
    if (x[k] !== y[k]) return x[k] > y[k] ? 1 : -1;
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  const xp = x.pre.split(".");
  const yp = y.pre.split(".");
  for (let i = 0; i < Math.max(xp.length, yp.length); i++) {
    if (xp[i] === undefined) return -1;
    if (yp[i] === undefined) return 1;
    const xn = /^\d+$/.test(xp[i]);
    const yn = /^\d+$/.test(yp[i]);
    if (xn && yn && +xp[i] !== +yp[i]) return +xp[i] > +yp[i] ? 1 : -1;
    if (xn !== yn) return xn ? -1 : 1;
    if (xp[i] !== yp[i]) return xp[i] > yp[i] ? 1 : -1;
  }
  return 0;
}

export const DEFAULT_UPDATE_URL = "https://teamtracker.wehelpdevs.com/api/version";
export const UPDATE_USER_AGENT = "TeamTracker-UpdateCheck";

export type UpdateInfo = {
  checkedAt: string;
  current: string;
  latest: string | null;
  newer: boolean;
  notesUrl: string | null;
  releasedAt: string | null;
  error: string | null;
};

/** The update URL from UPDATE_CHECK_URL, or an error. HTTPS only, except loopback (for local testing). */
export function updateUrl(raw = process.env.UPDATE_CHECK_URL): { ok: true; url: string } | { ok: false; error: string } {
  const value = (raw ?? "").trim() || DEFAULT_UPDATE_URL;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return { ok: false, error: "UPDATE_CHECK_URL isn't a valid URL." };
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) {
    return { ok: false, error: "UPDATE_CHECK_URL must use https." };
  }
  if (u.username || u.password) return { ok: false, error: "UPDATE_CHECK_URL must not contain credentials." };
  return { ok: true, url: u.toString() };
}

const safeHttpUrl = (v: unknown): string | null => {
  if (typeof v !== "string" || v.length > 500) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
};

/**
 * One plain GET to the update URL: no cookies, no identifiers, no counts, a
 * generic User-Agent. Never throws.
 */
export async function fetchUpdateInfo(
  current: string,
  opts: { url?: string; fetchImpl?: typeof fetch; now?: Date; timeoutMs?: number } = {},
): Promise<UpdateInfo> {
  const now = opts.now ?? new Date();
  const out: UpdateInfo = { checkedAt: now.toISOString(), current, latest: null, newer: false, notesUrl: null, releasedAt: null, error: null };
  const target = opts.url ? { ok: true as const, url: opts.url } : updateUrl();
  if (!target.ok) return { ...out, error: target.error };
  try {
    const res = await (opts.fetchImpl ?? fetch)(target.url, {
      method: "GET",
      headers: { "User-Agent": UPDATE_USER_AGENT, Accept: "application/json" },
      redirect: "follow",
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
    });
    if (!res.ok) return { ...out, error: `The update server answered ${res.status}.` };
    const text = await res.text();
    if (text.length > 16_384) return { ...out, error: "The update server's answer was too large." };
    const body = JSON.parse(text) as Record<string, unknown>;
    const latest = typeof body.version === "string" ? body.version.trim() : "";
    const cmp = compareSemver(latest, current);
    if (cmp === null) return { ...out, error: "The update server's answer had no valid version." };
    const releasedAt = typeof body.releasedAt === "string" && !Number.isNaN(Date.parse(body.releasedAt)) ? body.releasedAt : null;
    return { ...out, latest, newer: cmp > 0, notesUrl: safeHttpUrl(body.notesUrl), releasedAt };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return { ...out, error: name === "TimeoutError" ? "The update server didn't answer in time." : "Couldn't reach the update server." };
  }
}

/** Rough bucket for a count, so diagnostics don't reveal exact sizes. */
export function countRange(n: number): string {
  if (n <= 0) return "0";
  const edges = [1, 10, 50, 100, 500, 1000, 5000, 10000, 50000, 100000];
  for (let i = 0; i < edges.length - 1; i++) if (n < edges[i + 1]) return `${edges[i]}-${edges[i + 1] - 1}`;
  return `${edges[edges.length - 1]}+`;
}

// ── Server: stored licence, cached status, seat guard ────────────────────────

export const SETTING_KEYS = {
  token: "licenceToken",
  updateCheck: "updateCheckEnabled",
  update: "updateCheckResult",
} as const;

async function server() {
  const [{ db, schema }, drizzle, env] = await Promise.all([import("./db"), import("drizzle-orm"), import("./env")]);
  return { db, schema, ...drizzle, appUrl: env.appUrl };
}

export function appHost(url?: string): string {
  try {
    return new URL(url ?? process.env.APP_URL ?? "http://localhost:3000").hostname.toLowerCase();
  } catch {
    return "localhost";
  }
}

async function readSetting(key: string): Promise<string | null> {
  const { db, schema, eq } = await server();
  const [row] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, key)).limit(1);
  return row?.value ?? null;
}

export async function writeSetting(key: string, value: string | null) {
  const { db, schema, eq } = await server();
  if (value === null) {
    await db.delete(schema.appSettings).where(eq(schema.appSettings.key, key));
    invalidateLicenceCache();
    return;
  }
  await db
    .insert(schema.appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
  invalidateLicenceCache();
}

/** People who hold a seat: every account that isn't disabled (invited ones included). */
export async function countActiveUsers(): Promise<number> {
  const { db, schema, eq, count } = await server();
  const [{ n }] = await db.select({ n: count() }).from(schema.users).where(eq(schema.users.status, "active"));
  return n;
}

export const getStoredToken = () => readSetting(SETTING_KEYS.token);

/** Fresh licence status (database read, no cache). */
export async function loadLicenceState(): Promise<LicenceState> {
  const { appUrl } = await server();
  const [token, activeUsers] = await Promise.all([getStoredToken(), countActiveUsers()]);
  return evaluateLicence({ token, host: appHost(appUrl()), activeUsers });
}

export type LicenceNoticeData = { state: LicenceState; update: UpdateInfo | null; updateCheckEnabled: boolean };

type Cache = { at: number; value: LicenceNoticeData };
const g = globalThis as unknown as { __trackerLicence?: Cache };
const CACHE_MS = 60_000;

export function invalidateLicenceCache() {
  g.__trackerLicence = undefined;
}

export async function getUpdateSettings(): Promise<{ enabled: boolean; last: UpdateInfo | null }> {
  const [enabled, raw] = await Promise.all([readSetting(SETTING_KEYS.updateCheck), readSetting(SETTING_KEYS.update)]);
  let last: UpdateInfo | null = null;
  try {
    last = raw ? (JSON.parse(raw) as UpdateInfo) : null;
  } catch {}
  return { enabled: enabled === "1", last };
}

/** Status for the admin banner, cached for a minute per instance. Never throws. */
export async function getLicenceNotice(): Promise<LicenceNoticeData | null> {
  const c = g.__trackerLicence;
  if (c && Date.now() - c.at < CACHE_MS) return c.value;
  try {
    const [state, upd] = await Promise.all([loadLicenceState(), getUpdateSettings()]);
    const { currentVersion } = await import("./version");
    // A stored result only counts while it's still newer than what's running.
    const update = upd.enabled && upd.last?.latest && compareSemver(upd.last.latest, currentVersion()) === 1 ? upd.last : null;
    const value = { state, update, updateCheckEnabled: upd.enabled };
    g.__trackerLicence = { at: Date.now(), value };
    return value;
  } catch (err) {
    console.error("[licence] status unavailable:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Guard for creating a NEW account (sign-up, admin invite). Never throws: if
 * the check itself fails, adding is allowed (never lock people out).
 */
export async function canAddUser(): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    return seatCheck(await loadLicenceState());
  } catch (err) {
    console.error("[licence] seat check failed; allowing:", err instanceof Error ? err.message : err);
    return { ok: true };
  }
}

/** Daily job: checks for a newer version, only when an admin switched it on. */
export async function runUpdateCheck(now: Date = new Date()): Promise<string> {
  const { enabled } = await getUpdateSettings();
  if (!enabled) return "off";
  const { currentVersion } = await import("./version");
  const info = await fetchUpdateInfo(currentVersion(), { now });
  await writeSetting(SETTING_KEYS.update, JSON.stringify(info));
  if (info.error) return `failed: ${info.error}`;
  return info.newer ? `${info.latest} available` : "up to date";
}
