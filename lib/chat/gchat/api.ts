import "server-only";
import type { ChatMessage } from "../types";
import { dropTokens, errorText, fetchWithRetry, HttpError } from "../app-shared";
import { gchatBotToken } from "./auth";
import { gchatEndpoints, type ServiceAccount, type StoredGchatConfig } from "./config";

/** What we store (encrypted) per person: their direct-message space with the app. */
export type GchatSpaceRef = { space: string; userName?: string };

export const SPACE_NAME = /^spaces\/[A-Za-z0-9_-]{1,128}$/;

export async function postGchatMessage(
  c: StoredGchatConfig & { serviceAccount: ServiceAccount },
  space: string,
  message: Record<string, unknown>,
): Promise<void> {
  if (!SPACE_NAME.test(space)) throw new Error("Invalid space name.");
  const url = `${gchatEndpoints(c).chatApi}/${space}/messages`;
  const go = async () =>
    fetchWithRetry(url, {
      method: "POST",
      headers: { authorization: `Bearer ${await gchatBotToken(c)}`, "content-type": "application/json; charset=utf-8", accept: "application/json" },
      body: JSON.stringify(message),
    });
  let res = await go();
  if (res.status === 401) {
    dropTokens(`gchat:${gchatEndpoints(c).token}`);
    res = await go();
  }
  if (!res.ok) {
    const why = await errorText(res);
    throw new HttpError(res.status, `Google Chat refused the message (HTTP ${res.status})${why ? `: ${why}` : ""}`);
  }
  await res.body?.cancel().catch(() => {});
}

/** Chat cardsV2 message for a ChatMessage. Text widgets get HTML-escaped plain text. */
export function gchatCardMessage(msg: ChatMessage): Record<string, unknown> {
  const widgets: Record<string, unknown>[] = [];
  if (msg.text) widgets.push({ textParagraph: { text: escapeHtml(msg.text.slice(0, 2000)) } });
  for (const [label, value] of (msg.facts ?? []).slice(0, 10)) {
    widgets.push({ decoratedText: { topLabel: escapeHtml(label.slice(0, 80)), text: escapeHtml(value.slice(0, 300)) } });
  }
  const url = safeUrl(msg.url);
  if (url) {
    widgets.push({ buttonList: { buttons: [{ text: (msg.linkLabel || "Open").slice(0, 40), onClick: { openLink: { url } } }] } });
  }
  return {
    // Plain-text fallback for notifications and clients without cards.
    text: plain(msg.title.slice(0, 300)),
    cardsV2: [
      {
        cardId: "tt",
        card: {
          header: { title: msg.title.slice(0, 200) },
          ...(widgets.length ? { sections: [{ widgets }] } : {}),
        },
      },
    ],
  };
}

export const textMessage = (text: string) => ({ text });

/** Chat text supports *bold*, _italic_, <url|label> and @mentions; neutralise those in user text. */
const plain = (s: string) => s.replace(/[<>]/g, (ch) => (ch === "<" ? "‹" : "›")).replace(/([*_~`])/g, "$1​");

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function safeUrl(u: string | undefined): string | null {
  if (!u) return null;
  try {
    const p = new URL(u);
    return p.protocol === "https:" || p.protocol === "http:" ? p.toString() : null;
  } catch {
    return null;
  }
}
