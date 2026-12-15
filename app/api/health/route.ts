import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import pkg from "../../../package.json";

const TIMEOUT_MS = 3_000;

/**
 * Liveness + database check for load balancers, Docker HEALTHCHECK and
 * uptime monitors. Public: returns no secrets, no counts, no host names.
 * 200 {ok:true, version, db:"ok"} or 503 {ok:false, version, db:"unreachable"}.
 */
export async function GET() {
  let ok = false;
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
      }),
    ]);
    ok = true;
  } catch (err) {
    console.error("[health] database check failed:", err instanceof Error ? err.message : err);
  } finally {
    clearTimeout(timer);
  }
  return Response.json(
    { ok, version: pkg.version, db: ok ? "ok" : "unreachable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
