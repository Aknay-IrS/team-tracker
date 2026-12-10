import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { mkdirSync } from "node:fs";
import * as schema from "./schema";

export type DB = NeonHttpDatabase<typeof schema>;

type GlobalDb = {
  __trackerDb?: DB;
  __trackerPglite?: PGlite;
  /** Set by ./external when an external database is configured (bring-your-own PostgreSQL). */
  __trackerExternal?: { db: DB } | null;
  /** Owned by ./external: when the routing config was last read, plus a refresh hook. */
  __trackerDbSync?: { checkedAt: number; inflight?: Promise<void>; refresh?: () => void };
};
const g = globalThis as unknown as GlobalDb;

export const usingPglite = !process.env.DATABASE_URL;

function createDb(): DB {
  const url = process.env.DATABASE_URL;
  if (url) {
    return drizzleNeon({ client: neon(url), schema });
  }
  if (process.env.NODE_ENV === "production" && !process.env.ALLOW_PGLITE) {
    throw new Error("DATABASE_URL is not set. Add your Neon connection string to the environment.");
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
 * set (see ./external), otherwise to DATABASE_URL (Neon) / PGlite as before.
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

export { schema };
