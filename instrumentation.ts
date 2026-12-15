export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // With no DATABASE_URL we run against embedded PGlite: apply migrations on boot
  // so a fresh checkout works with zero setup. Neon is migrated at build time
  // and self-hosted PostgreSQL at container start (both scripts/migrate.mjs).
  if (!process.env.DATABASE_URL) {
    const { bootstrapDb } = await import("./lib/db");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(bootstrapDb as never, { migrationsFolder: "./drizzle" });
    console.log("[db] PGlite ready (./.data/pglite)");
  }
  // Bring-your-own PostgreSQL: point `db` at the external database if an admin
  // configured one. Never blocks boot: on failure, requests retry the sync.
  try {
    const { syncDbConfig, loadDbSettings, migrateTarget } = await import("./lib/db/external");
    await syncDbConfig({ force: true });
    // In development (no deploy step), keep the external schema current too.
    if (!process.env.DATABASE_URL) {
      const { active } = await loadDbSettings();
      if (active) {
        const ran = await migrateTarget(active);
        if (ran.length) console.log(`[db] external database migrated: ${ran.join(", ")}`);
      }
    }
  } catch (err) {
    console.error("[db] external database setup at boot failed:", err instanceof Error ? err.message : err);
  }
  // Self-hosted installs (the Docker image sets SCHEDULER=on) run scheduled
  // jobs in-process. Never on Vercel, which triggers /api/cron/daily instead.
  if (process.env.SCHEDULER === "on" && !process.env.VERCEL) {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
  }
}
