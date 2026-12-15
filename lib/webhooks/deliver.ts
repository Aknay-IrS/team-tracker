import "server-only";
import { createHmac } from "node:crypto";
import { and, asc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { createNotifications, type NotificationKind } from "@/lib/notify";
import { AUTO_DISABLE_AFTER, MAX_ATTEMPTS, RETRY_DELAYS_MS } from "./events";
import { getHook, hookCtx, hookSecret } from "./store";
import { checkWebhookUrl } from "./url";

const TIMEOUT_MS = 10_000;
/** A claimed delivery is not picked up by another worker for this long. */
const LEASE_MS = 5 * 60_000;
const KEEP_DAYS = 30;

/** `sha256=<hex HMAC-SHA-256(secret, "<timestamp>.<body>")>` */
export function signature(secret: string, timestamp: string, body: string) {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

function describeError(err: unknown): string {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return `Timed out after ${TIMEOUT_MS / 1000} s`;
  const code = e?.cause?.code;
  if (code === "ECONNREFUSED") return "Connection refused";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "Host not found";
  if (code === "ECONNRESET") return "Connection reset";
  if (code && /CERT|SSL|TLS/i.test(code)) return "TLS certificate problem";
  return (e?.cause?.message ?? e?.message ?? "Request failed").slice(0, 200);
}

export type AttemptResult = { ok: boolean; status: number | null; error: string | null };

/** Sends one HTTP attempt. Never throws. */
async function send(
  url: string,
  secret: string,
  deliveryId: string,
  event: string,
  body: string,
): Promise<AttemptResult> {
  const blocked = await checkWebhookUrl(url);
  if (blocked) return { ok: false, status: null, error: `Refused: ${blocked}` };
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "TeamTracker-Webhooks/1.0",
        "X-TeamTracker-Event": event,
        "X-TeamTracker-Delivery": deliveryId,
        "X-TeamTracker-Timestamp": timestamp,
        "X-TeamTracker-Signature": signature(secret, timestamp, body),
      },
      body,
      // Redirects are not followed: a redirect could point at an internal address.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    await res.body?.cancel().catch(() => undefined); // the response body is never read or stored
    const ok = res.status >= 200 && res.status < 300;
    return { ok, status: res.status, error: ok ? null : res.status >= 300 && res.status < 400 ? `Redirect (${res.status}) not followed` : `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, status: null, error: describeError(err) };
  }
}

async function notifyAdminsDisabled(hookId: string, name: string) {
  const admins = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.role, "admin"), eq(schema.users.status, "active")));
  await createNotifications(
    admins.map((a) => ({
      userId: a.id,
      taskId: null,
      actorId: null,
      kind: "webhook" as NotificationKind,
      data: {
        title: `Webhook “${name}” was turned off after ${AUTO_DISABLE_AFTER} failed deliveries in a row`,
        href: "/admin/api",
        webhookId: hookId,
      },
    })),
  );
  await audit(null, "webhook.auto_disable", { type: "webhook", id: hookId }, `${AUTO_DISABLE_AFTER} consecutive failures`);
}

/** Updates the webhook's health after an attempt; switches it off after too many failures in a row. */
async function recordHookResult(hookId: string, name: string, r: AttemptResult) {
  const w = schema.webhooks;
  if (r.ok) {
    await db.update(w).set({ failureCount: 0, lastStatus: r.status, lastDeliveryAt: new Date() }).where(eq(w.id, hookId));
    return;
  }
  const [row] = await db
    .update(w)
    .set({ failureCount: sql`${w.failureCount} + 1`, lastStatus: r.status ?? 0, lastDeliveryAt: new Date() })
    .where(eq(w.id, hookId))
    .returning({ failureCount: w.failureCount });
  if (row && row.failureCount >= AUTO_DISABLE_AFTER) {
    const [off] = await db
      .update(w)
      .set({ active: false })
      .where(and(eq(w.id, hookId), eq(w.active, true)))
      .returning({ id: w.id });
    if (off) await notifyAdminsDisabled(hookId, name);
  }
}

/**
 * Attempts one pending delivery if it is due (or `force`, used by "Send test
 * event"). The row is claimed first, so two workers never send it twice.
 */
export async function deliverOne(deliveryId: string, opts: { force?: boolean } = {}): Promise<AttemptResult | null> {
  const d = schema.webhookDeliveries;
  const now = new Date();
  const [row] = await db
    .update(d)
    .set({ nextAttemptAt: new Date(now.getTime() + LEASE_MS) })
    .where(and(eq(d.id, deliveryId), eq(d.status, "pending"), opts.force ? undefined : lte(d.nextAttemptAt, now)))
    .returning();
  if (!row) return null;

  const hook = await getHook(row.webhookId);
  if (!hook || (!hook.active && !opts.force)) {
    await db.update(d).set({ status: "failed", error: "The webhook is turned off." }).where(eq(d.id, row.id));
    return { ok: false, status: null, error: "The webhook is turned off." };
  }

  let body: string;
  let secret: string | null;
  try {
    body = decrypt(row.payload, hookCtx.payload(row.id));
    secret = await hookSecret(hook.id);
  } catch {
    await db.update(d).set({ status: "failed", error: "Stored payload could not be read." }).where(eq(d.id, row.id));
    return { ok: false, status: null, error: "Stored payload could not be read." };
  }
  if (!secret) return null;

  const result = await send(hook.url, secret, row.id, row.event, body);
  const attempts = row.attempts + 1;
  const done = result.ok || attempts >= MAX_ATTEMPTS;
  await db
    .update(d)
    .set({
      attempts,
      status: result.ok ? "delivered" : done ? "failed" : "pending",
      responseStatus: result.status,
      error: result.error,
      deliveredAt: result.ok ? new Date() : null,
      nextAttemptAt: done ? new Date() : new Date(Date.now() + RETRY_DELAYS_MS[attempts - 1]),
    })
    .where(eq(d.id, row.id));
  await recordHookResult(hook.id, hook.name, result);
  return result;
}

/** Delivers several, a few at a time. */
export async function deliverMany(ids: string[], concurrency = 4) {
  const queue = [...ids];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        await deliverOne(id);
      } catch (err) {
        console.error("[webhooks] delivery failed", err instanceof Error ? err.message : err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
}

/** Pending deliveries whose next attempt is due, oldest first. */
export async function dueDeliveryIds(limit: number, now = new Date()): Promise<string[]> {
  const d = schema.webhookDeliveries;
  const rows = await db
    .select({ id: d.id })
    .from(d)
    .where(and(eq(d.status, "pending"), lte(d.nextAttemptAt, now)))
    .orderBy(asc(d.nextAttemptAt))
    .limit(limit);
  return rows.map((r) => r.id);
}

/**
 * Hourly job: retries due deliveries (up to 200 per run) and removes finished
 * deliveries older than 30 days (their payloads are personal data).
 */
export async function runWebhookRetries(now: Date = new Date()): Promise<string> {
  const ids = await dueDeliveryIds(200, now);
  await deliverMany(ids);
  const d = schema.webhookDeliveries;
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000);
  const purged = await db
    .delete(d)
    .where(and(inArray(d.status, ["delivered", "failed"]), lt(d.createdAt, cutoff)))
    .returning({ id: d.id });
  // Very old pending rows (hook switched off long ago) are dropped as well.
  await db.delete(d).where(and(eq(d.status, "pending"), lt(d.createdAt, cutoff)));
  return `${ids.length} attempted, ${purged.length} purged`;
}
