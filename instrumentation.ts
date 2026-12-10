export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // With no DATABASE_URL we run against embedded PGlite: apply migrations on boot
  // so a fresh checkout works with zero setup. Neon is migrated at build time
  // (scripts/migrate.mjs) instead.
  if (!process.env.DATABASE_URL) {
    const { db } = await import("./lib/db");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db as never, { migrationsFolder: "./drizzle" });
    console.log("[db] PGlite ready (./.data/pglite)");
  }
}
