import "server-only";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import { ctx } from "../data";
import { CHANNEL_KINDS, isChannelEvent, type ChannelEvent, type ChannelKind, type ChannelView } from "./constants";
import { safePost, urlHost } from "./http";
import { renderGchat, renderSlack, renderTeams } from "./render";
import type { ChatMessage } from "./types";

/*
 * Channel posts: Slack / Teams (Workflows) / Google Chat incoming webhooks.
 * Name and URL are encrypted ("chat_channel:<id>:name|url"); the URL is never
 * returned to the browser.
 */

export const channelCtx = {
  name: (id: string) => `chat_channel:${id}:name`,
  url: (id: string) => `chat_channel:${id}:url`,
};

type Row = typeof schema.chatChannels.$inferSelect;

const isKind = (v: unknown): v is ChannelKind => typeof v === "string" && (CHANNEL_KINDS as readonly string[]).includes(v);

export function parseEvents(raw: string | null): ChannelEvent[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? [...new Set(v.filter(isChannelEvent))] : [];
  } catch {
    return [];
  }
}

const safeDecrypt = (v: string, c: string) => {
  try {
    return decrypt(v, c);
  } catch {
    return null;
  }
};

export async function listChannels(): Promise<ChannelView[]> {
  const rows = await db
    .select({ c: schema.chatChannels, projectName: schema.projects.name })
    .from(schema.chatChannels)
    .leftJoin(schema.projects, eq(schema.chatChannels.projectId, schema.projects.id))
    .orderBy(desc(schema.chatChannels.createdAt));
  return rows.flatMap(({ c, projectName }) => {
    if (!isKind(c.kind)) return [];
    const url = safeDecrypt(c.url, channelCtx.url(c.id));
    return [
      {
        id: c.id,
        kind: c.kind,
        name: safeDecrypt(c.name, channelCtx.name(c.id)) ?? "(unreadable)",
        projectId: c.projectId,
        projectName: c.projectId && projectName ? safeDecrypt(projectName, ctx.projectName(c.projectId)) : null,
        events: parseEvents(c.events),
        active: c.active,
        urlHost: url ? urlHost(url) : "",
        lastStatus: c.lastStatus,
        lastError: c.lastError,
        lastSentAt: c.lastSentAt?.toISOString() ?? null,
      },
    ];
  });
}

export function renderFor(kind: ChannelKind, msg: ChatMessage): unknown {
  return kind === "slack" ? renderSlack(msg) : kind === "teams" ? renderTeams(msg) : renderGchat(msg);
}

/** Posts one message to one channel and records the outcome on the row. Never throws. */
export async function deliverToChannel(row: Row, msg: ChatMessage): Promise<{ ok: boolean; error: string | null }> {
  try {
    if (!isKind(row.kind)) return { ok: false, error: "Unknown channel type." };
    const url = safeDecrypt(row.url, channelCtx.url(row.id));
    if (!url) {
      await record(row.id, null, "The saved URL can't be decrypted. Delete this channel and add it again.");
      return { ok: false, error: "The saved URL can't be decrypted." };
    }
    const r = await safePost(url, JSON.stringify(renderFor(row.kind, msg)));
    // Slack answers 200 "ok"; Teams Workflows 202; Google Chat 200 with the message JSON.
    await record(row.id, r.status, r.ok ? null : r.error);
    return { ok: r.ok, error: r.error };
  } catch (err) {
    console.error("[chat] channel delivery failed", err instanceof Error ? err.message : err);
    return { ok: false, error: "Sending failed." };
  }
}

async function record(id: string, status: number | null, error: string | null) {
  try {
    await db
      .update(schema.chatChannels)
      .set({ lastStatus: status, lastError: error ? error.slice(0, 300) : null, ...(error ? {} : { lastSentAt: new Date() }) })
      .where(eq(schema.chatChannels.id, id));
  } catch {
    /* status is best-effort */
  }
}

/**
 * Active channels that subscribe to any of `events` and cover `projectId`:
 * a project channel only gets its own project; a workspace channel gets every
 * project. Personal tasks (no project) never go to channels.
 */
export async function channelsFor(events: ChannelEvent[], projectId: string | null): Promise<(Row & { matched: ChannelEvent[] })[]> {
  if (!projectId || !events.length) return [];
  const rows = await db
    .select()
    .from(schema.chatChannels)
    .where(
      and(
        eq(schema.chatChannels.active, true),
        or(isNull(schema.chatChannels.projectId), eq(schema.chatChannels.projectId, projectId)),
      ),
    );
  return rows.flatMap((r) => {
    const mine = parseEvents(r.events);
    const matched = events.filter((e) => mine.includes(e));
    return matched.length ? [{ ...r, matched }] : [];
  });
}

/** Cheap check used before doing any work for an event. */
export async function anyActiveChannel(): Promise<boolean> {
  const [row] = await db.select({ id: schema.chatChannels.id }).from(schema.chatChannels).where(eq(schema.chatChannels.active, true)).limit(1);
  return Boolean(row);
}

/* ─── Admin writes ────────────────────────────────────────────────────────── */

export async function insertChannel(input: {
  kind: ChannelKind;
  name: string;
  url: string;
  projectId: string | null;
  events: ChannelEvent[];
  createdById: string;
}): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(schema.chatChannels).values({
    id,
    kind: input.kind,
    name: encrypt(input.name, channelCtx.name(id)),
    url: encrypt(input.url, channelCtx.url(id)),
    projectId: input.projectId,
    events: JSON.stringify(input.events),
    createdById: input.createdById,
  });
  return id;
}

export async function updateChannel(
  id: string,
  patch: { name?: string; url?: string; projectId?: string | null; events?: ChannelEvent[]; active?: boolean },
) {
  const set: Partial<Row> = {};
  if (patch.name !== undefined) set.name = encrypt(patch.name, channelCtx.name(id));
  if (patch.url !== undefined) Object.assign(set, { url: encrypt(patch.url, channelCtx.url(id)), lastStatus: null, lastError: null });
  if (patch.projectId !== undefined) set.projectId = patch.projectId;
  if (patch.events !== undefined) set.events = JSON.stringify(patch.events);
  if (patch.active !== undefined) set.active = patch.active;
  if (Object.keys(set).length) await db.update(schema.chatChannels).set(set).where(eq(schema.chatChannels.id, id));
}

export async function getChannelRow(id: string): Promise<Row | null> {
  const [row] = await db.select().from(schema.chatChannels).where(eq(schema.chatChannels.id, id));
  return row ?? null;
}

export async function deleteChannelRow(id: string) {
  await db.delete(schema.chatChannels).where(eq(schema.chatChannels.id, id));
}
