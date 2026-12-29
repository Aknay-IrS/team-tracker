import "server-only";
import { createHash, createPrivateKey, createPublicKey, randomUUID, sign, type KeyObject } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { FREE_PLAN, LICENSE_PUBLIC_KEY, TOKEN_PREFIX, parseLicence, type LicencePayload } from "./license";

/*
 * Licence issuing (the product owner's own install only).
 *
 * Exists only where LICENSE_SIGNING_KEY (Ed25519 private key: PEM, or base64 of
 * the PEM / PKCS#8 DER) is set, and only for an admin whose email is listed in
 * LICENSE_ISSUER_EMAILS (comma-separated, case-insensitive). Client installs
 * never have the key, so for them the page and actions 404. The key is never
 * stored in the database or sent to a browser.
 *
 * Development only (NODE_ENV !== "production"): when neither env var is set,
 * ./.data/license-issuer.dev.json { "keyFile": "/abs/path.pem", "emails": "a@b" }
 * may stand in for them. Production never reads that file.
 */

export type IssuerEnv = Partial<Record<"LICENSE_SIGNING_KEY" | "LICENSE_ISSUER_EMAILS" | "NODE_ENV", string>>;

const DEV_FILE = "./.data/license-issuer.dev.json";

function devOverride(): IssuerEnv {
  try {
    if (!existsSync(DEV_FILE)) return {};
    const cfg = JSON.parse(readFileSync(DEV_FILE, "utf8")) as { keyFile?: string; emails?: string };
    if (!cfg.keyFile || !cfg.emails) return {};
    return { LICENSE_SIGNING_KEY: readFileSync(cfg.keyFile, "utf8"), LICENSE_ISSUER_EMAILS: cfg.emails };
  } catch {
    return {};
  }
}

/** Effective issuer settings: the environment, or (development only) the dev file. */
export function issuerEnv(env: IssuerEnv = process.env, readDev: () => IssuerEnv = devOverride): IssuerEnv {
  if (env.LICENSE_SIGNING_KEY || env.LICENSE_ISSUER_EMAILS) return env;
  if (env.NODE_ENV === "production") return env;
  return { ...env, ...readDev() };
}

/** Parses the signing key; null when missing, malformed or not Ed25519. */
export function parseSigningKey(raw: string | undefined): KeyObject | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  try {
    let key: KeyObject;
    if (value.startsWith("-----BEGIN")) key = createPrivateKey(value.replace(/\\n/g, "\n"));
    else {
      const buf = Buffer.from(value, "base64");
      const text = buf.toString("utf8");
      key = text.startsWith("-----BEGIN") ? createPrivateKey(text) : createPrivateKey({ key: buf, format: "der", type: "pkcs8" });
    }
    return key.asymmetricKeyType === "ed25519" ? key : null;
  } catch {
    return null;
  }
}

export const issuerEmails = (env: IssuerEnv) =>
  (env.LICENSE_ISSUER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

/**
 * The product owner's account: SHA-256 of its email (lower case). Built into the
 * code so that no setting can make anyone else an issuer.
 */
const OWNER_EMAIL_SHA256 = "c0ac67454ed65175d97b2ac51c8c3c447041c5930c41ef46607579bd582ef85a";
const isOwner = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex") === OWNER_EMAIL_SHA256;

/**
 * False in self-hosted (Docker) builds, fixed when the code is built (next.config.ts),
 * so no setting on a client's server can turn issuing on.
 */
const ISSUING_BUILT_IN = process.env.TT_LICENCE_ISSUING === "on";

/**
 * The gate, all of: an issuing build; the owner's own admin account (built in) and
 * listed in LICENSE_ISSUER_EMAILS; and LICENSE_SIGNING_KEY is the owner's real key
 * (it matches the public key every install checks licences against).
 */
export function isLicenceIssuer(user: { role: string; email: string } | null | undefined, env: IssuerEnv = issuerEnv()): boolean {
  if (!ISSUING_BUILT_IN) return false;
  if (!user || user.role !== "admin" || !isOwner(user.email)) return false;
  const emails = issuerEmails(env);
  if (!emails.length || !emails.includes(user.email.trim().toLowerCase())) return false;
  const key = parseSigningKey(env.LICENSE_SIGNING_KEY);
  return key !== null && keyMatchesEmbedded(key);
}

/** True when the signing key belongs to the public key embedded in lib/license.ts. */
export function keyMatchesEmbedded(key: KeyObject): boolean {
  const pub = createPublicKey(key).export({ type: "spki", format: "der" }).toString("base64");
  return pub === LICENSE_PUBLIC_KEY;
}

export type IssueInput = {
  licensee: string;
  plan: string;
  seats: number | null;
  /** YYYY-MM-DD, or null = never (free plan only). */
  expiresAt: string | null;
  domains: string[];
  notes: string;
  /** Lifetime free licence: forces plan free, no expiry, unlimited seats, perpetual. */
  lifetime?: boolean;
};

const DOMAIN = /^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;

/** Validates the form and builds the payload. Same rules as scripts/license/issue.mjs. */
export function buildPayload(
  input: IssueInput,
  now = new Date(),
  id = `L-${randomUUID().slice(0, 8).toUpperCase()}`,
): { ok: true; payload: LicencePayload } | { ok: false; error: string } {
  if (input.lifetime) input = { ...input, plan: FREE_PLAN, seats: 0, expiresAt: null };
  const licensee = input.licensee.trim();
  if (!licensee) return { ok: false, error: "Enter the client's company name." };
  if (licensee.length > 200) return { ok: false, error: "The company name is too long." };
  const plan = input.plan.trim().toLowerCase();
  if (!/^[a-z0-9-]{1,40}$/.test(plan)) return { ok: false, error: "Choose a plan." };
  const free = plan === FREE_PLAN;
  const seats = input.seats ?? (free ? 0 : null);
  if (seats === null) return { ok: false, error: "Enter the number of seats (0 = unlimited)." };
  if (!Number.isInteger(seats) || seats < 0 || seats > 1_000_000) return { ok: false, error: "Seats must be a whole number, 0 for unlimited." };
  let expiresAt: string | null = null;
  if (input.expiresAt) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expiresAt) || Number.isNaN(Date.parse(input.expiresAt))) {
      return { ok: false, error: "Enter the expiry as a date." };
    }
    if (input.expiresAt < now.toISOString().slice(0, 10)) return { ok: false, error: "The expiry date is in the past." };
    expiresAt = input.expiresAt;
  } else if (!free) {
    return { ok: false, error: "Paid licences need an expiry date. Only free licences can never expire." };
  }
  const domains = [...new Set(input.domains.map((d) => d.trim().toLowerCase().replace(/\.$/, "")).filter(Boolean))];
  if (domains.length > 20) return { ok: false, error: "Enter at most 20 domains." };
  const bad = domains.find((d) => d.length > 253 || !DOMAIN.test(d));
  if (bad) return { ok: false, error: `"${bad.slice(0, 60)}" isn't a valid host name (e.g. tracker.acme.com).` };
  const notes = input.notes.trim();
  if (notes.length > 500) return { ok: false, error: "Notes are too long (500 characters at most)." };
  return {
    ok: true,
    payload: {
      v: 1,
      id,
      licensee,
      ...(domains.length ? { domains } : {}),
      seats,
      plan,
      issuedAt: now.toISOString().slice(0, 10),
      expiresAt,
      ...(input.lifetime ? { perpetual: true } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

export function signLicence(payload: LicencePayload, key: KeyObject): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = sign(null, Buffer.from(`${TOKEN_PREFIX}.${body}`), key).toString("base64url");
  return `${TOKEN_PREFIX}.${body}.${sig}`;
}

/** Signs and checks the result verifies against the signing key's own public key. */
export function issueToken(payload: LicencePayload, key: KeyObject): string {
  const token = signLicence(payload, key);
  const pub = createPublicKey(key).export({ type: "spki", format: "der" }).toString("base64");
  const check = parseLicence(token, [pub]);
  if (!check.ok) throw new Error("issued licence failed self-check");
  return token;
}

// ── Register (encrypted JSON in app_settings) ─────────────────────────────────

export const REGISTER_KEY = "licenceRegister";
const REGISTER_CTX = `setting:${REGISTER_KEY}`;

export type RegisterEntry = {
  id: string;
  licensee: string;
  plan: string;
  seats: number;
  domains: string[];
  notes: string;
  issuedAt: string;
  expiresAt: string | null;
  perpetual?: boolean;
  /** When it was issued (ISO timestamp) and by which admin (user id). */
  createdAt: string;
  issuedBy: string;
  token: string;
};

async function deps() {
  const [{ db, schema }, { eq }, crypto] = await Promise.all([import("./db"), import("drizzle-orm"), import("./crypto")]);
  return { db, schema, eq, ...crypto };
}

export async function loadRegister(): Promise<RegisterEntry[]> {
  const { db, schema, eq, decrypt } = await deps();
  const [row] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, REGISTER_KEY)).limit(1);
  if (!row) return [];
  try {
    const list = JSON.parse(decrypt(row.value, REGISTER_CTX)) as RegisterEntry[];
    return Array.isArray(list) ? list : [];
  } catch (err) {
    console.error("[licence-issuer] register could not be decrypted:", err instanceof Error ? err.message : err);
    throw new Error("The licence register could not be read. Was DATA_ENCRYPTION_KEY changed?");
  }
}

export async function appendToRegister(entry: RegisterEntry): Promise<void> {
  const { db, schema, encrypt } = await deps();
  const list = await loadRegister();
  list.unshift(entry);
  const value = encrypt(JSON.stringify(list), REGISTER_CTX);
  await db
    .insert(schema.appSettings)
    .values({ key: REGISTER_KEY, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
}
