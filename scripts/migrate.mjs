// Applies pending migrations to Neon before `next build`.
// Skipped when DATABASE_URL is not set (local dev uses PGlite, migrated on boot).
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("[migrate] DATABASE_URL not set; skipping (PGlite is migrated on boot).");
  process.exit(0);
}

const db = drizzle({ client: neon(url) });
await migrate(db, { migrationsFolder: "./drizzle" });
console.log("[migrate] Neon schema is up to date.");
