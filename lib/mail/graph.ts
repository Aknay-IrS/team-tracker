import "server-only";
import { createHash } from "node:crypto";
import { MailProviderError } from "./errors";
import type { GraphConfig, MailMessage } from "./types";

/**
 * Microsoft 365 / Outlook via Microsoft Graph, OAuth 2.0 client-credentials
 * flow. Plain fetch, no SDK. Requires an app registration with the
 * application permission Mail.Send (admin consented).
 */

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const TOKEN_TIMEOUT_MS = 10_000;
const SEND_TIMEOUT_MS = 15_000;

type CachedToken = { token: string; expiresAt: number };
const g = globalThis as unknown as { __trackerGraphTokens?: Map<string, CachedToken> };
const tokens = (g.__trackerGraphTokens ??= new Map());

const cacheKey = (c: GraphConfig) => createHash("sha256").update(`${c.tenantId}\n${c.clientId}\n${c.clientSecret}`).digest("hex");

export const tokenUrl = (tenantId: string) =>
  `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
export const sendMailUrl = (sender: string) => `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`;

function clip(s: string, n = 400) {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

async function readError(res: Response): Promise<string> {
  let body = "";
  try {
    body = await res.text();
  } catch {}
  try {
    const j = JSON.parse(body) as { error?: string | { code?: string; message?: string }; error_description?: string };
    if (typeof j.error === "object" && j.error) return clip(`${j.error.code ?? res.status}: ${j.error.message ?? ""}`.trim());
    if (j.error_description) return clip(`${j.error ?? res.status}: ${j.error_description.split("\r\n")[0]}`);
  } catch {}
  return clip(`HTTP ${res.status} ${res.statusText}${body ? `: ${body}` : ""}`);
}

function networkError(err: unknown, what: string): MailProviderError {
  const name = err instanceof Error ? err.name : "";
  if (name === "TimeoutError" || name === "AbortError") return new MailProviderError(`${what} timed out.`);
  const msg = err instanceof Error ? err.message : String(err);
  return new MailProviderError(`${what} failed: ${clip(msg, 200)}`);
}

export async function getGraphToken(cfg: GraphConfig, fetchImpl: FetchLike = fetch): Promise<string> {
  const key = cacheKey(cfg);
  const hit = tokens.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.token;

  let res: Response;
  try {
    res = await fetchImpl(tokenUrl(cfg.tenantId), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      }).toString(),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    throw networkError(err, "Getting a Microsoft token");
  }
  if (!res.ok) throw new MailProviderError(`Microsoft sign-in failed (${await readError(res)})`);
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new MailProviderError("Microsoft sign-in returned no access token.");
  // Refresh a minute early.
  const ttl = Math.max(60, Number(j.expires_in ?? 3600)) * 1000 - 60_000;
  tokens.set(key, { token: j.access_token, expiresAt: Date.now() + ttl });
  return j.access_token;
}

export function buildGraphMessage(cfg: GraphConfig, msg: MailMessage) {
  return {
    message: {
      subject: msg.subject,
      body: { contentType: "HTML", content: msg.html },
      toRecipients: [{ emailAddress: { address: msg.to } }],
    },
    saveToSentItems: false,
  };
}

export async function sendViaGraph(cfg: GraphConfig, msg: MailMessage, fetchImpl: FetchLike = fetch): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getGraphToken(cfg, fetchImpl);
    let res: Response;
    try {
      res = await fetchImpl(sendMailUrl(cfg.sender), {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(buildGraphMessage(cfg, msg)),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        cache: "no-store",
      });
    } catch (err) {
      throw networkError(err, "Sending through Microsoft Graph");
    }
    if (res.ok) return; // 202 Accepted
    if (res.status === 401 && attempt === 0) {
      tokens.delete(cacheKey(cfg)); // token revoked or expired early: retry once with a fresh one
      continue;
    }
    const detail = await readError(res);
    const hint =
      res.status === 403
        ? " Check that the app has the Mail.Send application permission with admin consent, and that an application access policy (if any) includes this mailbox."
        : res.status === 404
          ? " Check the sender mailbox address (it must be a licensed mailbox or shared mailbox in this tenant)."
          : "";
    throw new MailProviderError(`Microsoft Graph rejected the message (${detail}).${hint}`);
  }
}

/** Test hook. */
export function clearGraphTokenCache() {
  tokens.clear();
}
