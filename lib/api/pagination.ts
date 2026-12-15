import "server-only";
import { badRequest } from "./errors";

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

export type Page<T> = { data: T[]; next_cursor: string | null; has_more: boolean };

/** Reads `?limit=` (1–200, default 50) and `?cursor=` (opaque). */
export function pageParams(url: URL): { limit: number; cursor: { at: string; id: string } | null } {
  const rawLimit = url.searchParams.get("limit");
  let limit = DEFAULT_LIMIT;
  if (rawLimit !== null) {
    if (!/^\d{1,4}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > MAX_LIMIT) {
      throw badRequest(`limit must be a whole number from 1 to ${MAX_LIMIT}.`);
    }
    limit = Number(rawLimit);
  }
  const rawCursor = url.searchParams.get("cursor");
  return { limit, cursor: rawCursor ? decodeCursor(rawCursor) : null };
}

function decodeCursor(raw: string): { at: string; id: string } {
  try {
    const [at, id] = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as [unknown, unknown];
    if (typeof at === "string" && typeof id === "string" && !Number.isNaN(Date.parse(at)) && id.length <= 64) return { at, id };
  } catch {}
  throw badRequest("The cursor is invalid. Use the next_cursor value from the previous page.");
}

const encodeCursor = (at: string, id: string) => Buffer.from(JSON.stringify([at, id])).toString("base64url");

/**
 * Keyset pagination over an already-authorised list. Items are ordered by
 * (`at` descending, `id` descending): newest first, stable while paging because
 * the sort key (a creation time) never changes.
 */
export function paginate<T>(items: T[], key: (item: T) => { at: Date; id: string }, p: ReturnType<typeof pageParams>): {
  items: T[];
  next_cursor: string | null;
  has_more: boolean;
} {
  const keyed = items
    .map((item) => {
      const k = key(item);
      return { item, at: k.at.toISOString(), id: k.id };
    })
    .sort((a, b) => (a.at === b.at ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.at < b.at ? 1 : -1));
  const start = p.cursor
    ? keyed.filter((k) => k.at < p.cursor!.at || (k.at === p.cursor!.at && k.id < p.cursor!.id))
    : keyed;
  const page = start.slice(0, p.limit);
  const hasMore = start.length > p.limit;
  const last = page.at(-1);
  return {
    items: page.map((k) => k.item),
    next_cursor: hasMore && last ? encodeCursor(last.at, last.id) : null,
    has_more: hasMore,
  };
}
