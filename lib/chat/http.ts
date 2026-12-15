import "server-only";
import { checkHostAllowed } from "../mail/host-policy";
import type { ChannelKind } from "./constants";

export const isProd = () => process.env.NODE_ENV === "production";

/* ─── Webhook URL allowlist per chat tool ─────────────────────────────────── */

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Mock servers on this machine, development only. */
const devLoopback = (u: URL) => !isProd() && LOOPBACK.has(u.hostname) && (u.protocol === "http:" || u.protocol === "https:");

/** Teams "Workflows" (Power Automate) webhook hosts. Retired Office 365 connector URLs are refused. */
const TEAMS_HOST_SUFFIXES = [".logic.azure.com", ".environment.api.powerplatform.com", ".logic.azure.us"];

const EXAMPLES: Record<ChannelKind, string> = {
  slack: "https://hooks.slack.com/services/T…/B…/…",
  teams: "https://….environment.api.powerplatform.com/powerautomate/automations/direct/workflows/…",
  gchat: "https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…",
};

/** Syntax + allowlist check for a channel webhook URL. Returns the normalised URL or a user-safe error. */
export function validateWebhookUrl(kind: ChannelKind, raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const bad = (why: string) => ({ ok: false as const, error: `${why} It should look like ${EXAMPLES[kind]}` });
  const s = raw.trim();
  if (!s) return { ok: false, error: "Paste the webhook URL." };
  if (s.length > 2000) return { ok: false, error: "That URL is too long." };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return bad("That isn't a valid URL.");
  }
  if (u.username || u.password) return bad("The URL must not contain a user name or password.");
  if (devLoopback(u)) return { ok: true, url: u.toString() };
  if (u.protocol !== "https:") return bad("The URL must start with https://.");
  if (u.port && u.port !== "443") return bad("That port isn't allowed.");
  const host = u.hostname.toLowerCase();

  if (kind === "slack") {
    if (host === "outlook.office.com" || host.endsWith(".webhook.office.com")) return bad("That's a Teams URL.");
    if (host !== "hooks.slack.com") return bad("Slack webhook URLs are on hooks.slack.com.");
    if (!/^\/services\/[A-Z0-9]+\/[A-Z0-9]+\/[A-Za-z0-9]+$/.test(u.pathname)) return bad("That isn't a Slack incoming-webhook URL.");
  } else if (kind === "gchat") {
    if (host !== "chat.googleapis.com") return bad("Google Chat webhook URLs are on chat.googleapis.com.");
    if (!/^\/v1\/spaces\/[A-Za-z0-9_-]+\/messages$/.test(u.pathname)) return bad("That isn't a Google Chat webhook URL.");
    if (!u.searchParams.get("key") || !u.searchParams.get("token")) return bad("The URL is missing its key or token.");
  } else {
    if (host === "outlook.office.com" || host.endsWith(".webhook.office.com") || host === "outlook.office365.com") {
      return {
        ok: false,
        error:
          "That's an old Office 365 connector URL, which Microsoft has retired. Create the webhook with the Workflows app in Teams instead (steps below).",
      };
    }
    if (!TEAMS_HOST_SUFFIXES.some((sfx) => host.endsWith(sfx))) return bad("Teams Workflows URLs are on logic.azure.com or api.powerplatform.com.");
    if (!/\/workflows\//i.test(u.pathname)) return bad("That isn't a Teams Workflows webhook URL.");
  }
  return { ok: true, url: u.toString() };
}

/** Host of a URL, for display ("hooks.slack.com"). */
export function urlHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/* ─── Outbound POST with timeout, one retry, host policy ──────────────────── */

export type PostResult = {
  ok: boolean;
  status: number | null;
  /** Short, user-safe error (never contains the URL or its secrets). */
  error: string | null;
  json?: unknown;
  retryAfterSec?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function retryAfterSeconds(h: string | null): number | undefined {
  if (!h) return undefined;
  const n = Number(h);
  if (Number.isFinite(n) && n >= 0) return n;
  const t = Date.parse(h);
  return Number.isFinite(t) ? Math.max(0, Math.round((t - Date.now()) / 1000)) : undefined;
}

async function once(url: string, init: RequestInit, timeoutMs: number): Promise<PostResult> {
  try {
    const res = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    const text = await res.text().catch(() => "");
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (res.status >= 300 && res.status < 400) return { ok: false, status: res.status, error: "The server answered with a redirect, which isn't followed." };
    if (!res.ok) {
      const detail = text.replace(/\s+/g, " ").slice(0, 160);
      return {
        ok: false,
        status: res.status,
        error: `HTTP ${res.status}${detail ? `: ${detail}` : ""}`,
        json,
        retryAfterSec: retryAfterSeconds(res.headers.get("retry-after")),
      };
    }
    return { ok: true, status: res.status, error: null, json };
  } catch (err) {
    const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return { ok: false, status: null, error: timeout ? "The request timed out." : "Couldn't connect to the server." };
  }
}

/**
 * POSTs to an admin-configured URL. Checks the host policy first (no cloud
 * metadata / link-local; loopback only in development), never follows
 * redirects, and retries once on a network error, 5xx or 429 (waiting
 * Retry-After up to `maxWaitSec`). Never throws.
 */
export async function safePost(
  url: string,
  body: string,
  opts: { headers?: Record<string, string>; timeoutMs?: number; maxWaitSec?: number; retry?: boolean } = {},
): Promise<PostResult> {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return { ok: false, status: null, error: "Invalid URL." };
  }
  const hostErr = await checkHostAllowed(host);
  if (hostErr) return { ok: false, status: null, error: hostErr };
  const init: RequestInit = {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8", "user-agent": "TeamTracker", ...(opts.headers ?? {}) },
    body,
  };
  const timeout = opts.timeoutMs ?? 8000;
  const first = await once(url, init, timeout);
  if (first.ok || opts.retry === false) return first;
  const retryable = first.status === null || first.status === 429 || first.status >= 500;
  if (!retryable) return first;
  const wait = first.status === 429 ? (first.retryAfterSec ?? 1) : 1;
  if (wait > (opts.maxWaitSec ?? 5)) return first;
  await sleep(wait * 1000);
  return once(url, init, timeout);
}
