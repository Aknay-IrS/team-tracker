import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { PGlite } from "@electric-sql/pglite";
import { Pool, type PoolConfig } from "pg";
import { mkdirSync, readFileSync } from "node:fs";
import { isIP } from "node:net";
import * as schema from "./schema";

export type DB = NeonHttpDatabase<typeof schema>;

type GlobalDb = {
  __trackerDb?: DB;
  __trackerPglite?: PGlite;
  __trackerPool?: Pool;
  /** Set by ./external when an external database is configured (bring-your-own PostgreSQL). */
  __trackerExternal?: { db: DB } | null;
  /** Owned by ./external: when the routing config was last read, plus a refresh hook. */
  __trackerDbSync?: { checkedAt: number; inflight?: Promise<void>; refresh?: () => void };
};
const g = globalThis as unknown as GlobalDb;

export const usingPglite = !process.env.DATABASE_URL;

/*
 * Which driver serves DATABASE_URL:
 *  - "neon":  Neon's HTTP driver (Vercel + Neon). Chosen for *.neon.tech hosts.
 *  - "pg":    node-postgres with a connection pool, for any other PostgreSQL
 *             (self-hosted installs, RDS, Cloud SQL, Supabase, …).
 *  - "pglite": embedded Postgres when DATABASE_URL is empty (development).
 * DB_DRIVER=pg|neon overrides the guess.
 */
export type DriverKind = "neon" | "pg" | "pglite";

export function driverKind(url = process.env.DATABASE_URL): DriverKind {
  if (!url) return "pglite";
  const forced = process.env.DB_DRIVER?.trim().toLowerCase();
  if (forced === "pg" || forced === "neon") return forced;
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {}
  return /(^|\.)neon\.(tech|build)$/.test(host) ? "neon" : "pg";
}

export type SslMode = "verify" | "require" | "disable";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", ""]);

/**
 * TLS for the "pg" driver. DATABASE_SSL wins; else the URL's sslmode; else
 * "verify" (full certificate + host name check) for every non-local host.
 */
export function sslMode(url: URL): SslMode {
  const env = process.env.DATABASE_SSL?.trim().toLowerCase();
  if (env === "verify" || env === "require" || env === "disable") return env;
  if (env) throw new Error("DATABASE_SSL must be verify, require or disable.");
  const mode = url.searchParams.get("sslmode");
  if (mode === "disable") return "disable";
  if (mode === "require" || mode === "prefer" || mode === "allow" || mode === "no-verify") return "require";
  if (mode === "verify-ca" || mode === "verify-full") return "verify";
  return LOCAL_HOSTS.has(url.hostname.replace(/^\[|\]$/g, "")) || url.searchParams.has("host") ? "disable" : "verify";
}

/** node-postgres pool settings for DATABASE_URL (shared with scripts/migrate.mjs's rules). */
export function pgPoolConfig(raw: string): PoolConfig {
  const url = new URL(raw);
  const mode = sslMode(url);
  // TLS is configured from `ssl` below only: sslmode & co. in the URL would override it.
  for (const k of ["sslmode", "ssl", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"]) url.searchParams.delete(k);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const caFile = process.env.DATABASE_SSL_CA;
  const ssl: PoolConfig["ssl"] =
    mode === "disable"
      ? false
      : {
          rejectUnauthorized: mode === "verify",
          minVersion: "TLSv1.2",
          ...(caFile ? { ca: readFileSync(caFile, "utf8") } : {}),
          ...(host && !isIP(host) ? { servername: host } : {}),
        };
  const max = Number(process.env.DATABASE_POOL_MAX);
  return {
    connectionString: url.toString(),
    ssl,
    max: Number.isInteger(max) && max > 0 ? max : 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 60_000,
    query_timeout: 65_000,
    idle_in_transaction_session_timeout: 60_000,
    application_name: "team-tracker",
    keepAlive: true,
  };
}

function createDb(): DB {
  const url = process.env.DATABASE_URL;
  if (url) {
    if (driverKind(url) === "neon") return drizzleNeon({ client: neon(url), schema });
    // Self-hosted / any other PostgreSQL: one pool per process.
    const pool = g.__trackerPool ?? new Pool(pgPoolConfig(url));
    if (!g.__trackerPool) {
      pool.on("error", (err) => console.error("[db] pool error:", err.message));
      g.__trackerPool = pool;
    }
    // The query-builder API is identical across drivers.
    return drizzlePg({ client: pool, schema }) as unknown as DB;
  }
  if (process.env.NODE_ENV === "production" && !process.env.ALLOW_PGLITE) {
    throw new Error("DATABASE_URL is not set. Add your PostgreSQL (or Neon) connection string to the environment.");
  }
  // Local development: embedded Postgres persisted to ./.data/pglite.
  // One client per process (shared via globalThis across bundles and HMR).
  mkdirSync("./.data", { recursive: true });
  const client = g.__trackerPglite ?? new PGlite("./.data/pglite");
  g.__trackerPglite = client;
  // The query-builder API is identical across drivers.
  return drizzlePglite({ client, schema }) as unknown as DB;
}

function realDb(): DB {
  return g.__trackerDb ?? (g.__trackerDb = createDb());
}

const SYNC_TTL_MS = 30_000;

/** The database that serves app data: the external one when configured, else the bootstrap one. */
function activeDb(): DB {
  const sync = g.__trackerDbSync;
  // Stale routing config: refresh in the background (syncDbConfig() is also awaited per request).
  if (sync?.refresh && !sync.inflight && Date.now() - sync.checkedAt > SYNC_TTL_MS) sync.refresh();
  return g.__trackerExternal?.db ?? realDb();
}

function lazy(resolve: () => DB): DB {
  return new Proxy({} as DB, {
    get(_, prop) {
      const target = resolve();
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * Lazily-connected handle: the client is created on first use, so importing
 * this module (e.g. while `next build` collects route config) never needs
 * DATABASE_URL. Routes to the admin-configured external PostgreSQL when one is
 * set (see ./external), otherwise to DATABASE_URL (Neon or PostgreSQL) / PGlite.
 */
export const db: DB = lazy(activeDb);

/**
 * The database in DATABASE_URL (or PGlite in dev), regardless of routing.
 * Only for the external-database pointer and its admin tooling (./external).
 */
export const bootstrapDb: DB = lazy(realDb);

/** The embedded PGlite client behind `bootstrapDb` in development, else null. */
export function bootstrapPglite(): PGlite | null {
  if (process.env.DATABASE_URL) return null;
  realDb();
  return g.__trackerPglite ?? null;
}

/** The node-postgres pool behind `bootstrapDb` (self-hosted PostgreSQL), else null. */
export function bootstrapPool(): Pool | null {
  if (driverKind() !== "pg") return null;
  realDb();
  return g.__trackerPool ?? null;
}

export { schema };
