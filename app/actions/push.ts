"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { and, asc, eq, notInArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { hit } from "@/lib/rate-limit";
import { getVapid } from "@/lib/push/vapid";
import { pushEndpointError, pushKeysError } from "@/lib/push/endpoint";
import { deliverToSubscriptions, pushAuthCtx } from "@/lib/push/send";

/*
 * Push notifications for "this device". The browser's push subscription is a
 * capability URL plus keys; the auth secret is stored encrypted
 * (context "push:<id>:auth"). A person can only see, test or remove their own.
 */

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const MIN = 60_000;
const MAX_DEVICES = 20;
const BUSY = "Too many attempts. Please wait a few minutes and try again.";

const SubscriptionInput = z.object({
  endpoint: z.string().max(1024),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});
const EndpointInput = z.string().min(1).max(1024);

/** The public VAPID key the browser needs to subscribe. */
export async function getPushPublicKey(): Promise<Result<{ publicKey: string }>> {
  await requireUser();
  try {
    const { publicKey } = await getVapid();
    return { ok: true, publicKey };
  } catch (err) {
    console.error("[push] VAPID keys unavailable:", err instanceof Error ? err.message : "error");
    return { ok: false, error: "Push notifications aren't available right now. Please try again later." };
  }
}

/** Whether this browser's subscription is registered to the signed-in person. */
export async function getPushDeviceStatus(endpoint: string | null): Promise<Result<{ registered: boolean; notifyPush: boolean }>> {
  const user = await requireUser();
  const [u] = await db.select({ notifyPush: schema.users.notifyPush }).from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
  let registered = false;
  const e = EndpointInput.safeParse(endpoint);
  if (e.success) {
    const [row] = await db
      .select({ id: schema.pushSubscriptions.id })
      .from(schema.pushSubscriptions)
      .where(and(eq(schema.pushSubscriptions.endpoint, e.data), eq(schema.pushSubscriptions.userId, user.id)))
      .limit(1);
    registered = !!row;
  }
  return { ok: true, registered, notifyPush: u?.notifyPush ?? true };
}

/**
 * Saves (or refreshes) this browser's subscription for the signed-in person.
 * If the same browser was registered to someone else (a shared device), it
 * moves to whoever is signed in now, with fresh keys.
 */
export async function savePushSubscription(input: unknown): Promise<Result> {
  const user = await requireUser();
  const p = SubscriptionInput.safeParse(input);
  if (!p.success) return { ok: false, error: "That push subscription isn't valid." };
  const { endpoint, keys } = p.data;
  const problem = pushEndpointError(endpoint) ?? pushKeysError(keys.p256dh, keys.auth);
  if (problem) return { ok: false, error: problem };
  if (!(await hit("push-save", user.id, 30, 60 * MIN))) return { ok: false, error: BUSY };

  const userAgent = ((await headers()).get("user-agent") ?? "").slice(0, 300) || null;
  const t = schema.pushSubscriptions;
  for (let attempt = 0; attempt < 2; attempt++) {
    const [existing] = await db.select({ id: t.id }).from(t).where(eq(t.endpoint, endpoint)).limit(1);
    if (existing) {
      await db
        .update(t)
        .set({ userId: user.id, p256dh: keys.p256dh, auth: encrypt(keys.auth, pushAuthCtx(existing.id)), userAgent })
        .where(eq(t.id, existing.id));
      break;
    }
    const id = randomUUID();
    try {
      await db.insert(t).values({ id, userId: user.id, endpoint, p256dh: keys.p256dh, auth: encrypt(keys.auth, pushAuthCtx(id)), userAgent });
      break;
    } catch (err) {
      if (attempt === 1) throw err; // lost a race on the unique endpoint: retry as an update
    }
  }

  // Keep the newest MAX_DEVICES per person (old browsers rarely say goodbye).
  const keep = await db
    .select({ id: t.id })
    .from(t)
    .where(eq(t.userId, user.id))
    .orderBy(asc(t.createdAt))
    .then((rows) => rows.slice(-MAX_DEVICES).map((r) => r.id));
  if (keep.length >= MAX_DEVICES) await db.delete(t).where(and(eq(t.userId, user.id), notInArray(t.id, keep)));
  return { ok: true };
}

/** Removes this browser's subscription, if it belongs to the signed-in person. */
export async function removePushSubscription(endpoint: string): Promise<Result> {
  const user = await requireUser();
  const e = EndpointInput.safeParse(endpoint);
  if (!e.success) return { ok: true };
  const t = schema.pushSubscriptions;
  await db.delete(t).where(and(eq(t.endpoint, e.data), eq(t.userId, user.id)));
  return { ok: true };
}

/** Sends a test notification to this device only. */
export async function sendTestPush(endpoint: string): Promise<Result> {
  const user = await requireUser();
  const e = EndpointInput.safeParse(endpoint);
  if (!e.success) return { ok: false, error: "Turn on notifications on this device first." };
  if (!(await hit("push-test", user.id, 10, 10 * MIN))) return { ok: false, error: BUSY };
  const [u] = await db.select({ notifyPush: schema.users.notifyPush }).from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
  if (!u?.notifyPush) return { ok: false, error: "Push notifications are switched off in your notification settings." };
  const t = schema.pushSubscriptions;
  const subs = await db.select().from(t).where(and(eq(t.endpoint, e.data), eq(t.userId, user.id))).limit(1);
  if (!subs.length) return { ok: false, error: "Turn on notifications on this device first." };
  const [r] = await deliverToSubscriptions(subs, {
    title: "Notifications are working",
    body: "You'll get mentions, assignments and reminders on this device.",
    url: "/settings",
    tag: "test",
  });
  if (r && typeof r.status === "number" && r.status >= 200 && r.status < 300) return { ok: true };
  if (r && (r.status === 404 || r.status === 410))
    return { ok: false, error: "This device's subscription has expired. Turn notifications off and on again." };
  return { ok: false, error: "The browser's push service didn't accept the notification. Please try again later." };
}
