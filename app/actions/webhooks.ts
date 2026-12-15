"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireAdmin, type CurrentUser } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { verifyPassword } from "@/lib/password";
import { listProjects } from "@/lib/data";
import { WEBHOOK_EVENT_IDS, MAX_WEBHOOKS } from "@/lib/webhooks/events";
import { checkWebhookUrl } from "@/lib/webhooks/url";
import { deliverOne } from "@/lib/webhooks/deliver";
import { queueDelivery } from "@/lib/webhooks/emit";
import {
  deleteOptions,
  getHook,
  hookCtx,
  hookView,
  listHooks,
  newSecret,
  pruneOptions,
  saveOptions,
  type HookView,
} from "@/lib/webhooks/store";

type Fail = { ok: false; error: string; code?: "password" };
const fail = (error: string, code?: Fail["code"]): Fail => ({ ok: false, error, code });
const changed = () => revalidatePath("/admin/api");
const MIN = 60_000;
const Id = z.string().uuid();

/** Admin + re-entered password, rate-limited per admin (same rule as Integrations). */
async function confirmAdmin(password: unknown): Promise<{ admin: CurrentUser } | Fail> {
  const admin = await requireAdmin();
  if (typeof password !== "string" || !password || password.length > 256) return fail("Enter your password to confirm.", "password");
  if (!(await hit("webhooks-password", admin.id, 10, 15 * MIN))) {
    return fail("Too many password attempts. Wait 15 minutes and try again.", "password");
  }
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, admin.id));
  if (!(await verifyPassword(row?.hash ?? null, password))) {
    await audit(admin.id, "admin.webhook_password_failed");
    return fail("That password isn't right.", "password");
  }
  return { admin };
}

/* ─── Reads ───────────────────────────────────────────────────────────────── */

export type DeliveryView = {
  id: string;
  webhookId: string;
  webhookName: string;
  event: string;
  status: "pending" | "delivered" | "failed";
  attempts: number;
  responseStatus: number | null;
  error: string | null;
  createdAt: string;
  deliveredAt: string | null;
  nextAttemptAt: string | null;
};

export type ApiAdminData = {
  hooks: HookView[];
  deliveries: DeliveryView[];
  projects: { id: string; key: string; name: string }[];
};

async function recentDeliveries(hookId?: string, limit = 50): Promise<DeliveryView[]> {
  const d = schema.webhookDeliveries;
  const rows = await db
    .select({ d, name: schema.webhooks.name })
    .from(d)
    .innerJoin(schema.webhooks, eq(schema.webhooks.id, d.webhookId))
    .where(hookId ? eq(d.webhookId, hookId) : undefined)
    .orderBy(desc(d.createdAt))
    .limit(limit);
  return rows.map(({ d: r, name }) => {
    let webhookName = "";
    try {
      webhookName = decrypt(name, hookCtx.name(r.webhookId));
    } catch {}
    return {
      id: r.id,
      webhookId: r.webhookId,
      webhookName,
      event: r.event,
      status: r.status as DeliveryView["status"],
      attempts: r.attempts,
      responseStatus: r.responseStatus,
      error: r.error,
      createdAt: r.createdAt.toISOString(),
      deliveredAt: r.deliveredAt?.toISOString() ?? null,
      nextAttemptAt: r.status === "pending" ? r.nextAttemptAt.toISOString() : null,
    };
  });
}

export async function getApiAdminData(): Promise<ApiAdminData> {
  const admin = await requireAdmin();
  const [hooks, deliveries, projects] = await Promise.all([listHooks(), recentDeliveries(), listProjects(admin)]);
  return {
    hooks: hooks.map(hookView),
    deliveries,
    projects: projects.map((p) => ({ id: p.id, key: p.key, name: p.name })),
  };
}

export async function listWebhookDeliveries(hookId?: string): Promise<DeliveryView[] | Fail> {
  await requireAdmin();
  if (hookId && !Id.safeParse(hookId).success) return fail("Webhook not found.");
  return recentDeliveries(hookId);
}

/* ─── Writes ──────────────────────────────────────────────────────────────── */

const HookInput = z.object({
  name: z.string().trim().min(1, "Give the webhook a name.").max(80, "Names are at most 80 characters."),
  url: z.string().trim().min(1, "Enter the URL to send events to.").max(2000, "That URL is too long."),
  events: z
    .array(z.string())
    .min(1, "Pick at least one event.")
    .max(20)
    .refine((v) => v.every((e) => WEBHOOK_EVENT_IDS.includes(e)), "Unknown event."),
  projectId: z.string().uuid().nullable(),
  includeContent: z.boolean(),
});
export type WebhookInput = z.input<typeof HookInput>;

async function validProject(projectId: string | null) {
  if (!projectId) return true;
  const [p] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, projectId));
  return Boolean(p);
}

/** Creates a webhook. The signing secret is returned once. */
export async function createWebhook(
  password: string,
  input: WebhookInput,
): Promise<{ ok: true; secret: string; hook: HookView } | Fail> {
  const auth = await confirmAdmin(password);
  if ("ok" in auth) return auth;
  const parsed = HookInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const h = parsed.data;
  const urlError = await checkWebhookUrl(h.url);
  if (urlError) return fail(urlError);
  if (!(await validProject(h.projectId))) return fail("That project no longer exists.");
  const [{ n }] = await db.select({ n: count() }).from(schema.webhooks);
  if (Number(n) >= MAX_WEBHOOKS) return fail(`You can have up to ${MAX_WEBHOOKS} webhooks.`);

  const id = randomUUID();
  const secret = newSecret();
  await db.insert(schema.webhooks).values({
    id,
    name: encrypt(h.name, hookCtx.name(id)),
    url: encrypt(h.url, hookCtx.url(id)),
    secret: encrypt(secret, hookCtx.secret(id)),
    events: JSON.stringify([...new Set(h.events)]),
    projectId: h.projectId,
    createdById: auth.admin.id,
  });
  await saveOptions(id, { includeContent: h.includeContent });
  await pruneOptions();
  await audit(auth.admin.id, "webhook.create", { type: "webhook", id }, `${h.events.join(", ")}${h.includeContent ? " (with content)" : ""}`);
  changed();
  const hook = await getHook(id);
  return { ok: true, secret, hook: hookView(hook!) };
}

/** Edits name, URL, events, project scope and content opt-in. */
export async function updateWebhook(
  password: string,
  id: string,
  input: Omit<WebhookInput, "url"> & { url?: string },
): Promise<{ ok: true; hook: HookView } | Fail> {
  const auth = await confirmAdmin(password);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(id).success) return fail("Webhook not found.");
  const current = await getHook(id);
  if (!current) return fail("Webhook not found.");
  // An empty URL keeps the current one (the page never receives the full URL).
  const parsed = HookInput.safeParse({ ...input, url: input.url?.trim() ? input.url : current.url });
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const h = parsed.data;
  const urlChanged = h.url !== current.url;
  if (urlChanged) {
    const urlError = await checkWebhookUrl(h.url);
    if (urlError) return fail(urlError);
  }
  if (!(await validProject(h.projectId))) return fail("That project no longer exists.");
  await db
    .update(schema.webhooks)
    .set({
      name: encrypt(h.name, hookCtx.name(id)),
      url: encrypt(h.url, hookCtx.url(id)),
      events: JSON.stringify([...new Set(h.events)]),
      projectId: h.projectId,
    })
    .where(eq(schema.webhooks.id, id));
  await saveOptions(id, { includeContent: h.includeContent });
  await audit(
    auth.admin.id,
    "webhook.update",
    { type: "webhook", id },
    `${h.events.join(", ")}${urlChanged ? "; URL changed" : ""}${h.includeContent !== current.includeContent ? `; content ${h.includeContent ? "on" : "off"}` : ""}`,
  );
  changed();
  return { ok: true, hook: hookView((await getHook(id))!) };
}

/** Turns a webhook on or off. Turning it back on clears the failure counter. */
export async function setWebhookActive(id: string, active: boolean): Promise<{ ok: true } | Fail> {
  const admin = await requireAdmin();
  if (!Id.safeParse(id).success || typeof active !== "boolean") return fail("Webhook not found.");
  const [row] = await db
    .update(schema.webhooks)
    .set(active ? { active, failureCount: 0 } : { active })
    .where(eq(schema.webhooks.id, id))
    .returning({ id: schema.webhooks.id });
  if (!row) return fail("Webhook not found.");
  await audit(admin.id, active ? "webhook.enable" : "webhook.disable", { type: "webhook", id });
  changed();
  return { ok: true };
}

/** Replaces the signing secret; the new one is returned once. */
export async function rollWebhookSecret(password: string, id: string): Promise<{ ok: true; secret: string } | Fail> {
  const auth = await confirmAdmin(password);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(id).success) return fail("Webhook not found.");
  const secret = newSecret();
  const [row] = await db
    .update(schema.webhooks)
    .set({ secret: encrypt(secret, hookCtx.secret(id)) })
    .where(eq(schema.webhooks.id, id))
    .returning({ id: schema.webhooks.id });
  if (!row) return fail("Webhook not found.");
  await audit(auth.admin.id, "webhook.roll_secret", { type: "webhook", id });
  changed();
  return { ok: true, secret };
}

export async function deleteWebhook(password: string, id: string): Promise<{ ok: true } | Fail> {
  const auth = await confirmAdmin(password);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(id).success) return fail("Webhook not found.");
  const [row] = await db.delete(schema.webhooks).where(eq(schema.webhooks.id, id)).returning({ id: schema.webhooks.id });
  if (!row) return fail("Webhook not found.");
  await deleteOptions(id);
  await audit(auth.admin.id, "webhook.delete", { type: "webhook", id });
  changed();
  return { ok: true };
}

export type TestResult = { ok: true; delivered: boolean; status: number | null; error: string | null } | Fail;

async function testAllowed(adminId: string) {
  return hit("webhook-test", adminId, 30, 10 * MIN);
}

/** Sends a `ping` event now (also to a webhook that is turned off) and reports the outcome. */
export async function sendTestEvent(id: string): Promise<TestResult> {
  const admin = await requireAdmin();
  if (!Id.safeParse(id).success) return fail("Webhook not found.");
  if (!(await testAllowed(admin.id))) return fail("Too many test deliveries. Wait a few minutes.");
  const hook = await getHook(id);
  if (!hook) return fail("Webhook not found.");
  const deliveryId = await queueDelivery(
    hook.id,
    randomUUID(),
    "ping",
    { message: "Test event from Team Tracker. If you can read this, your endpoint works.", webhook: { id: hook.id, name: hook.name }, actor: { id: admin.id, name: admin.name } },
    hook.includeContent,
  );
  const r = await deliverOne(deliveryId, { force: true });
  changed();
  return { ok: true, delivered: Boolean(r?.ok), status: r?.status ?? null, error: r?.error ?? null };
}

/** Sends a past delivery's payload again, as a new delivery (same event id, so receivers can de-duplicate). */
export async function redeliver(deliveryId: string): Promise<TestResult> {
  const admin = await requireAdmin();
  if (!Id.safeParse(deliveryId).success) return fail("Delivery not found.");
  if (!(await testAllowed(admin.id))) return fail("Too many redeliveries. Wait a few minutes.");
  const d = schema.webhookDeliveries;
  const [old] = await db.select().from(d).where(eq(d.id, deliveryId));
  if (!old) return fail("Delivery not found.");
  let body: string;
  try {
    body = decrypt(old.payload, hookCtx.payload(old.id));
  } catch {
    return fail("That delivery's payload can't be read.");
  }
  const id = randomUUID();
  await db.insert(d).values({ id, webhookId: old.webhookId, event: old.event, payload: encrypt(body, hookCtx.payload(id)) });
  const r = await deliverOne(id, { force: true });
  await audit(admin.id, "webhook.redeliver", { type: "webhook", id: old.webhookId }, old.event);
  changed();
  return { ok: true, delivered: Boolean(r?.ok), status: r?.status ?? null, error: r?.error ?? null };
}
