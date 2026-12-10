// Client-safe task/project key helpers. Server code imports these via lib/keys.ts.

/** Valid project key typed by a person: 2–6 uppercase letters. (Backfilled keys like "P1" are grandfathered.) */
export const PROJECT_KEY_RE = /^[A-Z]{2,6}$/;
/** Prefix used for personal tasks (no project): T-1, T-2, … */
export const PERSONAL_PREFIX = "T";

/** `WEB-12`, or `T-7` for a personal task (projectKey null). */
export function formatTaskKey(projectKey: string | null | undefined, number: number): string {
  return `${projectKey || PERSONAL_PREFIX}-${number}`;
}

/**
 * Parses `web-12` / `WEB-12` / `P1-3` / `T-7`. Returns null if malformed.
 * `prefix` is upper-cased; `personal` is true for the `T` prefix.
 */
export function parseTaskKey(key: string): { prefix: string; number: number; personal: boolean } | null {
  const m = /^([A-Z][A-Z0-9]{0,9})-(\d{1,9})$/.exec(key.trim().toUpperCase());
  if (!m) return null;
  const number = Number(m[2]);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  return { prefix: m[1], number, personal: m[1] === PERSONAL_PREFIX };
}

/**
 * Suggests a 2–6 letter key from a project name, avoiding `taken` keys.
 * "Website relaunch" → "WR", "Marketing" → "MAR", "" → "PRJ".
 */
export function suggestProjectKey(name: string, taken: Iterable<string> = []): string {
  const used = new Set([...taken].map((k) => k.toUpperCase()));
  const words = (name.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().match(/[A-Z]+/g) ?? []).filter(Boolean);
  const letters = words.join("");
  let base: string;
  if (!words.length) base = "PRJ";
  else if (words.length >= 2) base = words.slice(0, 4).map((w) => w[0]).join("");
  else base = words[0].slice(0, 3);
  if (base.length < 2) base = (base + letters.slice(1) + "X").slice(0, 2);

  const candidates = [base];
  // Lengthen with the following letters of the (last) word: WR → WRE → WREL, MAR → MARK → …
  const tail = words.length >= 2 ? words[words.length - 1].slice(1) : letters.slice(base.length);
  for (let i = 1; i <= tail.length && base.length + i <= 6; i++) candidates.push(base + tail.slice(0, i));
  // Then vary the last letter: WRA, WRB, …
  const stem = base.slice(0, 5);
  for (let c = 65; c <= 90; c++) candidates.push(stem + String.fromCharCode(c));
  return candidates.find((k) => PROJECT_KEY_RE.test(k) && !used.has(k)) ?? base;
}
