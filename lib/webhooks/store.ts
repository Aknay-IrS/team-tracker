import "server-only";
import { randomBytes } from "node:crypto";
import { desc, eq, inArray, like } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { displayUrl } from "./url";
import { WEBHOOK_EVENT_IDS } from "./events";

/* Encryption contexts. */
export const hookCtx = {
  name: (id: string) => `webhook:${id}:name`,
  url: (id: string) => `webhook:${id}:url`,
  secret: (id: string) => `webhook:${id}:secret`,
  options: (id: string) => `app_settings:webhook_options:${id}`,
  payload: (deliveryId: string) => `webhook_delivery:${deliveryId}:payload`,
};

/** Extra per-hook settings (no column for them): encrypted JSON in app_settings. */
export type HookOptions = { includeContent: boolean };
const optionsKey = (id: string) => `webhook_options:${id}`;

export const newSecret = () => `whsec_${randomBytes(32).toString("base64url")}`;

export type HookRow = typeof schema.webhooks.$inferSelect;

export type Hook = {
  id: string;
  name: string;
  url: string;
  events: string[];
  projectId: string | null;
  active: boolean;
  includeContent: boolean;
  failureCount: number;
  lastStatus: number | null;
  lastDeliveryAt: Date | null;
  createdAt: Date;
};

const safe = (v: string, c: string) => {
  try {
    return decrypt(v, c);
  } catch {
    return "";
  }
};

export function parseEvents(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? WEBHOOK_EVENT_IDS.filter((e) => v.includes(e)) : [];
  } catch {
    return [];
  }
}

export async function loadOptions(ids: string[]): Promise<Map<string, HookOptions>> {
  const out = new Map<string, HookOptions>();
  if (!ids.length) return out;
  const rows = await db
    .select()
    .from(schema.appSettings)
    .where(inArray(schema.appSettings.key, ids.map(optionsKey)));
  for (const r of rows) {
    const id = r.key.slice("webhook_options:".length);
    try {
      const v = JSON.parse(decrypt(r.value, hookCtx.options(id))) as Partial<HookOptions>;
      out.set(id, { includeContent: v.includeContent === true });
    } catch {}
  }
  return out;
}

export async function saveOptions(id: string, opts: HookOptions) {
  const value = encrypt(JSON.stringify(opts), hookCtx.options(id));
  await db
    .insert(schema.appSettings)
    .values({ key: optionsKey(id), value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
}

export async function deleteOptions(id: string) {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, optionsKey(id)));
}

/** Removes option rows whose webhook no longer exists (e.g. its project was deleted). */
export async function pruneOptions() {
  const [rows, hooks] = await Promise.all([
    db.select({ key: schema.appSettings.key }).from(schema.appSettings).where(like(schema.appSettings.key, "webhook_options:%")),
    db.select({ id: schema.webhooks.id }).from(schema.webhooks),
  ]);
  const live = new Set(hooks.map((h) => optionsKey(h.id)));
  const stale = rows.map((r) => r.key).filter((k) => !live.has(k));
  if (stale.length) await db.delete(schema.appSettings).where(inArray(schema.appSettings.key, stale));
}

export function decodeHook(r: HookRow, opts: HookOptions | undefined): Hook {
  return {
    id: r.id,
    name: safe(r.name, hookCtx.name(r.id)),
    url: safe(r.url, hookCtx.url(r.id)),
    events: parseEvents(r.events),
    projectId: r.projectId,
    active: r.active,
    includeContent: opts?.includeContent ?? false,
    failureCount: r.failureCount,
    lastStatus: r.lastStatus,
    lastDeliveryAt: r.lastDeliveryAt,
    createdAt: r.createdAt,
  };
}

export async function listHooks(): Promise<Hook[]> {
  const rows = await db.select().from(schema.webhooks).orderBy(desc(schema.webhooks.createdAt));
  const opts = await loadOptions(rows.map((r) => r.id));
  return rows.map((r) => decodeHook(r, opts.get(r.id)));
}

export async function getHook(id: string): Promise<Hook | null> {
  const [r] = await db.select().from(schema.webhooks).where(eq(schema.webhooks.id, id));
  if (!r) return null;
  return decodeHook(r, (await loadOptions([id])).get(id));
}

export async function hookSecret(id: string): Promise<string | null> {
  const [r] = await db.select({ secret: schema.webhooks.secret }).from(schema.webhooks).where(eq(schema.webhooks.id, id));
  return r ? decrypt(r.secret, hookCtx.secret(id)) : null;
}

/** The view the admin page gets: never the secret, URL without its query string. */
export type HookView = Omit<Hook, "url" | "lastDeliveryAt" | "createdAt"> & {
  urlDisplay: string;
  lastDeliveryAt: string | null;
  createdAt: string;
};

export const hookView = (h: Hook): HookView => ({
  id: h.id,
  name: h.name,
  urlDisplay: displayUrl(h.url),
  events: h.events,
  projectId: h.projectId,
  active: h.active,
  includeContent: h.includeContent,
  failureCount: h.failureCount,
  lastStatus: h.lastStatus,
  lastDeliveryAt: h.lastDeliveryAt?.toISOString() ?? null,
  createdAt: h.createdAt.toISOString(),
});
