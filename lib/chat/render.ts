import "server-only";
import type { ChatMessage } from "./types";

/*
 * Renders a provider-neutral ChatMessage into each chat tool's format. All
 * text is treated as untrusted (task titles, names) and escaped so it can't
 * add links, mentions (@channel, @all) or formatting.
 */

const MAX_TITLE = 300;
const MAX_TEXT = 2500;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Only absolute http(s) links are ever rendered as buttons. */
export function safeLink(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/* ─── Slack (Block Kit) ───────────────────────────────────────────────────── */

/** Slack's required escaping for text that Slack parses (&, <, >). Stops <!channel>, <@U…> and <url|…> injection. */
export const slackEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Block Kit payload for incoming webhooks and chat.postMessage (add `channel` for the latter). */
export function renderSlack(msg: ChatMessage) {
  const title = clip(msg.title, MAX_TITLE);
  const blocks: Record<string, unknown>[] = [
    // plain_text: shown as typed, never parsed for mentions or links.
    { type: "section", text: { type: "plain_text", text: title, emoji: false } },
  ];
  if (msg.text) blocks.push({ type: "section", text: { type: "plain_text", text: clip(msg.text, MAX_TEXT), emoji: false } });
  const facts = (msg.facts ?? []).slice(0, 10);
  if (facts.length) {
    blocks.push({
      type: "section",
      fields: facts.map(([k, v]) => ({ type: "mrkdwn", text: `*${slackEscape(clip(k, 40))}*\n${slackEscape(clip(v, 200))}` })),
    });
  }
  const link = safeLink(msg.url);
  if (link) {
    blocks.push({
      type: "actions",
      elements: [{ type: "button", text: { type: "plain_text", text: clip(msg.linkLabel ?? "Open", 70) }, url: link }],
    });
  }
  // `text` is the notification fallback; Slack parses it as mrkdwn, so escape it.
  return { text: slackEscape(title), blocks, unfurl_links: false, unfurl_media: false };
}

/* ─── Microsoft Teams (Workflows → Adaptive Card) ─────────────────────────── */

/**
 * Text goes into RichTextBlock → TextRun, which Teams shows as plain text (no
 * markdown parsing), so titles can't add links or formatting.
 */
const run = (text: string, extra: Record<string, unknown> = {}) => ({ type: "TextRun", text, ...extra });

/** The Adaptive Card itself. */
export function adaptiveCard(msg: ChatMessage) {
  const body: Record<string, unknown>[] = [
    { type: "RichTextBlock", inlines: [run(clip(msg.title, MAX_TITLE), { weight: "Bolder", size: "Medium" })] },
  ];
  if (msg.text) body.push({ type: "RichTextBlock", spacing: "Small", inlines: [run(clip(msg.text, MAX_TEXT))] });
  for (const [k, v] of (msg.facts ?? []).slice(0, 10)) {
    body.push({
      type: "RichTextBlock",
      spacing: "Small",
      inlines: [run(`${clip(k, 40)}: `, { weight: "Bolder", isSubtle: true }), run(clip(v, 200))],
    });
  }
  const link = safeLink(msg.url);
  return {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.4",
    body,
    ...(link ? { actions: [{ type: "Action.OpenUrl", title: clip(msg.linkLabel ?? "Open", 70), url: link }] } : {}),
  };
}

/**
 * Body for the Teams Workflows template "Post to a channel when a webhook
 * request is received": a message with one Adaptive Card attachment.
 */
export function renderTeams(msg: ChatMessage) {
  return {
    type: "message",
    attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null, content: adaptiveCard(msg) }],
  };
}

/* ─── Google Chat (cardsV2) ───────────────────────────────────────────────── */

/** Card text widgets accept a small HTML subset: escape it. */
const htmlEscape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Plain `text` in Google Chat parses <users/all> and <url|label>: neutralise angle brackets. */
const gchatPlain = (s: string) => s.replace(/</g, "‹").replace(/>/g, "›");

export function renderGchat(msg: ChatMessage) {
  const widgets: Record<string, unknown>[] = [];
  if (msg.text) widgets.push({ textParagraph: { text: htmlEscape(clip(msg.text, MAX_TEXT)) } });
  for (const [k, v] of (msg.facts ?? []).slice(0, 10)) {
    widgets.push({ decoratedText: { topLabel: htmlEscape(clip(k, 40)), text: htmlEscape(clip(v, 200)), wrapText: true } });
  }
  const link = safeLink(msg.url);
  if (link) widgets.push({ buttonList: { buttons: [{ text: clip(msg.linkLabel ?? "Open", 70), onClick: { openLink: { url: link } } }] } });
  const title = clip(msg.title, MAX_TITLE);
  return {
    text: gchatPlain(title),
    cardsV2: [
      {
        cardId: "team-tracker",
        card: {
          header: { title: gchatPlain(clip(title, 200)) },
          ...(widgets.length ? { sections: [{ widgets }] } : {}),
        },
      },
    ],
  };
}
