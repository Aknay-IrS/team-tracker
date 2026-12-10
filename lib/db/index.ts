import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { mkdirSync } from "node:fs";
import * as schema from "./schema";

export type DB = NeonHttpDatabase<typeof schema>;

type GlobalDb = { __trackerDb?: DB; __trackerPglite?: PGlite };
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

/**
 * Lazily-connected handle: the client is created on first use, so importing
 * this module (e.g. while `next build` collects route config) never needs
 * DATABASE_URL.
 */
export const db: DB = new Proxy({} as DB, {
  get(_, prop) {
    const target = realDb();
    const value = Reflect.get(target, prop, target);
    return typeof value === "function" ? value.bind(target) : value;
  },
});
export { schema };
