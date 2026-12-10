import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { Client, Pool, type ClientConfig, type PoolConfig } from "pg";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { eq, inArray } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { PGlite } from "@electric-sql/pglite";
import { bootstrapDb, bootstrapPglite, schema, type DB } from "./index";
import { decrypt, encrypt } from "../crypto";
import { checkHostAllowed, hostSyntaxError } from "../mail/host-policy";

/*
 * Bring-your-own PostgreSQL.
 *
 * The *bootstrap* database (DATABASE_URL / Neon HTTP, or PGlite in dev) always
 * holds the pointer: app_settings.externalDatabaseUrl (encrypted) plus
 * app_settings.dbConfigVersion. When the pointer is set, `db` from ./index
 * routes every query to the external database through a node-postgres Pool.
 * Instances pick changes up through syncDbConfig() (30 s cache in globalThis).
 */

// ── Settings keys (bootstrap DB only; never copied between databases) ────────

export const DB_KEYS = {
  url: "externalDatabaseUrl",
  version: "dbConfigVersion",
  pending: "externalDatabasePendingUrl",
  wizard: "externalDatabaseWizard",
} as const;
export const BOOTSTRAP_ONLY_KEYS: string[] = Object.values(DB_KEYS);
const urlCtx = (key: string) => `setting:${key}`;

const SYNC_TTL_MS = 30_000;
export const MIN_SERVER_VERSION = 130000;

// ── URL parsing / validation ──────────────────────────────────────────────────

export type TlsMode = "verify-full" | "require" | "disable";
export type DbTarget = { host: string; port: number; user: string; password: string; database: string; tls: TlsMode };

export type ParseResult = { ok: true; target: DbTarget; url: string } | { ok: false; error: string };

/** Builds the canonical URL we store (only the parameters we understand). */
export function formatDatabaseUrl(t: DbTarget): string {
  const host = isIP(t.host) === 6 ? `[${t.host}]` : t.host;
  const auth = `${encodeURIComponent(t.user)}${t.password ? `:${encodeURIComponent(t.password)}` : ""}`;
  return `postgresql://${auth}@${host}:${t.port}/${encodeURIComponent(t.database)}?sslmode=${t.tls}`;
}

/**
 * Validates an admin-supplied URL. Only postgres:// and postgresql:// are
 * accepted; query parameters other than sslmode are ignored. `tls` (from the
 * UI) wins over the URL's sslmode; "disable" needs `allowInsecure`.
 */
export function parseDatabaseUrl(raw: string, opts: { tls?: TlsMode; allowInsecure?: boolean } = {}): ParseResult {
  const input = (raw ?? "").trim();
  if (!input) return { ok: false, error: "Paste a connection URL." };
  if (input.length > 2000) return { ok: false, error: "That URL is too long." };
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return { ok: false, error: "That isn't a valid URL. It should look like postgresql://user:password@host:5432/database." };
  }
  if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") {
    return { ok: false, error: "Only postgres:// or postgresql:// URLs are supported (PostgreSQL only)." };
  }
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const hostErr = hostSyntaxError(host);
  if (hostErr) return { ok: false, error: hostErr };
  const port = u.port ? Number(u.port) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: "The port must be 1–65535." };
  let user: string, password: string, database: string;
  try {
    user = decodeURIComponent(u.username);
    password = decodeURIComponent(u.password);
    database = decodeURIComponent(u.pathname.replace(/^\//, ""));
  } catch {
    return { ok: false, error: "The URL has invalid percent-encoding." };
  }
  if (!user) return { ok: false, error: "The URL needs a user name (postgresql://USER:password@host/database)." };
  if (user.length > 63) return { ok: false, error: "That user name is too long." };
  if (!database || database.includes("/")) return { ok: false, error: "The URL needs a database name after the host (…/database)." };
  if (database.length > 63) return { ok: false, error: "That database name is too long." };

  const sslmode = u.searchParams.get("sslmode");
  let tls: TlsMode =
    opts.tls ?? (sslmode === "disable" ? "disable" : sslmode === "verify-full" || sslmode === "verify-ca" ? "verify-full" : "require");
  if (!opts.tls && sslmode === "disable" && !opts.allowInsecure) {
    return { ok: false, error: "This URL turns TLS off (sslmode=disable). Tick “Allow non-TLS” if the database is on a private network." };
  }
  if (tls === "disable" && !opts.allowInsecure) tls = "require";
  const target = { host, port, user, password, database, tls };
  return { ok: true, target, url: formatDatabaseUrl(target) };
}

/** Parses a URL we stored ourselves (already validated when saved). */
function parseStoredUrl(url: string): DbTarget {
  const r = parseDatabaseUrl(url, { allowInsecure: true });
  if (!r.ok) throw new Error("Stored database URL is invalid.");
  return r.target;
}

/** postgresql://app:••••@db.acme.com:5432/tracker */
export function maskTarget(t: DbTarget): string {
  const host = isIP(t.host) === 6 ? `[${t.host}]` : t.host;
  return `postgresql://${t.user}${t.password ? ":••••" : ""}@${host}:${t.port}/${t.database}`;
}

// ── node-postgres configuration (TLS rules + timeouts) ────────────────────────

function sslOption(t: DbTarget): ClientConfig["ssl"] {
  if (t.tls === "disable") return false;
  return {
    rejectUnauthorized: t.tls === "verify-full",
    minVersion: "TLSv1.2",
    ...(isIP(t.host) ? {} : { servername: t.host }),
  };
}

function clientConfig(t: DbTarget, kind: "runtime" | "admin"): ClientConfig {
  const statement = kind === "runtime" ? 30_000 : 120_000;
  return {
    host: t.host,
    port: t.port,
    user: t.user,
    password: t.password,
    database: t.database,
    ssl: sslOption(t),
    connectionTimeoutMillis: kind === "runtime" ? 10_000 : 8_000,
    statement_timeout: statement,
    query_timeout: statement + 5_000,
    lock_timeout: kind === "runtime" ? 10_000 : 30_000,
    idle_in_transaction_session_timeout: 60_000,
    application_name: kind === "runtime" ? "team-tracker" : "team-tracker-admin",
    keepAlive: true,
  };
}

function poolConfig(t: DbTarget): PoolConfig {
  return { ...clientConfig(t, "runtime"), max: 5, idleTimeoutMillis: 10_000 };
}

// ── Routing state (shared with ./index through globalThis) ────────────────────

type ExternalHandle = { version: string; fingerprint: string; db: DB; pool: Pool | null; host: string };
type SyncState = { checkedAt: number; version: string; inflight?: Promise<void>; refresh?: () => void };
type G = { __trackerExternal?: ExternalHandle | null; __trackerDbSync?: SyncState };
const g = globalThis as unknown as G;

function syncState(): SyncState {
  if (!g.__trackerDbSync) {
    g.__trackerDbSync = { checkedAt: 0, version: "0" };
  }
  const s = g.__trackerDbSync;
  // Lets ./index trigger a background refresh when the cache is stale.
  s.refresh ??= () => void syncDbConfig().catch(() => {});
  return s;
}

function retire(h: ExternalHandle | null | undefined) {
  if (!h?.pool) return;
  const pool = h.pool;
  // Let in-flight queries finish before closing.
  setTimeout(() => void pool.end().catch(() => {}), 60_000).unref?.();
}

function failClosedDb(reason: string): DB {
  return new Proxy({} as DB, {
    get() {
      throw new Error(reason);
    },
  });
}

function createHandle(enc: string, version: string): ExternalHandle {
  const fingerprint = createHash("sha256").update(enc).digest("hex");
  let target: DbTarget;
  try {
    target = parseStoredUrl(decrypt(enc, urlCtx(DB_KEYS.url)));
  } catch (err) {
    // Never silently fall back to the bootstrap DB: that would split the data.
    console.error("[db] external database pointer could not be decrypted", err instanceof Error ? err.message : err);
    return {
      version,
      fingerprint,
      pool: null,
      host: "unknown",
      db: failClosedDb("The external database setting could not be read (check DATA_ENCRYPTION_KEY)."),
    };
  }
  const pool = new Pool(poolConfig(target));
  pool.on("error", (err) => console.error("[db] external pool error:", err.message));
  const db = drizzlePg({ client: pool, schema }) as unknown as DB;
  return { version, fingerprint, db, pool, host: target.host };
}

/**
 * Reads the pointer from the bootstrap DB (at most every 30 s per instance,
 * unless forced) and (re)points `db`. Safe to call on every request.
 */
export async function syncDbConfig(opts: { force?: boolean } = {}): Promise<void> {
  const s = syncState();
  if (!opts.force && Date.now() - s.checkedAt < SYNC_TTL_MS) return;
  if (s.inflight) {
    await s.inflight;
    if (!opts.force) return;
  }
  const run = (async () => {
    const rows = await bootstrapDb
      .select({ key: schema.appSettings.key, value: schema.appSettings.value })
      .from(schema.appSettings)
      .where(inArray(schema.appSettings.key, [DB_KEYS.url, DB_KEYS.version]));
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const version = map.get(DB_KEYS.version) ?? "0";
    const enc = map.get(DB_KEYS.url) ?? null;
    const current = g.__trackerExternal ?? null;
    s.checkedAt = Date.now();
    s.version = version;
    if (!enc) {
      if (current) {
        g.__trackerExternal = null;
        retire(current);
        console.log("[db] using the built-in database");
      }
      return;
    }
    const fingerprint = createHash("sha256").update(enc).digest("hex");
    if (current && current.fingerprint === fingerprint && current.version === version) return;
    const next = createHandle(enc, version);
    g.__trackerExternal = next;
    retire(current);
    console.log(`[db] using the external database at ${next.host} (config v${version})`);
  })();
  s.inflight = run;
  try {
    await run;
  } catch (err) {
    // Keep the last known routing; retry on the next call.
    console.error("[db] could not read the database configuration:", err instanceof Error ? err.message : err);
  } finally {
    if (s.inflight === run) s.inflight = undefined;
  }
}

export const dbConfigVersion = () => syncState().version;
export const usingExternalDb = () => !!g.__trackerExternal;

// ── Raw SQL connections (admin operations) ────────────────────────────────────

type Row = Record<string, unknown>;
export type Sql = { query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]> };
export type Conn = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>; close(): Promise<void> };

async function openPg(cfg: ClientConfig): Promise<Conn> {
  const client = new Client(cfg);
  client.on("error", () => {}); // surfaced through the failing query instead
  await client.connect();
  const sql: Sql = {
    async query<T extends Row>(text: string, params?: unknown[]) {
      return (await client.query(text, params as unknown[])).rows as T[];
    },
  };
  return {
    ...sql,
    async transaction(fn) {
      await client.query("BEGIN");
      try {
        const out = await fn(sql);
        await client.query("COMMIT");
        return out;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      }
    },
    close: () => client.end().catch(() => {}),
  };
}

function pgliteConn(client: PGlite): Conn {
  const wrap = (q: Pick<PGlite, "query">): Sql => ({
    async query<T extends Row>(text: string, params?: unknown[]) {
      return (await q.query<T>(text, params)).rows;
    },
  });
  return {
    ...wrap(client),
    transaction: (fn) => client.transaction((tx) => fn(wrap(tx))),
    close: async () => {},
  };
}

export const openTarget = (t: DbTarget) => openPg(clientConfig(t, "admin"));

/** The bootstrap DB over a real session (TCP for DATABASE_URL, the shared PGlite in dev). */
export async function openBootstrap(): Promise<Conn> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    const client = bootstrapPglite();
    if (!client) throw new Error("Built-in database is not available.");
    return pgliteConn(client);
  }
  const u = new URL(url);
  const sslmode = u.searchParams.get("sslmode");
  const t: DbTarget = {
    host: u.hostname.replace(/^\[|\]$/g, ""),
    port: u.port ? Number(u.port) : 5432,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.replace(/^\//, "")) || "postgres",
    tls: sslmode === "disable" ? "disable" : "verify-full",
  };
  return openPg(clientConfig(t, "admin"));
}

async function withConn<T>(open: () => Promise<Conn>, fn: (c: Conn) => Promise<T>): Promise<T> {
  const c = await open();
  try {
    return await fn(c);
  } finally {
    await c.close();
  }
}

// ── Error descriptions (no stack traces, no secrets) ──────────────────────────

export function describeDbError(err: unknown, where = "the database"): string {
  const e = (err ?? {}) as { code?: string; message?: string };
  const code = e.code ?? "";
  const msg = (e.message ?? String(err)).replace(/\s+/g, " ").slice(0, 240);
  if (code === "ECONNREFUSED") return `Connection refused by ${where}. Check the host and port, and that PostgreSQL accepts connections from this server.`;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return `The host of ${where} could not be found (DNS).`;
  if (code === "ETIMEDOUT" || code === "EHOSTUNREACH" || code === "ENETUNREACH" || /timeout/i.test(msg) || /terminated unexpectedly/i.test(msg)) {
    return `Couldn't reach ${where} in time. It's probably blocked by a firewall: allowlist this app's servers, or use a self-hosted install inside your network.`;
  }
  if (code === "28P01") return "Authentication failed: check the user name and password.";
  if (code === "28000") {
    return /pg_hba/.test(msg)
      ? "The server refused this connection (no pg_hba.conf entry). Allow this app's address, and check the TLS setting."
      : "Authentication failed: the user isn't allowed to connect.";
  }
  if (code === "3D000") return "That database doesn't exist on the server.";
  if (code === "42501") return `Permission denied: ${msg}`;
  if (code === "57014") return "A query took too long and was cancelled.";
  if (code === "53300") return "The server has too many connections. Try again shortly.";
  if (/does not support SSL/i.test(msg)) return "The server doesn't support TLS. Enable TLS on the server, or (private network only) allow non-TLS connections.";
  if (/self[- ]signed|unable to verify|certificate|altname|CERT_/i.test(msg + code)) {
    return `TLS certificate check failed (${code || msg}). Use a certificate from a public CA, or choose “Require TLS, accept self-signed certificate”.`;
  }
  if (/SSL|TLS/i.test(msg)) return `TLS error: ${msg}`;
  return `Database error${code ? ` (${code})` : ""}: ${msg}`;
}

// ── Migrations ────────────────────────────────────────────────────────────────

const migrationsFolder = () => path.join(process.cwd(), "drizzle");

export function migrationList(): { tag: string; when: number }[] {
  const journal = JSON.parse(readFileSync(path.join(migrationsFolder(), "meta", "_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  // readMigrationFiles validates that each .sql file exists.
  readMigrationFiles({ migrationsFolder: migrationsFolder() });
  return journal.entries.map((e) => ({ tag: e.tag, when: e.when }));
}

export async function pendingMigrations(sql: Sql): Promise<string[]> {
  const all = migrationList();
  const [{ t }] = await sql.query<{ t: string | null }>("select to_regclass('drizzle.__drizzle_migrations')::text as t");
  if (!t) return all.map((m) => m.tag);
  const [{ last }] = await sql.query<{ last: string | null }>("select max(created_at)::text as last from drizzle.__drizzle_migrations");
  const lastMs = last ? Number(last) : -1;
  return all.filter((m) => m.when > lastMs).map((m) => m.tag);
}

/** Applies pending migrations to an external target. Returns the tags that ran. */
export async function migrateTarget(t: DbTarget): Promise<string[]> {
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const client = new Client(clientConfig(t, "admin"));
  client.on("error", () => {});
  await client.connect();
  try {
    const sql: Sql = { query: async <T extends Row>(q: string) => (await client.query(q)).rows as T[] };
    const before = await pendingMigrations(sql);
    if (before.length) await migrate(drizzlePg({ client }), { migrationsFolder: migrationsFolder() });
    return before;
  } finally {
    await client.end().catch(() => {});
  }
}

/** Applies pending migrations to the built-in (bootstrap) database. */
export async function migrateBootstrap(): Promise<string[]> {
  const before = await withConn(openBootstrap, pendingMigrations);
  if (!before.length) return [];
  if (process.env.DATABASE_URL) {
    const { migrate } = await import("drizzle-orm/neon-http/migrator");
    await migrate(bootstrapDb, { migrationsFolder: migrationsFolder() });
  } else {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(bootstrapDb as never, { migrationsFolder: migrationsFolder() });
  }
  return before;
}

// ── Inspection ────────────────────────────────────────────────────────────────

export type TableInfo = { name: string; columns: string[]; pk: string[]; refs: { table: string; cols: string[] }[]; hasBytea: boolean };

const qi = (name: string) => `"${name.replace(/"/g, '""')}"`;
const qlit = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** app_settings rows that belong to the bootstrap DB only. */
const SETTINGS_FILTER = `"key" not in (${BOOTSTRAP_ONLY_KEYS.map(qlit).join(", ")})`;
const rowFilter = (table: string) => (table === "app_settings" ? ` where ${SETTINGS_FILTER}` : "");

export async function catalog(sql: Sql): Promise<TableInfo[]> {
  const rows = await sql.query<{ name: string; columns: string | null; pk: string | null; refs: string | null; has_bytea: boolean }>(`
    select c.relname as name,
      (select json_agg(a.attname order by a.attnum) from pg_attribute a
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)::text as columns,
      (select json_agg(a.attname order by array_position(con.conkey, a.attnum))
        from pg_constraint con join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any(con.conkey)
        where con.conrelid = c.oid and con.contype = 'p')::text as pk,
      (select json_agg(json_build_object('table', f.relname, 'cols',
          (select json_agg(a.attname) from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any(con.conkey))))
        from pg_constraint con join pg_class f on f.oid = con.confrelid
        where con.conrelid = c.oid and con.contype = 'f')::text as refs,
      exists(select 1 from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        and a.atttypid = 'bytea'::regtype) as has_bytea
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
    order by c.relname`);
  const parse = <T>(v: string | null, d: T): T => (v ? (JSON.parse(v) as T) : d);
  return rows.map((r) => ({
    name: r.name,
    columns: parse<string[]>(r.columns, []),
    pk: parse<string[]>(r.pk, []),
    refs: parse<{ table: string; cols: string[] }[]>(r.refs, []),
    hasBytea: !!r.has_bytea,
  }));
}

/** Parents before children (self-references are handled separately). */
export function fkOrder(tables: TableInfo[]): TableInfo[] {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const done = new Set<string>();
  const out: TableInfo[] = [];
  const visiting = new Set<string>();
  const visit = (t: TableInfo) => {
    if (done.has(t.name) || visiting.has(t.name)) return;
    visiting.add(t.name);
    for (const r of t.refs) {
      const parent = byName.get(r.table);
      if (parent && parent.name !== t.name) visit(parent);
    }
    visiting.delete(t.name);
    done.add(t.name);
    out.push(t);
  };
  for (const t of tables) visit(t);
  return out;
}

export async function countRows(sql: Sql, tables: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const name of tables) {
    const [{ n }] = await sql.query<{ n: number | string }>(`select count(*)::int as n from ${qi(name)}${rowFilter(name)}`);
    out[name] = Number(n);
  }
  return out;
}

export type TargetState = "empty" | "team-tracker" | "other";
export type TargetInspection = { state: TargetState; rows: number; tables: number };

export async function inspectTarget(sql: Sql): Promise<TargetInspection> {
  const tables = await catalog(sql);
  if (!tables.length) return { state: "empty", rows: 0, tables: 0 };
  const [{ users, mig }] = await sql.query<{ users: string | null; mig: string | null }>(
    "select to_regclass('public.users')::text as users, to_regclass('drizzle.__drizzle_migrations')::text as mig",
  );
  if (!users || !mig) return { state: "other", rows: 0, tables: tables.length };
  const counts = await countRows(sql, tables.map((t) => t.name));
  // app_settings doesn't count: migrations seed it.
  const rows = Object.entries(counts).reduce((a, [name, n]) => (name === "app_settings" ? a : a + n), 0);
  return { state: "team-tracker", rows, tables: tables.length };
}

// ── Test connection ───────────────────────────────────────────────────────────

export type TestReport =
  | { ok: true; serverVersion: string; latencyMs: number; canCreate: true; inspection: TargetInspection; pending: string[] }
  | { ok: false; error: string };

export async function testTarget(t: DbTarget): Promise<TestReport> {
  const hostErr = await checkHostAllowed(t.host);
  if (hostErr) return { ok: false, error: hostErr };
  let c: Conn | null = null;
  try {
    const started = Date.now();
    c = await openTarget(t);
    const [{ num, ver }] = await c.query<{ num: string; ver: string }>(
      "select current_setting('server_version_num') as num, current_setting('server_version') as ver",
    );
    const latencyMs = Date.now() - started;
    if (Number(num) < MIN_SERVER_VERSION) {
      return { ok: false, error: `PostgreSQL ${ver} is too old. Version 13 or newer is required.` };
    }
    const probe = `__tt_probe_${randomBytes(4).toString("hex")}`;
    try {
      await c.query("BEGIN");
      await c.query(`create table public.${qi(probe)} (id int)`);
    } catch (err) {
      return {
        ok: false,
        error: `User “${t.user}” can't create tables in the public schema (${describeDbError(err)}). Grant it CREATE on schema public, or make it the database owner.`,
      };
    } finally {
      await c.query("ROLLBACK").catch(() => {});
    }
    const inspection = await inspectTarget(c);
    const pending = inspection.state === "other" ? [] : await pendingMigrations(c);
    return { ok: true, serverVersion: ver, latencyMs, canCreate: true, inspection, pending };
  } catch (err) {
    return { ok: false, error: describeDbError(err, `${t.host}:${t.port}`) };
  } finally {
    await c?.close();
  }
}

// ── Copy ──────────────────────────────────────────────────────────────────────

export class CopyRefused extends Error {}

export type TableCount = { table: string; source: number; target: number };

/**
 * Copies every public table from `source` to `target` in FK order, in
 * batches, as-is (ciphertexts are already bound to row ids, so they stay
 * valid), inside one target transaction. Bootstrap-only app_settings keys are
 * never copied. Returns per-table counts measured after the commit.
 */
export async function copyDatabase(source: Conn, target: Conn, opts: { overwrite: boolean }): Promise<TableCount[]> {
  const [srcTables, dstTables] = await Promise.all([catalog(source), catalog(target)]);
  const dstByName = new Map(dstTables.map((t) => [t.name, t]));
  for (const t of srcTables) {
    const d = dstByName.get(t.name);
    const missing = d ? t.columns.filter((c) => !d.columns.includes(c)) : [];
    if (!d || missing.length) {
      throw new CopyRefused(
        `The two databases have different schemas (${d ? `${t.name}: ${missing.join(", ")}` : `table ${t.name} is missing`}). Run migrations on both first.`,
      );
    }
  }
  const order = fkOrder(srcTables);

  await target.transaction(async (tx) => {
    const others = dstTables.filter((t) => t.name !== "app_settings");
    if (opts.overwrite) {
      if (others.length) await tx.query(`truncate ${others.map((t) => qi(t.name)).join(", ")} cascade`);
    } else {
      // app_settings is ignored here: migrations seed it (e.g. personalTaskSeq).
      for (const t of others) {
        const [{ any }] = await tx.query<{ any: boolean }>(`select exists(select 1 from ${qi(t.name)}) as any`);
        if (any) throw new CopyRefused("The target database already contains data.");
      }
    }
    if (dstByName.has("app_settings")) await tx.query(`delete from "app_settings" where ${SETTINGS_FILTER}`);

    for (const t of order) {
      const selfCols = [...new Set(t.refs.filter((r) => r.table === t.name).flatMap((r) => r.cols))];
      const orderBy = t.pk.length ? t.pk.map(qi).join(", ") : "ctid";
      const batch = t.hasBytea ? 10 : 500;
      const fixups: Row[] = [];
      for (let offset = 0; ; offset += batch) {
        const [{ data }] = await source.query<{ data: string }>(
          `select coalesce(json_agg(t), '[]')::text as data from (select * from ${qi(t.name)}${rowFilter(t.name)} order by ${orderBy} limit ${batch} offset ${offset}) t`,
        );
        const rows = JSON.parse(data) as Row[];
        if (!rows.length) break;
        if (selfCols.length) {
          for (const r of rows) {
            if (selfCols.some((c) => r[c] != null)) {
              const fix: Row = {};
              for (const k of [...t.pk, ...selfCols]) fix[k] = r[k];
              fixups.push(fix);
              for (const c of selfCols) r[c] = null;
            }
          }
        }
        await tx.query(`insert into ${qi(t.name)} select * from json_populate_recordset(null::${qi(t.name)}, $1::json)`, [
          JSON.stringify(rows),
        ]);
        if (rows.length < batch) break;
      }
      // Self-references (e.g. tasks.parent_id) are restored once every row exists.
      for (let i = 0; i < fixups.length; i += 500) {
        const set = selfCols.map((c) => `${qi(c)} = s.${qi(c)}`).join(", ");
        const on = t.pk.map((c) => `d.${qi(c)} = s.${qi(c)}`).join(" and ");
        await tx.query(
          `update ${qi(t.name)} as d set ${set} from json_populate_recordset(null::${qi(t.name)}, $1::json) s where ${on}`,
          [JSON.stringify(fixups.slice(i, i + 500))],
        );
      }
    }
  });

  return compareCounts(source, target);
}

export async function compareCounts(source: Sql, target: Sql): Promise<TableCount[]> {
  const names = (await catalog(source)).map((t) => t.name);
  const [a, b] = await Promise.all([countRows(source, names), countRows(target, names)]);
  return names.map((table) => ({ table, source: a[table], target: b[table] }));
}

export const countsMatch = (counts: TableCount[]) => counts.every((c) => c.source === c.target);

// ── Bootstrap settings (pointer + wizard state) ───────────────────────────────

export type WizardState = {
  tls?: TlsMode;
  savedAt?: string;
  testedAt?: string;
  testOk?: boolean;
  serverVersion?: string;
  preparedAt?: string;
  applied?: string[];
  copiedAt?: string;
  counts?: TableCount[];
  switchedAt?: string;
  switchedBackAt?: string;
  oldCopyDeletedAt?: string;
};

async function readBootstrapSettings(): Promise<Map<string, string>> {
  const rows = await bootstrapDb
    .select({ key: schema.appSettings.key, value: schema.appSettings.value })
    .from(schema.appSettings)
    .where(inArray(schema.appSettings.key, BOOTSTRAP_ONLY_KEYS));
  return new Map(rows.map((r) => [r.key, r.value]));
}

async function writeBootstrapSetting(key: string, value: string | null) {
  const t = schema.appSettings;
  if (value === null) {
    await bootstrapDb.delete(t).where(eq(t.key, key));
    return;
  }
  await bootstrapDb
    .insert(t)
    .values({ key, value })
    .onConflictDoUpdate({ target: t.key, set: { value, updatedAt: new Date() } });
}

export async function updateWizard(patch: Partial<WizardState> | null) {
  const current = patch === null ? {} : (await loadDbSettings()).wizard;
  await writeBootstrapSetting(DB_KEYS.wizard, JSON.stringify(patch === null ? {} : { ...current, ...patch }));
}

export type DbSettings = {
  active: DbTarget | null;
  activeBroken: boolean;
  pending: DbTarget | null;
  version: string;
  wizard: WizardState;
};

export async function loadDbSettings(): Promise<DbSettings> {
  const m = await readBootstrapSettings();
  const dec = (key: string): { t: DbTarget | null; broken: boolean } => {
    const v = m.get(key);
    if (!v) return { t: null, broken: false };
    try {
      return { t: parseStoredUrl(decrypt(v, urlCtx(key))), broken: false };
    } catch {
      return { t: null, broken: true };
    }
  };
  let wizard: WizardState = {};
  try {
    wizard = JSON.parse(m.get(DB_KEYS.wizard) ?? "{}") as WizardState;
  } catch {}
  const active = dec(DB_KEYS.url);
  return { active: active.t, activeBroken: active.broken, pending: dec(DB_KEYS.pending).t, version: m.get(DB_KEYS.version) ?? "0", wizard };
}

export async function savePendingTarget(t: DbTarget | null) {
  await writeBootstrapSetting(DB_KEYS.pending, t ? encrypt(formatDatabaseUrl(t), urlCtx(DB_KEYS.pending)) : null);
}

/** Points every instance at `t` (or back at the built-in DB when null) and bumps the version. */
export async function setActiveTarget(t: DbTarget | null): Promise<string> {
  const { version } = await loadDbSettings();
  const next = String((Number(version) || 0) + 1);
  await writeBootstrapSetting(DB_KEYS.url, t ? encrypt(formatDatabaseUrl(t), urlCtx(DB_KEYS.url)) : null);
  await writeBootstrapSetting(DB_KEYS.version, next);
  await syncDbConfig({ force: true });
  return next;
}

/** Removes the old data from the bootstrap DB (keeps app_settings). */
export async function deleteBootstrapData(): Promise<number> {
  return withConn(openBootstrap, async (c) => {
    const tables = (await catalog(c)).filter((t) => t.name !== "app_settings");
    if (!tables.length) return 0;
    await c.transaction(async (tx) => {
      await tx.query(`truncate ${tables.map((t) => qi(t.name)).join(", ")} cascade`);
    });
    return tables.length;
  });
}

// ── Status / health ───────────────────────────────────────────────────────────

export type DbHealth = {
  mode: "built-in" | "external";
  builtIn: "neon" | "pglite" | "postgres";
  host: string | null;
  ok: boolean;
  serverVersion: string | null;
  latencyMs: number | null;
  pending: string[];
  error: string | null;
  checkedAt: string;
};

export const builtInKind = (): DbHealth["builtIn"] =>
  !process.env.DATABASE_URL ? "pglite" : /neon\.tech|neon\.build/i.test(process.env.DATABASE_URL) ? "neon" : "postgres";

export async function healthCheck(active: DbTarget | null): Promise<DbHealth> {
  const base = {
    mode: active ? ("external" as const) : ("built-in" as const),
    builtIn: builtInKind(),
    host: active ? `${active.host}:${active.port}` : null,
    checkedAt: new Date().toISOString(),
  };
  const started = Date.now();
  try {
    return await withConn(
      () => (active ? openTarget(active) : openBootstrap()),
      async (c) => {
        const [{ ver }] = await c.query<{ ver: string }>("select current_setting('server_version') as ver");
        const latencyMs = Date.now() - started;
        const pending = await pendingMigrations(c);
        return { ...base, ok: true, serverVersion: ver, latencyMs, pending, error: null };
      },
    );
  } catch (err) {
    return { ...base, ok: false, serverVersion: null, latencyMs: null, pending: [], error: describeDbError(err) };
  }
}

/** Runs pending migrations on whichever database is active. */
export async function migrateActive(active: DbTarget | null): Promise<string[]> {
  return active ? migrateTarget(active) : migrateBootstrap();
}

/** True when `userId` is an active admin in the target (so switching can't lock the admin out). */
export async function isActiveAdminIn(sql: Sql, userId: string): Promise<boolean> {
  const rows = await sql.query<{ ok: boolean }>(
    "select exists(select 1 from users where id = $1 and role = 'admin' and status = 'active') as ok",
    [userId],
  );
  return !!rows[0]?.ok;
}

export { withConn };
