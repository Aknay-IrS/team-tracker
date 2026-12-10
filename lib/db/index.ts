import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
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
  const client = g.__trackerPglite ?? new PGlite("./.data/pglite");
  g.__trackerPglite = client;
  // The query-builder API is identical across drivers.
  return drizzlePglite({ client, schema }) as unknown as DB;
}

export const db: DB = g.__trackerDb ?? (g.__trackerDb = createDb());
export { schema };
