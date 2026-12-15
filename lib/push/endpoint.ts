// Push subscription endpoint policy (no server-only imports so it is unit-testable).
//
// A subscription is supplied by the browser, but a forged one could point the
// server at any URL (SSRF). Only the real browser push services are accepted,
// over HTTPS on the default port. In development, http://localhost is also
// accepted so a local mock push service can be used in tests.

const PUSH_HOSTS: (string | RegExp)[] = [
  "fcm.googleapis.com", // Chrome, Edge (Android), Opera, Samsung Internet
  "android.googleapis.com",
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^[a-z0-9-]+\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+(\.[a-z0-9-]+)*\.notify\.windows\.com$/, // Edge on Windows (WNS)
  "web.push.apple.com", // Safari / iOS
  /^[a-z0-9-]+(\.[a-z0-9-]+)*\.push\.apple\.com$/,
];

const MAX_LEN = 1024;

/** Returns null when the endpoint is acceptable, otherwise a user-safe error. */
export function pushEndpointError(raw: string, opts: { dev?: boolean } = {}): string | null {
  const dev = opts.dev ?? process.env.NODE_ENV !== "production";
  if (typeof raw !== "string" || !raw || raw.length > MAX_LEN) return "That push subscription isn't valid.";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "That push subscription isn't valid.";
  }
  if (url.username || url.password || url.hash) return "That push subscription isn't valid.";
  if (dev && url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) return null;
  if (url.protocol !== "https:" || url.port !== "") return "This browser's push service isn't supported.";
  const host = url.hostname.toLowerCase();
  const ok = PUSH_HOSTS.some((h) => (typeof h === "string" ? host === h : h.test(host)));
  return ok ? null : "This browser's push service isn't supported.";
}

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

function b64urlLength(value: string): number {
  if (!B64URL.test(value)) return -1;
  const s = value.replace(/=+$/, "");
  return Math.floor((s.length * 3) / 4);
}

/** p256dh must be an uncompressed P-256 point (65 bytes), auth a 16-byte secret. */
export function pushKeysError(p256dh: string, auth: string): string | null {
  if (b64urlLength(p256dh) !== 65 || !/^B/.test(p256dh)) return "That push subscription isn't valid.";
  if (b64urlLength(auth) !== 16) return "That push subscription isn't valid.";
  return null;
}
