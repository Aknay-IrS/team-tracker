import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import { isProd, safePost } from "./http";
import { renderSlack } from "./render";
import type { ChatMessage, DmProvider, DmResult } from "./types";

/*
 * Personal Slack messages through the workspace's own Slack app (bot token
 * xoxb-…). People are found by email (users.lookupByEmail) and the Slack user
 * id is cached in chat_user_links; chat.postMessage to a user id posts in the
 * app's DM with that person.
 */

const KEY = "chatSlackApp";
const CTX = `setting:${KEY}`;
const STATUS_KEY = "chatSlackStatus";
const linkCtx = (userId: string) => `chat_link:${userId}:slack`;
/** How long "no Slack account with this email" is remembered before asking Slack again. */
const NOT_FOUND_TTL_MS = 24 * 60 * 60 * 1000;

export type SlackConfig = {
  enabled: boolean;
  botToken: string;
  teamId?: string;
  teamName?: string;
  botName?: string;
  /** Development only: base URL of a mock Slack Web API. Ignored in production. */
  apiBase?: string;
};

export type SlackStatus = { lastError?: string; lastErrorAt?: string; lastSentAt?: string };

export type SlackView = {
  configured: boolean;
  enabled: boolean;
  teamName: string | null;
  botName: string | null;
  /** Last 4 characters only. */
  tokenHint: string | null;
  apiBase: string | null;
  status: SlackStatus;
  devOverride: boolean;
};

/* ─── Settings ────────────────────────────────────────────────────────────── */

const g = globalThis as unknown as { __trackerSlackCfg?: { at: number; value: SlackConfig | null } };

export async function loadSlackConfig(fresh = false): Promise<SlackConfig | null> {
  if (!fresh && g.__trackerSlackCfg && Date.now() - g.__trackerSlackCfg.at < 30_000) return g.__trackerSlackCfg.value;
  let value: SlackConfig | null = null;
  try {
    const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY)).limit(1);
    if (row) value = JSON.parse(decrypt(row.value, CTX)) as SlackConfig;
  } catch (err) {
    console.error("[slack] settings unreadable", err instanceof Error ? err.message : err);
  }
  g.__trackerSlackCfg = { at: Date.now(), value };
  return value;
}

export async function saveSlackConfig(cfg: SlackConfig | null) {
  g.__trackerSlackCfg = undefined;
  if (!cfg) {
    await db.delete(schema.appSettings).where(eq(schema.appSettings.key, KEY));
    await db.delete(schema.appSettings).where(eq(schema.appSettings.key, STATUS_KEY));
    await db.delete(schema.chatUserLinks).where(eq(schema.chatUserLinks.provider, "slack"));
    return;
  }
  const value = encrypt(JSON.stringify(cfg), CTX);
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
}

export async function loadSlackStatus(): Promise<SlackStatus> {
  try {
    const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, STATUS_KEY)).limit(1);
    return row ? (JSON.parse(row.value) as SlackStatus) : {};
  } catch {
    return {};
  }
}

async function writeStatus(patch: SlackStatus) {
  try {
    const value = JSON.stringify({ ...(await loadSlackStatus()), ...patch });
    await db
      .insert(schema.appSettings)
      .values({ key: STATUS_KEY, value })
      .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
  } catch {
    /* best-effort */
  }
}

export async function slackView(): Promise<SlackView> {
  const cfg = await loadSlackConfig(true);
  return {
    configured: Boolean(cfg?.botToken),
    enabled: Boolean(cfg?.enabled),
    teamName: cfg?.teamName ?? null,
    botName: cfg?.botName ?? null,
    tokenHint: cfg?.botToken ? cfg.botToken.slice(-4) : null,
    apiBase: !isProd() ? (cfg?.apiBase ?? null) : null,
    status: await loadSlackStatus(),
    devOverride: !isProd(),
  };
}

/** Development-only mock API base: http(s)://localhost|127.0.0.1[:port][/path]. */
export function validDevApiBase(raw: string): string | null {
  if (isProd()) return null;
  try {
    const u = new URL(raw.trim());
    if (!["http:", "https:"].includes(u.protocol) || !["localhost", "127.0.0.1"].includes(u.hostname)) return null;
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

const apiBase = (cfg: SlackConfig) => (!isProd() && cfg.apiBase ? cfg.apiBase : "https://slack.com/api");

/* ─── Web API ─────────────────────────────────────────────────────────────── */

type ApiResult = { ok: true; data: Record<string, unknown> } | { ok: false; error: string; rateLimited?: boolean };

/**
 * Calls one Slack Web API method. JSON body for writes, form encoding for
 * reads (users.lookupByEmail doesn't accept JSON). Waits out a 429 once if
 * Retry-After is 10 s or less.
 */
export async function slackApi(cfg: Pick<SlackConfig, "botToken" | "apiBase">, method: string, params: Record<string, unknown>, json = false): Promise<ApiResult> {
  const url = `${apiBase(cfg as SlackConfig)}/${method}`;
  const body = json
    ? JSON.stringify(params)
    : new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const r = await safePost(url, body, {
    headers: {
      authorization: `Bearer ${cfg.botToken}`,
      "content-type": json ? "application/json; charset=utf-8" : "application/x-www-form-urlencoded",
    },
    maxWaitSec: 10,
  });
  if (r.status === 429) return { ok: false, error: "Slack is rate limiting requests. Try again shortly.", rateLimited: true };
  if (!r.ok) return { ok: false, error: r.status === null ? (r.error ?? "Couldn't reach Slack.") : `Slack answered HTTP ${r.status}.` };
  const data = (r.json ?? {}) as Record<string, unknown>;
  if (data.ok !== true) return { ok: false, error: typeof data.error === "string" ? data.error : "unknown_error" };
  return { ok: true, data };
}

const FRIENDLY: Record<string, string> = {
  invalid_auth: "Slack rejected the token. Copy the Bot User OAuth Token (xoxb-…) again.",
  not_authed: "Slack rejected the token. Copy the Bot User OAuth Token (xoxb-…) again.",
  account_inactive: "The Slack app's token was revoked or the app was uninstalled.",
  token_revoked: "The Slack app's token was revoked. Reinstall the app and paste the new token.",
  missing_scope: "The Slack app is missing a permission. Add the bot scopes listed below and reinstall the app.",
};
export const friendlySlackError = (code: string) => FRIENDLY[code] ?? (code.includes(" ") ? code : `Slack error: ${code}`);

/** auth.test: proves the token works and returns the workspace + bot names. */
export async function slackAuthTest(cfg: Pick<SlackConfig, "botToken" | "apiBase">): Promise<{ ok: true; teamId: string; teamName: string; botName: string } | { ok: false; error: string }> {
  const r = await slackApi(cfg, "auth.test", {});
  if (!r.ok) return { ok: false, error: friendlySlackError(r.error) };
  return { ok: true, teamId: String(r.data.team_id ?? ""), teamName: String(r.data.team ?? ""), botName: String(r.data.user ?? "") };
}

/* ─── Person links (cached Slack user ids) ────────────────────────────────── */

type LinkRef = { slackUserId?: string; teamId?: string; notFoundAt?: string };

async function readLink(userId: string): Promise<LinkRef | null> {
  const [row] = await db
    .select({ ref: schema.chatUserLinks.ref })
    .from(schema.chatUserLinks)
    .where(and(eq(schema.chatUserLinks.userId, userId), eq(schema.chatUserLinks.provider, "slack")));
  if (!row) return null;
  try {
    return JSON.parse(decrypt(row.ref, linkCtx(userId))) as LinkRef;
  } catch {
    return null;
  }
}

async function writeLink(userId: string, ref: LinkRef) {
  const enc = encrypt(JSON.stringify(ref), linkCtx(userId));
  await db
    .insert(schema.chatUserLinks)
    .values({ userId, provider: "slack", ref: enc })
    .onConflictDoUpdate({
      target: [schema.chatUserLinks.userId, schema.chatUserLinks.provider],
      set: { ref: enc, updatedAt: new Date() },
    });
}

async function dropLink(userId: string) {
  await db.delete(schema.chatUserLinks).where(and(eq(schema.chatUserLinks.userId, userId), eq(schema.chatUserLinks.provider, "slack")));
}

/** Slack user id for a Team Tracker user: cached, else users.lookupByEmail. "missing" = no Slack account with that email. */
async function resolveSlackUser(cfg: SlackConfig, user: { id: string; email: string }, force = false): Promise<string | "missing" | "error"> {
  if (!force) {
    const link = await readLink(user.id);
    const sameTeam = !cfg.teamId || !link?.teamId || link.teamId === cfg.teamId;
    if (link?.slackUserId && sameTeam) return link.slackUserId;
    if (link?.notFoundAt && sameTeam && Date.now() - Date.parse(link.notFoundAt) < NOT_FOUND_TTL_MS) return "missing";
  }
  const r = await slackApi(cfg, "users.lookupByEmail", { email: user.email });
  if (!r.ok) {
    if (r.error === "users_not_found") {
      await writeLink(user.id, { notFoundAt: new Date().toISOString(), teamId: cfg.teamId });
      return "missing";
    }
    await writeStatus({ lastError: friendlySlackError(r.error), lastErrorAt: new Date().toISOString() });
    return "error";
  }
  const u = (r.data.user ?? {}) as { id?: unknown; deleted?: unknown; is_bot?: unknown };
  if (typeof u.id !== "string" || u.deleted === true || u.is_bot === true) {
    await writeLink(user.id, { notFoundAt: new Date().toISOString(), teamId: cfg.teamId });
    return "missing";
  }
  await writeLink(user.id, { slackUserId: u.id, teamId: cfg.teamId });
  return u.id;
}

const STALE_USER = new Set(["channel_not_found", "user_not_found", "user_disabled", "cannot_dm_bot"]);

async function postDm(cfg: SlackConfig, slackUserId: string, msg: ChatMessage) {
  return slackApi(cfg, "chat.postMessage", { channel: slackUserId, ...renderSlack(msg) }, true);
}

export async function sendSlackDm(user: { id: string; email: string; name: string }, msg: ChatMessage): Promise<DmResult> {
  try {
    const cfg = await loadSlackConfig();
    if (!cfg?.enabled || !cfg.botToken) return "not_configured";
    let target = await resolveSlackUser(cfg, user);
    if (target === "missing") return "not_linked";
    if (target === "error") return "failed";
    let r = await postDm(cfg, target, msg);
    if (!r.ok && STALE_USER.has(r.error)) {
      // Cached id went stale (person left / re-joined): look them up once more.
      await dropLink(user.id);
      target = await resolveSlackUser(cfg, user, true);
      if (target === "missing") return "not_linked";
      if (target === "error") return "failed";
      r = await postDm(cfg, target, msg);
    }
    if (!r.ok) {
      await writeStatus({ lastError: friendlySlackError(r.error), lastErrorAt: new Date().toISOString() });
      return "failed";
    }
    await writeStatus({ lastSentAt: new Date().toISOString() });
    return "sent";
  } catch (err) {
    console.error("[slack] DM failed", err instanceof Error ? err.message : err);
    return "failed";
  }
}

export const slackDmProvider: DmProvider = {
  id: "slack",
  isConfigured: async () => {
    const cfg = await loadSlackConfig();
    return Boolean(cfg?.enabled && cfg.botToken);
  },
  send: sendSlackDm,
};
