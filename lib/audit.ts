import "server-only";
import { db, schema } from "./db";
import { clientIp } from "./rate-limit";

export async function audit(
  actorId: string | null,
  action: string,
  target?: { type: string; id: string },
  detail?: string,
) {
  let ip: string | null = null;
  try {
    ip = (await clientIp()).slice(0, 64);
  } catch {}
  try {
    await db.insert(schema.auditLog).values({
      actorId,
      action: action.slice(0, 80),
      targetType: target?.type ?? null,
      targetId: target?.id ?? null,
      detail: detail?.slice(0, 500) ?? null,
      ip,
    });
  } catch (err) {
    console.error("[audit] failed to write", err);
  }
}
