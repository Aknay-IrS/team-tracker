// Applies pending database migrations.
//
//  - Vercel (Neon): runs before `next build` (package.json "build"):
//      1. the bootstrap database in DATABASE_URL (Neon HTTP driver), then
//      2. the admin-configured external PostgreSQL, if one is set
//         (app_settings.externalDatabaseUrl, decrypted with DATA_ENCRYPTION_KEY).
//  - Self-hosted (Docker): runs on every container start (scripts/docker-entrypoint.sh)
//    against a plain PostgreSQL in DATABASE_URL (node-postgres driver), holding a
//    PostgreSQL advisory lock so several replicas starting together migrate once.
//
// When DB_BACKUP_DIR is set and migrations are pending, a safety backup of the
// bootstrap database is taken first: `pg_dump` when it is on the PATH, else a
// JSON dump of every table. If a backup was requested and both methods fail,
// nothing is migrated and the script exits non-zero.
//
// Self-hosted starts also pass --verify-key: the app refuses to start with a
// DATA_ENCRYPTION_KEY other than the one the database was first used with
// (checked against an encrypted marker row in app_settings), and with a key
// generated just now (--new-key) for a database that already holds data.
//
// Skipped when DATABASE_URL is not set (local dev uses PGlite, migrated on boot
// together with any external database, see instrumentation.ts).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";
import pg from "pg";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("[migrate] DATABASE_URL not set; skipping (PGlite is migrated on boot).");
  process.exit(0);
}

const migrationsFolder = process.env.MIGRATIONS_DIR || "./drizzle";
const VERIFY_KEY = process.argv.includes("--verify-key");
const NEW_KEY = process.argv.includes("--new-key");
const log = (msg) => console.log(`[migrate] ${msg}`);
const fail = (msg) => {
  console.error(`[migrate] ERROR: ${msg}`);
  process.exit(1);
};

// ── Driver + TLS (same rules as lib/db/index.ts) ─────────────────────────────

function driverKind(raw) {
  const forced = process.env.DB_DRIVER?.trim().toLowerCase();
  if (forced === "pg" || forced === "neon") return forced;
  let host = "";
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    fail("DATABASE_URL is not a valid URL (postgresql://user:password@host:5432/database).");
  }
  return /(^|\.)neon\.(tech|build)$/.test(host) ? "neon" : "pg";
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", ""]);
function sslMode(u) {
  const env = process.env.DATABASE_SSL?.trim().toLowerCase();
  if (env === "verify" || env === "require" || env === "disable") return env;
  if (env) fail("DATABASE_SSL must be verify, require or disable.");
  const mode = u.searchParams.get("sslmode");
  if (mode === "disable") return "disable";
  if (["require", "prefer", "allow", "no-verify"].includes(mode)) return "require";
  if (mode === "verify-ca" || mode === "verify-full") return "verify";
  return LOCAL_HOSTS.has(u.hostname.replace(/^\[|\]$/g, "")) || u.searchParams.has("host") ? "disable" : "verify";
}

function pgConfig(raw) {
  const u = new URL(raw);
  const mode = sslMode(u);
  for (const k of ["sslmode", "ssl", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"]) u.searchParams.delete(k);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const ca = process.env.DATABASE_SSL_CA;
  return {
    mode,
    host,
    config: {
      connectionString: u.toString(),
      ssl:
        mode === "disable"
          ? false
          : {
              rejectUnauthorized: mode === "verify",
              minVersion: "TLSv1.2",
              ...(ca ? { ca: readFileSync(ca, "utf8") } : {}),
              ...(host && !isIP(host) ? { servername: host } : {}),
            },
      connectionTimeoutMillis: 15_000,
      statement_timeout: 0, // migrations and backups may legitimately take a while
      application_name: "team-tracker-migrate",
    },
  };
}

// ── Pending migrations ───────────────────────────────────────────────────────

function journal() {
  const file = path.join(migrationsFolder, "meta", "_journal.json");
  return JSON.parse(readFileSync(file, "utf8")).entries.map((e) => ({ tag: e.tag, when: e.when }));
}

/** `query(text, params)` → rows. Same rule as drizzle's migrator: newer than the last applied. */
async function pendingMigrations(query) {
  const all = journal();
  const [{ t }] = await query("select to_regclass('drizzle.__drizzle_migrations')::text as t");
  if (!t) return all.map((m) => m.tag);
  const [{ last }] = await query("select max(created_at)::text as last from drizzle.__drizzle_migrations");
  const lastMs = last ? Number(last) : -1;
  return all.filter((m) => m.when > lastMs).map((m) => m.tag);
}

// ── Safety backup ────────────────────────────────────────────────────────────

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").replace(/Z$/, "Z");
}

function onPath(cmd) {
  const r = spawnSync(cmd, ["--version"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** pg_dump in custom format (restore with pg_restore). Returns the file or throws. */
function pgDumpBackup(raw, dir, label) {
  const version = onPath("pg_dump");
  if (!version) throw new Error("pg_dump is not installed on this machine");
  const u = new URL(raw);
  const mode = sslMode(u);
  const file = path.join(dir, `team-tracker-${label}.dump`);
  const ca = process.env.DATABASE_SSL_CA;
  const env = {
    ...process.env,
    PGHOST: u.searchParams.get("host") || u.hostname.replace(/^\[|\]$/g, ""),
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")) || "postgres",
    PGSSLMODE: mode === "disable" ? "disable" : mode === "require" ? "require" : "verify-full",
    PGCONNECT_TIMEOUT: "15",
    PGAPPNAME: "team-tracker-backup",
  };
  if (mode === "verify") env.PGSSLROOTCERT = ca || "system";
  delete env.DATABASE_URL;
  const r = spawnSync("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--file=${file}`], {
    env,
    encoding: "utf8",
    timeout: 30 * 60_000,
  });
  if (r.status !== 0) {
    rmSync(file, { force: true });
    const why = (r.stderr || r.error?.message || `exit code ${r.status}`).trim().split("\n").slice(-2).join(" ");
    throw new Error(`pg_dump failed (${version}): ${why}`);
  }
  chmodSync(file, 0o600);
  return file;
}

/** One JSON file per table (rows as PostgreSQL's own JSON encoding). Returns the folder. */
async function jsonBackup(query, dir, label) {
  const out = path.join(dir, `team-tracker-${label}-json`);
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const tables = await query(`select table_schema as s, table_name as t from information_schema.tables
    where table_type = 'BASE TABLE' and table_schema in ('public', 'drizzle') order by 1, 2`);
  const summary = {};
  const q = (id) => `"${id.replace(/"/g, '""')}"`;
  for (const { s, t } of tables) {
    const columns = await query(
      `select column_name, data_type, is_nullable, column_default from information_schema.columns
       where table_schema = $1 and table_name = $2 order by ordinal_position`,
      [s, t],
    );
    const [{ data }] = await query(`select coalesce(json_agg(x), '[]')::text as data from ${q(s)}.${q(t)} x`);
    const file = path.join(out, `${s}.${t}.json`);
    writeFileSync(file, `{"schema":${JSON.stringify(s)},"table":${JSON.stringify(t)},"columns":${JSON.stringify(columns)},"rows":${data}}`, {
      mode: 0o600,
    });
    summary[`${s}.${t}`] = JSON.parse(data).length;
  }
  writeFileSync(path.join(out, "_summary.json"), JSON.stringify({ takenAt: new Date().toISOString(), tables: summary }, null, 1), {
    mode: 0o600,
  });
  return out;
}

/** Keeps the newest DB_BACKUP_KEEP (default 10) backups made by this script. */
function prune(dir) {
  const keep = Number(process.env.DB_BACKUP_KEEP) > 0 ? Number(process.env.DB_BACKUP_KEEP) : 10;
  const ours = readdirSync(dir)
    .filter((n) => n.startsWith("team-tracker-before-"))
    .map((n) => ({ n, t: statSync(path.join(dir, n)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const { n } of ours.slice(keep)) {
    rmSync(path.join(dir, n), { recursive: true, force: true });
    log(`removed old backup ${n}`);
  }
}

async function backupIfRequested(query, pending) {
  const dir = process.env.DB_BACKUP_DIR;
  if (!dir || !pending.length) return;
  if (pending.length === journal().length) {
    log("New, empty database: no backup needed before the first migration.");
    return;
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const label = `before-${pending[0]}-${stamp()}`;
  log(`Taking a safety backup before applying ${pending.length} migration(s) to ${dir} …`);
  try {
    const file = pgDumpBackup(url, dir, label);
    log(`Backup written with pg_dump: ${file}`);
  } catch (err) {
    log(`pg_dump backup not possible (${err.message}); falling back to a JSON dump.`);
    try {
      const folder = await jsonBackup(query, dir, label);
      log(`Backup written as JSON: ${folder}`);
    } catch (err2) {
      fail(`The safety backup failed (pg_dump: ${err.message}; JSON: ${err2.message}). Nothing was migrated. Fix the backup folder (DB_BACKUP_DIR=${dir}) or unset DB_BACKUP_DIR to skip backups.`);
    }
  }
  try {
    prune(dir);
  } catch (err) {
    log(`could not prune old backups: ${err.message}`);
  }
}

// ── Encryption key check (self-hosted) ───────────────────────────────────────

const KEY_CHECK = "encryptionKeyCheck";
const KEY_CHECK_CTX = `setting:${KEY_CHECK}`;
const KEY_CHECK_TEXT = "team-tracker-key-check";

function dataKey() {
  const keyB64 = process.env.DATA_ENCRYPTION_KEY;
  if (!keyB64) throw new Error("DATA_ENCRYPTION_KEY is not set.");
  const key = Buffer.from(keyB64, "base64");
  if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded.");
  return key;
}

function encrypt(text, context) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", dataKey(), iv);
  c.setAAD(Buffer.from(context));
  const ct = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return "enc:v1:" + Buffer.concat([iv, ct, c.getAuthTag()]).toString("base64url");
}

let keyVerified = false;
/** Before migrating (when the database already exists) and after. Never alters data except adding the marker. */
async function verifyKey(query) {
  if (keyVerified) return;
  const [{ t }] = await query("select to_regclass('public.app_settings')::text as t");
  if (!t) return; // brand-new database: checked after the first migration
  const read = async () => (await query("select value from app_settings where key = $1", [KEY_CHECK]))[0]?.value;
  let stored = await read();
  if (!stored) {
    const [{ n }] = await query("select count(*)::int as n from users");
    if (NEW_KEY && Number(n) > 0) {
      fail(
        "A new DATA_ENCRYPTION_KEY was just generated, but this database already has accounts and data encrypted with another key. " +
          "Restore your backed-up secrets file (or set DATA_ENCRYPTION_KEY in .env) and start again. Nothing was changed.",
      );
    }
    // First start: remember which key this database belongs to. If another
    // replica got there first, its marker is kept and checked below.
    await query("insert into app_settings (key, value) values ($1, $2) on conflict (key) do nothing", [KEY_CHECK, encrypt(KEY_CHECK_TEXT, KEY_CHECK_CTX)]);
    log("Recorded an encryption key check for this database.");
    stored = await read();
  }
  let ok = false;
  try {
    ok = decrypt(stored, KEY_CHECK_CTX) === KEY_CHECK_TEXT;
  } catch {}
  if (!ok) {
    fail(
      "DATA_ENCRYPTION_KEY is not the key this database was set up with, so its encrypted content can't be read. " +
        "Restore the original key (your backed-up secrets file or .env) and start again. Nothing was changed.",
    );
  }
  keyVerified = true;
  log("Encryption key matches this database.");
}

// ── Bootstrap database ───────────────────────────────────────────────────────

const kind = driverKind(url);
/** Rows of app_settings needed for the external-database step below. */
let readSetting;

if (kind === "neon") {
  const sql = neon(url);
  const query = (text, params) => sql.query(text, params);
  if (VERIFY_KEY) await verifyKey(query);
  const pending = await pendingMigrations(query);
  await backupIfRequested(query, pending);
  await migrate(drizzle({ client: sql }), { migrationsFolder });
  log(pending.length ? `Neon schema migrated: ${pending.join(", ")}.` : "Neon schema is up to date.");
  if (VERIFY_KEY) await verifyKey(query);
  readSetting = async (key) => (await sql.query("select value from app_settings where key = $1", [key]))[0]?.value;
} else {
  const { config, host, mode } = pgConfig(url);
  const client = new pg.Client(config);
  client.on("error", () => {});
  try {
    await client.connect();
  } catch (err) {
    fail(`Could not connect to PostgreSQL at ${host} (TLS: ${mode}): ${err.message || err.code || err}`);
  }
  const query = async (text, params) => (await client.query(text, params)).rows;
  const [{ num, ver }] = await query("select current_setting('server_version_num') as num, current_setting('server_version') as ver");
  if (Number(num) < 130000) fail(`PostgreSQL ${ver} is too old. Version 13 or newer is required.`);
  // One migrator at a time across replicas (released when the session ends).
  log(`Connected to PostgreSQL ${ver} at ${host} (TLS: ${mode}). Waiting for the migration lock …`);
  await query("select pg_advisory_lock(hashtext('team-tracker:migrate'))");
  try {
    if (VERIFY_KEY) await verifyKey(query);
    const pending = await pendingMigrations(query);
    await backupIfRequested(query, pending);
    if (pending.length) {
      // node-postgres migrator: all pending migrations in one transaction.
      await migratePg(drizzlePg({ client }), { migrationsFolder });
      log(`Applied ${pending.length} migration(s): ${pending.join(", ")}.`);
    } else {
      log("Database schema is up to date.");
    }
    if (VERIFY_KEY) await verifyKey(query);
    const rows = await query("select key, value from app_settings where key = $1", ["externalDatabaseUrl"]);
    const stored = rows[0]?.value;
    readSetting = async () => stored;
  } catch (err) {
    fail(`Migrating ${host} failed: ${err.message}`);
  } finally {
    await client.query("select pg_advisory_unlock(hashtext('team-tracker:migrate'))").catch(() => {});
    await client.end().catch(() => {});
  }
}

// ── External database (bring-your-own PostgreSQL) ────────────────────────────
const KEY = "externalDatabaseUrl";
const stored = await readSetting(KEY);
if (!stored) {
  log("No external database configured.");
  process.exit(0);
}

/** Same format as lib/crypto.ts: "enc:v1:" + base64url(iv(12) | ciphertext | tag(16)), context as AAD. */
function decrypt(value, context) {
  const PREFIX = "enc:v1:";
  if (!value.startsWith(PREFIX)) return value;
  const raw = Buffer.from(value.slice(PREFIX.length), "base64url");
  const d = createDecipheriv("aes-256-gcm", dataKey(), raw.subarray(0, 12));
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

const client = new pg.Client({
  ...target,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 300_000,
  query_timeout: 305_000,
  application_name: "team-tracker-migrate",
});
try {
  await client.connect();
  await migratePg(drizzlePg({ client }), { migrationsFolder });
  log(`External database at ${target.host} is up to date.`);
} catch (err) {
  console.error(`[migrate] Migrating the external database at ${target.host} failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
