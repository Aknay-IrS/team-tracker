// Client-safe helpers for @mention tokens.
//
// Stored form:  "Thanks @[Asha Rao](0b7c…-uuid), can you check?"
// Editor form:  "Thanks @Asha Rao, can you check?" plus the list of picked people.

export type MentionPerson = { id: string; name: string };

export type BodyPart = { type: "text"; text: string } | { type: "mention"; id: string; name: string };

const UUID_SRC = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
/** `@[Name](uuid)`; names can't contain brackets or newlines. */
const tokenRe = () => new RegExp(`@\\[([^\\[\\]\\n]{1,120})\\]\\((${UUID_SRC})\\)`, "g");

/** Names inside a token: strip characters that would break the token syntax. */
export const tokenName = (name: string) => name.replace(/[[\]()\n\r]/g, "").trim().slice(0, 120) || "Someone";

export const mentionToken = (p: MentionPerson) => `@[${tokenName(p.name)}](${p.id.toLowerCase()})`;

/** Unique, lower-cased user ids mentioned in a stored body (in order of appearance). */
export function parseMentionIds(body: string): string[] {
  const ids: string[] = [];
  for (const m of body.matchAll(tokenRe())) {
    const id = m[2].toLowerCase();
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** Splits a stored body into text and mention parts for rendering. */
export function splitBody(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  let last = 0;
  for (const m of body.matchAll(tokenRe())) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ type: "text", text: body.slice(last, at) });
    parts.push({ type: "mention", name: m[1], id: m[2].toLowerCase() });
    last = at + m[0].length;
  }
  if (last < body.length) parts.push({ type: "text", text: body.slice(last) });
  return parts;
}

/** Replaces tokens whose id fails `keep` with plain "@Name" text. */
export function stripMentions(body: string, keep: (id: string) => boolean): string {
  return body.replace(tokenRe(), (all, name: string, id: string) => (keep(id.toLowerCase()) ? all : `@${name}`));
}

/** Text as the reader sees it (tokens shown as "@Name"); used for length limits. */
export const plainText = (body: string) => stripMentions(body, () => false);

/** Stored body → editor text + the people already mentioned. */
export function toEditor(body: string): { text: string; picked: MentionPerson[] } {
  const picked: MentionPerson[] = [];
  const text = body.replace(tokenRe(), (_all, name: string, id: string) => {
    if (!picked.some((p) => p.id === id.toLowerCase())) picked.push({ id: id.toLowerCase(), name });
    return `@${name}`;
  });
  return { text, picked };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Editor text → stored body: every "@Name" of a picked person (still present in the
 * text) becomes a token. Longer names win so "@Asha Rao" beats "@Asha".
 */
export function toStorage(text: string, picked: MentionPerson[]): string {
  const people = [...picked].filter((p) => tokenName(p.name)).sort((a, b) => b.name.length - a.name.length);
  if (!people.length) return text;
  const byName = new Map(people.map((p) => [`@${tokenName(p.name)}`.toLowerCase(), p]));
  const re = new RegExp(
    `(^|[^\\p{L}\\p{N}_@])(${people.map((p) => escapeRe(`@${tokenName(p.name)}`)).join("|")})(?![\\p{L}\\p{N}_])`,
    "giu",
  );
  return text.replace(re, (_all, pre: string, mention: string) => {
    const p = byName.get(mention.toLowerCase());
    return p ? `${pre}${mentionToken(p)}` : `${pre}${mention}`;
  });
}
