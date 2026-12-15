import "server-only";
import { createHash } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { generateRequestDetails } from "web-push";
import { db, schema } from "../db";
import { decrypt } from "../crypto";
import { getVapid } from "./vapid";
import { pushEndpointError } from "./endpoint";
import { getBrand, iconPath } from "../brand";

export type PushMessage = { title: string; body?: string; url?: string; tag?: string };

export const pushAuthCtx = (id: string) => `push:${id}:auth`;

const TTL_SECONDS = 24 * 60 * 60; // a notification older than a day isn't worth showing
const TIMEOUT_MS = 10_000;
const CONCURRENCY = 4;

/** Same-origin path only ("/t/P1-4"); anything else becomes the inbox. */
export function safePushPath(url: string | undefined): string {
  if (!url || typeof url !== "string") return "/inbox";
  if (!url.startsWith("/") || url.startsWith("//") || url.startsWith("/\\")) return "/inbox";
  return url.slice(0, 500);
}

/** Push "Topic" header: ≤32 URL-safe base64 chars. Same tag → newer message replaces a pending one. */
const topicFor = (tag: string) => createHash("sha256").update(tag).digest("base64url").slice(0, 32);

/** `icon`: the workspace app icon path (Admin → Branding), if one is set. */
export function buildPayload(msg: PushMessage, icon?: string | null): string {
  return JSON.stringify({
    icon: icon ?? undefined,
    title: String(msg.title ?? "").slice(0, 120) || "Team Tracker",
    body: msg.body ? String(msg.body).slice(0, 400) : "",
    url: safePushPath(msg.url),
    tag: msg.tag ? String(msg.tag).slice(0, 64) : undefined,
  });
}

type Row = typeof schema.pushSubscriptions.$inferSelect;
export type DeliveryResult = { id: string; status: number | "error" | "skipped" };

async function deliverOne(sub: Row, payload: string, msg: PushMessage, vapid: Awaited<ReturnType<typeof getVapid>>): Promise<DeliveryResult> {
  // Defense in depth: rows were validated at save time; re-check before contacting anything.
  if (pushEndpointError(sub.endpoint)) return { id: sub.id, status: "skipped" };
  try {
    const details = generateRequestDetails(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: decrypt(sub.auth, pushAuthCtx(sub.id)) } },
      payload,
      {
        vapidDetails: vapid,
        TTL: TTL_SECONDS,
        urgency: "normal",
        ...(msg.tag ? { topic: topicFor(msg.tag) } : {}),
      },
    );
    const res = await fetch(details.endpoint, {
      method: details.method,
      headers: details.headers as Record<string, string>,
      body: details.body ? new Uint8Array(details.body) : undefined,
      redirect: "manual", // a push service never redirects; following one could reach anything
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    await res.body?.cancel().catch(() => {});
    return { id: sub.id, status: res.status };
  } catch (err) {
    console.error("[push] delivery failed:", err instanceof Error ? err.name : "error");
    return { id: sub.id, status: "error" };
  }
}

/** Runs `fn` over `items` with at most `limit` in flight. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/**
 * Sends to the given subscriptions. Gone subscriptions (404/410) are removed,
 * delivered ones get last_used_at. Never throws.
 */
export async function deliverToSubscriptions(subs: Row[], msg: PushMessage): Promise<DeliveryResult[]> {
  if (!subs.length) return [];
  try {
    const vapid = await getVapid();
    const payload = buildPayload(msg, iconPath(await getBrand(), 192));
    const results = await pool(subs, CONCURRENCY, (s) => deliverOne(s, payload, msg, vapid));
    const gone = results.filter((r) => r.status === 404 || r.status === 410).map((r) => r.id);
    const ok = results.filter((r) => typeof r.status === "number" && r.status >= 200 && r.status < 300).map((r) => r.id);
    if (gone.length) await db.delete(schema.pushSubscriptions).where(inArray(schema.pushSubscriptions.id, gone));
    if (ok.length) await db.update(schema.pushSubscriptions).set({ lastUsedAt: new Date() }).where(inArray(schema.pushSubscriptions.id, ok));
    for (const r of results) {
      if (typeof r.status === "number" && (r.status < 200 || r.status >= 300) && r.status !== 404 && r.status !== 410) {
        console.error(`[push] push service answered ${r.status}`);
      }
    }
    return results;
  } catch (err) {
    console.error("[push] send failed:", err instanceof Error ? err.message : "error");
    return [];
  }
}

/**
 * Sends a push notification to every device the person has turned on, if they
 * allow push (users.notify_push) and their account is active. Never throws.
 */
export async function sendPushToUser(userId: string, msg: PushMessage): Promise<void> {
  try {
    const [user] = await db
      .select({ notifyPush: schema.users.notifyPush, status: schema.users.status })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    if (!user || !user.notifyPush || user.status !== "active") return;
    const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
    await deliverToSubscriptions(subs, msg);
  } catch (err) {
    console.error("[push] sendPushToUser failed:", err instanceof Error ? err.message : "error");
  }
}
