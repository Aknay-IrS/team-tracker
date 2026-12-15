import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { deliverMany, dueDeliveryIds } from "./deliver";
import { hookCtx, loadOptions, parseEvents } from "./store";

/**
 * Content fields: only sent to webhooks that opted into "Include content".
 * Event data builders put task notes in `task.notes` and comment text in
 * `comment.body`; everything else (key, title, status, people, dates) is always sent.
 */
function redact(data: Record<string, unknown>, includeContent: boolean): Record<string, unknown> {
  if (includeContent) return data;
  const out: Record<string, unknown> = { ...data };
  for (const k of ["task", "comment"] as const) {
    const v = out[k];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const copy = { ...(v as Record<string, unknown>) };
      delete copy.notes;
      delete copy.body;
      out[k] = copy;
    }
  }
  delete out.notes;
  delete out.body;
  return out;
}

/** Runs `fn` after the response when inside a request, otherwise right away (jobs, scripts). */
export function later(fn: () => Promise<void>) {
  const safe = () => fn().catch((err) => console.error("[webhooks] background work failed", err instanceof Error ? err.message : err));
  try {
    after(safe);
  } catch {
    void safe();
  }
}

/** Stores one delivery (payload encrypted) for one webhook. Returns the delivery id. */
export async function queueDelivery(
  hookId: string,
  eventId: string,
  event: string,
  data: Record<string, unknown>,
  includeContent: boolean,
  createdAt = new Date(),
): Promise<string> {
  const id = randomUUID();
  const body = JSON.stringify({ id: eventId, event, created_at: createdAt.toISOString(), data: redact(data, includeContent) });
  await db.insert(schema.webhookDeliveries).values({
    id,
    webhookId: hookId,
    event,
    payload: encrypt(body, hookCtx.payload(id)),
    nextAttemptAt: createdAt,
  });
  return id;
}

/** Inserts deliveries for every active webhook subscribed to `event` (and scoped to its project). */
async function queue(event: string, data: Record<string, unknown>, projectId: string | null, createdAt: Date): Promise<string[]> {
  // Personal tasks (no project) are private to their owner and never leave the app.
  if (!projectId && (event.startsWith("task.") || event.startsWith("comment."))) return [];
  const hooks = await db.select().from(schema.webhooks).where(eq(schema.webhooks.active, true));
  const matching = hooks.filter(
    (h) => parseEvents(h.events).includes(event) && (!h.projectId || h.projectId === projectId),
  );
  if (!matching.length) return [];
  const opts = await loadOptions(matching.map((h) => h.id));
  const eventId = randomUUID();
  const ids: string[] = [];
  for (const h of matching) {
    ids.push(await queueDelivery(h.id, eventId, event, data, opts.get(h.id)?.includeContent ?? false, createdAt));
  }
  return ids;
}

/** True when at least one webhook is switched on (cheap check before building event data). */
export async function anyActiveHook(): Promise<boolean> {
  const [row] = await db.select({ id: schema.webhooks.id }).from(schema.webhooks).where(eq(schema.webhooks.active, true)).limit(1);
  return Boolean(row);
}

/** Stores the deliveries for an event and sends them now (awaitable; used from background work). */
export async function dispatch(event: string, data: Record<string, unknown>, projectId: string | null, createdAt = new Date()) {
  const ids = await queue(event, data, projectId, createdAt);
  if (!ids.length) return;
  await deliverMany(ids);
  const due = (await dueDeliveryIds(10)).filter((id) => !ids.includes(id));
  if (due.length) await deliverMany(due);
}

/**
 * Queue an outgoing-webhook event. Fire-and-forget: never throws, never blocks
 * the user's request: the deliveries are stored and sent right after the
 * response (Next.js `after`), then retried by the hourly job if they fail.
 * Due retries of other deliveries are also picked up opportunistically.
 */
export function emitEvent(event: string, data: Record<string, unknown>, opts?: { projectId?: string | null }): void {
  const createdAt = new Date();
  later(() => dispatch(event, data, opts?.projectId ?? null, createdAt));
}
