import "server-only";
import type { ChatMessage } from "../types";
import { dropTokens, errorText, fetchWithRetry, HttpError } from "../app-shared";
import { teamsBotToken } from "./auth";
import { teamsEndpoints, type StoredTeamsConfig } from "./config";

/** What we store (encrypted) per person to reach them in Teams. */
export type TeamsConversationRef = {
  serviceUrl: string;
  conversationId: string;
  tenantId: string;
  userId?: string;
  aadObjectId?: string;
};

const convUrl = (ref: Pick<TeamsConversationRef, "serviceUrl" | "conversationId">, rest: string) =>
  `${ref.serviceUrl.replace(/\/+$/, "")}/v3/conversations/${encodeURIComponent(ref.conversationId)}${rest}`;

async function call(c: StoredTeamsConfig, url: string, init: RequestInit): Promise<Response> {
  const go = async () =>
    fetchWithRetry(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${await teamsBotToken(c)}`, accept: "application/json" },
    });
  let res = await go();
  if (res.status === 401) {
    // Token revoked or the secret rotated: fetch a fresh one once.
    dropTokens(`teams:${teamsEndpoints(c).token}`);
    res = await go();
  }
  return res;
}

export type TeamsMember = { email: string | null; upn: string | null; aadObjectId: string | null; name: string | null };

/** GET /v3/conversations/{id}/members/{userId}: the person's email / UPN in the tenant. */
export async function getTeamsMember(c: StoredTeamsConfig, ref: TeamsConversationRef, userId: string): Promise<TeamsMember> {
  const res = await call(c, convUrl(ref, `/members/${encodeURIComponent(userId)}`), { method: "GET" });
  if (!res.ok) throw new HttpError(res.status, `Teams member lookup failed (HTTP ${res.status}).`);
  const j = (await res.json()) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" && v.length <= 320 ? v : null);
  return { email: s(j.email), upn: s(j.userPrincipalName), aadObjectId: s(j.aadObjectId), name: s(j.name) };
}

export async function postTeamsActivity(c: StoredTeamsConfig, ref: TeamsConversationRef, activity: Record<string, unknown>): Promise<void> {
  const res = await call(c, convUrl(ref, "/activities"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(activity),
  });
  if (!res.ok) {
    const why = await errorText(res);
    throw new HttpError(res.status, `Teams refused the message (HTTP ${res.status})${why ? `: ${why}` : ""}`);
  }
  await res.body?.cancel().catch(() => {});
}

export const textActivity = (text: string) => ({ type: "message", textFormat: "plain", text });

/** Adaptive Card 1.4 for a ChatMessage. All text is plain (Adaptive Card TextBlocks don't run scripts; markdown is limited). */
export function teamsCardActivity(msg: ChatMessage): Record<string, unknown> {
  const body: Record<string, unknown>[] = [
    { type: "TextBlock", text: escapeMd(msg.title.slice(0, 300)), weight: "Bolder", size: "Medium", wrap: true },
  ];
  if (msg.text) body.push({ type: "TextBlock", text: escapeMd(msg.text.slice(0, 2000)), wrap: true, spacing: "Small" });
  if (msg.facts?.length) {
    body.push({
      type: "FactSet",
      facts: msg.facts.slice(0, 10).map(([title, value]) => ({ title: escapeMd(title.slice(0, 80)), value: escapeMd(value.slice(0, 300)) })),
    });
  }
  const url = safeUrl(msg.url);
  const card = {
    type: "AdaptiveCard",
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    version: "1.4",
    body,
    ...(url ? { actions: [{ type: "Action.OpenUrl", title: (msg.linkLabel || "Open").slice(0, 40), url }] } : {}),
  };
  return {
    type: "message",
    summary: msg.title.slice(0, 200),
    attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: card }],
  };
}

/**
 * Teams renders a markdown subset in TextBlocks and doesn't reliably honour
 * backslash escapes, so user text is neutralised instead: a zero-width space
 * breaks link syntax ("[x](y)") and emphasis markers.
 */
export const escapeMd = (s: string) => s.replace(/\]\(/g, "]​(").replace(/([*_~])/g, "$1​");

export function safeUrl(u: string | undefined): string | null {
  if (!u) return null;
  try {
    const p = new URL(u);
    return p.protocol === "https:" || p.protocol === "http:" ? p.toString() : null;
  } catch {
    return null;
  }
}
