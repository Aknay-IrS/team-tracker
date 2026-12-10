// Applies pending migrations before `next build`:
//  1. the bootstrap database in DATABASE_URL (Neon), then
//  2. the admin-configured external PostgreSQL, if one is set
//     (app_settings.externalDatabaseUrl, decrypted with DATA_ENCRYPTION_KEY).
// Skipped when DATABASE_URL is not set (local dev uses PGlite, migrated on boot
// together with any external database, see instrumentation.ts).
import { createDecipheriv } from "node:crypto";
import { isIP } from "node:net";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("[migrate] DATABASE_URL not set; skipping (PGlite is migrated on boot).");
  process.exit(0);
}

const sql = neon(url);
await migrate(drizzle({ client: sql }), { migrationsFolder: "./drizzle" });
console.log("[migrate] Neon schema is up to date.");

// ── External database (bring-your-own PostgreSQL) ────────────────────────────
const KEY = "externalDatabaseUrl";
const rows = await sql.query("select value from app_settings where key = $1", [KEY]);
const stored = rows[0]?.value;
if (!stored) {
  console.log("[migrate] No external database configured.");
  process.exit(0);
}

/** Same format as lib/crypto.ts: "enc:v1:" + base64url(iv(12) | ciphertext | tag(16)), context as AAD. */
function decrypt(value, context) {
  const PREFIX = "enc:v1:";
  if (!value.startsWith(PREFIX)) return value;
  const keyB64 = process.env.DATA_ENCRYPTION_KEY;
  if (!keyB64) throw new Error("DATA_ENCRYPTION_KEY is not set.");
  const key = Buffer.from(keyB64, "base64");
  if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded.");
  const raw = Buffer.from(value.slice(PREFIX.length), "base64url");
  const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString("utf8");
}

let target;
try {
  const u = new URL(decrypt(stored, `setting:${KEY}`));
  const tls = u.searchParams.get("sslmode") ?? "verify-full";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  target = {
    host,
    port: u.port ? Number(u.port) : 5432,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.slice(1)),
    ssl: tls === "disable" ? false : { rejectUnauthorized: tls === "verify-full", minVersion: "TLSv1.2", ...(isIP(host) ? {} : { servername: host }) },
  };
} catch (err) {
  console.error("[migrate] The external database pointer could not be decrypted (is DATA_ENCRYPTION_KEY the same as the app's?):", err.message);
  process.exit(1);
}

const pg = (await import("pg")).default;
const { drizzle: drizzlePg } = await import("drizzle-orm/node-postgres");
const { migrate: migratePg } = await import("drizzle-orm/node-postgres/migrator");
const client = new pg.Client({
  ...target,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 300_000,
  query_timeout: 305_000,
  application_name: "team-tracker-migrate",
});
try {
  await client.connect();
  await migratePg(drizzlePg({ client }), { migrationsFolder: "./drizzle" });
  console.log(`[migrate] External database at ${target.host} is up to date.`);
} catch (err) {
  console.error(`[migrate] Migrating the external database at ${target.host} failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
