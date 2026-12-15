import "server-only";
import { checkHostAllowed } from "../mail/host-policy";
import { isProd } from "./config";

/*
 * Outbound URL policy for admin-entered identity provider URLs (custom OIDC
 * issuer and its endpoints, SAML metadata URL, SAML sign-in URL). Same host
 * policy as the other integrations: private networks are allowed (on-prem
 * Keycloak / ADFS), link-local and cloud metadata addresses never are, and
 * loopback only outside production (or with INTEGRATIONS_ALLOW_LOCALHOST=1).
 * HTTPS is required, except plain http to localhost in development.
 */

const LOOPBACK_NAMES = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/i;

export function isDevLoopbackHttp(u: URL): boolean {
  return !isProd && u.protocol === "http:" && LOOPBACK_NAMES.test(u.hostname);
}

/** Syntax only (no DNS): https, or http://localhost in development; no credentials. */
export function urlShapeError(raw: string, what = "The URL"): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return `${what} isn't a valid URL.`;
  }
  if (u.username || u.password) return `${what} must not contain a user name or password.`;
  if (u.protocol !== "https:" && !isDevLoopbackHttp(u)) return `${what} must start with https://.`;
  if (u.hash) return `${what} must not contain a # fragment.`;
  return null;
}

/** Shape plus host policy (resolves DNS). Returns a user-safe error, or null. */
export async function outboundUrlError(raw: string, what = "The URL"): Promise<string | null> {
  const shape = urlShapeError(raw, what);
  if (shape) return shape;
  const host = new URL(raw).hostname.replace(/^\[|\]$/g, "");
  const err = await checkHostAllowed(host);
  return err ? `${what}: ${err.charAt(0).toLowerCase()}${err.slice(1)}` : null;
}

/**
 * GET with the host policy applied, no redirects, a 10 s timeout and a size
 * cap. Throws an Error with a user-safe message.
 */
export async function policyFetchText(url: string, opts: { accept: string; maxBytes: number; what: string }): Promise<string> {
  const bad = await outboundUrlError(url, opts.what);
  if (bad) throw new Error(bad);
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { accept: opts.accept },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error(`Couldn't download ${opts.what.toLowerCase()} (no answer, or it redirected elsewhere).`);
  }
  if (!res.ok) throw new Error(`Downloading ${opts.what.toLowerCase()} failed (HTTP ${res.status}).`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > opts.maxBytes) throw new Error(`${opts.what} is too large.`);
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > opts.maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`${opts.what} is too large.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
