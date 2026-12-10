import "server-only";
import { headers } from "next/headers";
import { db, schema } from "./db";

export async function audit(
  actorId: string | null,
  action: string,
  target?: { type: string; id: string },
  detail?: string,
) {
  let ip: string | null = null;
  try {
    const h = await headers();
    ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip");
  } catch {}
  try {
    await db.insert(schema.auditLog).values({
      actorId,
      action,
      targetType: target?.type ?? null,
      targetId: target?.id ?? null,
      detail: detail?.slice(0, 500) ?? null,
      ip,
    });
  } catch (err) {
    console.error("[audit] failed to write", err);
  }
}
