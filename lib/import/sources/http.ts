import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { blockedAddressReason, hostSyntaxError, loopbackAllowed } from "@/lib/mail/host-policy";
import { ImportSourceError } from "../types";

/**
 * Outbound HTTP for admin-entered import sources (Jira Cloud, Tuleap).
 *
 * - https only; plain http only to a loopback host while loopback is allowed
 *   (development, or INTEGRATIONS_ALLOW_LOCALHOST=1).
 * - Every connection goes through a DNS lookup that refuses link-local /
 *   metadata (and, in production, loopback) addresses, so a name can't be
 *   re-pointed between the check and the connection.
 * - Redirects are followed by hand (max 5); each hop is re-checked, and
 *   credentials are only sent to the origin they were meant for.
 * - Per-request timeout, response size cap, bounded retry on 429/502/503/504.
 * - Nothing here logs URLs with secrets, headers or bodies.
 */

export type ServiceLabels = {
  /** "Jira", "Tuleap": used in messages. */
  name: string;
  /** Message for 401. */
  unauthorized: string;
  /** Message for 403. */
  forbidden?: string;
  /** Message for 404. */
  notFound?: string;
};

export type SafeRequestOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  /** Header names (any case) that carry credentials; dropped when a redirect leaves the original origin. */
  secretHeaders?: string[];
  body?: string;
  /** Per attempt. Default 20 s. */
  timeoutMs?: number;
  /** Response body cap. Default 8 MB. */
  maxBytes?: number;
  /** Max redirects to follow. Default 5; 0 refuses redirects. */
  maxRedirects?: number;
  /** Extra rule for redirect targets on another origin (the host policy always applies too). Default: same origin only. */
  allowRedirectTo?: (url: URL) => boolean;
  /** Total time budget including retries. Default 35 s. */
  budgetMs?: number;
  /** Retries on 429/502/503/504. Default 3. */
  maxRetries?: number;
  service: ServiceLabels;
  /** Return non-2xx responses instead of throwing (except retryable ones, which are retried first). */
  allowStatus?: number[];
};

export type SafeResponse = {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  url: string;
};

const DEFAULT_TIMEOUT = 20_000;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_BUDGET = 35_000;
const MAX_SINGLE_WAIT = 10_000;
const RETRYABLE = new Set([429, 502, 503, 504]);
const TLS_ERRORS = new Set([
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "CERT_UNTRUSTED",
  "CERT_REVOKED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "HOSTNAME_MISMATCH",
]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function bareHost(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, "");
}

export function isLoopbackHost(host: string) {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h.endsWith(".localhost") || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h);
}

/** Syntax / scheme / literal-address checks for a URL we are about to contact. Returns a user-safe error or null. */
export function urlPolicyError(url: URL): string | null {
  if (url.username || url.password) return "Don't put a user name or password in the URL.";
  const host = bareHost(url);
  if (url.protocol === "http:") {
    if (!(isLoopbackHost(host) && loopbackAllowed())) return "The address must start with https://.";
  } else if (url.protocol !== "https:") {
    return "The address must start with https://.";
  }
  const syntax = hostSyntaxError(host);
  if (syntax) return syntax;
  return null;
}

/** DNS lookup that refuses blocked addresses (used for every connection, so DNS rebinding can't slip through). */
function guardedLookup(
  hostname: string,
  options: { family?: number | string; all?: boolean; hints?: number },
  callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
) {
  dnsLookup(hostname, { family: options.family as 0 | 4 | 6 | undefined, hints: options.hints, all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err, "");
    const list = addresses as LookupAddress[];
    for (const a of list) {
      const reason = blockedAddressReason(a.address, loopbackAllowed());
      if (reason) {
        const e = new ImportSourceError(`${hostname} resolves to a blocked address: ${reason}.`) as ImportSourceError & {
          code?: string;
        };
        e.code = "EHOSTBLOCKED";
        return callback(e as unknown as NodeJS.ErrnoException, "");
      }
    }
    if (!list.length) return callback(Object.assign(new Error("not found"), { code: "ENOTFOUND" }), "");
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

type RawResult = { status: number; headers: Record<string, string>; body: Buffer };

function rawRequest(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  timeoutMs: number,
  maxBytes: number,
  service: ServiceLabels,
): Promise<RawResult> {
  return new Promise((resolve, reject) => {
    const host = bareHost(url);
    // Literal IPs skip DNS, so check them here.
    if (isIP(host)) {
      const reason = blockedAddressReason(host, loopbackAllowed());
      if (reason) return reject(new ImportSourceError(`That address is not allowed: ${reason}.`));
    }
    const mod = url.protocol === "https:" ? https : http;
    const finalHeaders: Record<string, string> = { "user-agent": "TeamTracker-Import/1.0", ...headers };
    if (body !== undefined) finalHeaders["content-length"] = String(Buffer.byteLength(body));
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const req = mod.request(
      url,
      {
        method,
        headers: finalHeaders,
        lookup: guardedLookup as unknown as typeof dnsLookup,
        // TLS verification stays on (Node default); self-signed certificates are reported, never bypassed.
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const declared = Number(res.headers["content-length"]);
        if (Number.isFinite(declared) && declared > maxBytes) {
          res.destroy();
          return done(() => reject(new ImportSourceError(`${service.name} sent a response that is too large.`)));
        }
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            res.destroy();
            done(() => reject(new ImportSourceError(`${service.name} sent a response that is too large.`)));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          const h: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v !== undefined) h[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
          }
          done(() => resolve({ status: res.statusCode ?? 0, headers: h, body: Buffer.concat(chunks) }));
        });
        res.on("error", (err) => done(() => reject(networkError(err, url, service))));
      },
    );
    const timer = setTimeout(() => {
      req.destroy();
      done(() => reject(new ImportSourceError(`${service.name} took too long to respond.`)));
    }, timeoutMs);
    req.on("error", (err) => done(() => reject(networkError(err, url, service))));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function networkError(err: unknown, url: URL, service: ServiceLabels): ImportSourceError {
  if (err instanceof ImportSourceError) return err;
  const code = (err as { code?: string })?.code ?? "";
  const host = bareHost(url);
  if (TLS_ERRORS.has(code)) return new ImportSourceError(`The ${service.name} server's certificate isn't trusted.`);
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return new ImportSourceError(`The host ${host} could not be found.`);
  if (code === "ECONNREFUSED") return new ImportSourceError(`Couldn't connect to ${host} (connection refused).`);
  if (code === "ECONNRESET" || code === "EPIPE") return new ImportSourceError(`${service.name} closed the connection unexpectedly.`);
  if (code === "ETIMEDOUT" || code === "ENETUNREACH" || code === "EHOSTUNREACH")
    return new ImportSourceError(`Couldn't reach ${host}.`);
  if (/^ERR_TLS|^ERR_SSL|SSL|CERT/.test(code)) return new ImportSourceError(`Couldn't make a secure connection to ${service.name}.`);
  return new ImportSourceError(`Couldn't connect to ${service.name}.`);
}

/** Seconds or HTTP-date → ms, clamped. */
export function retryAfterMs(value: string | undefined, attempt: number): number {
  const fallback = Math.min(1000 * 2 ** attempt, MAX_SINGLE_WAIT);
  if (!value) return fallback;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, Math.min(secs * 1000, MAX_SINGLE_WAIT));
  const at = Date.parse(value);
  if (Number.isFinite(at)) return Math.max(0, Math.min(at - Date.now(), MAX_SINGLE_WAIT));
  return fallback;
}

export function statusError(status: number, service: ServiceLabels): ImportSourceError {
  if (status === 401) return new ImportSourceError(service.unauthorized);
  if (status === 403)
    return new ImportSourceError(service.forbidden ?? `${service.name} says this account doesn't have permission to do that.`);
  if (status === 404) return new ImportSourceError(service.notFound ?? `${service.name} couldn't find that. Check the address.`);
  if (status === 429) return new ImportSourceError(`${service.name} is rate limiting requests. Try again in a few minutes.`);
  if (status >= 500) return new ImportSourceError(`${service.name} had a server error (${status}). Try again later.`);
  return new ImportSourceError(`${service.name} returned an unexpected response (${status}).`);
}

/** Fetch with all the safety rules above. Throws ImportSourceError on any failure. */
export async function safeRequest(input: string | URL, opts: SafeRequestOptions): Promise<SafeResponse> {
  const started = Date.now();
  const budget = opts.budgetMs ?? DEFAULT_BUDGET;
  const maxRetries = opts.maxRetries ?? 3;
  let attempt = 0;
  for (;;) {
    const res = await followRedirects(input, opts, started, budget);
    if (RETRYABLE.has(res.status) && attempt < maxRetries) {
      const wait = retryAfterMs(res.headers["retry-after"], attempt);
      const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT;
      // Only retry if the wait plus a short request still fits the budget.
      if (Date.now() - started + wait + Math.min(timeoutMs, 5_000) < budget) {
        attempt++;
        await sleep(wait);
        continue;
      }
    }
    if (res.status >= 200 && res.status < 300) return res;
    if (opts.allowStatus?.includes(res.status)) return res;
    throw statusError(res.status, opts.service);
  }
}

async function followRedirects(
  input: string | URL,
  opts: SafeRequestOptions,
  started: number,
  budget: number,
): Promise<SafeResponse> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new ImportSourceError("That address isn't a valid URL.");
  }
  const origin = url.origin;
  const secret = new Set((opts.secretHeaders ?? ["authorization"]).map((h) => h.toLowerCase()));
  let headers = { ...(opts.headers ?? {}) };
  let method = opts.method ?? "GET";
  let body = opts.body;
  const maxRedirects = opts.maxRedirects ?? 5;
  for (let hop = 0; ; hop++) {
    const policy = urlPolicyError(url);
    if (policy) throw new ImportSourceError(hop ? `${opts.service.name} redirected to a blocked address: ${policy}` : policy);
    const remaining = budget - (Date.now() - started);
    if (remaining <= 1000) throw new ImportSourceError(`${opts.service.name} took too long to respond.`);
    const timeoutMs = Math.min(opts.timeoutMs ?? DEFAULT_TIMEOUT, remaining);
    const res = await rawRequest(url, method, headers, body, timeoutMs, opts.maxBytes ?? DEFAULT_MAX_BYTES, opts.service);
    if (![301, 302, 303, 307, 308].includes(res.status)) return { ...res, url: url.toString() };
    const location = res.headers["location"];
    if (!location) return { ...res, url: url.toString() };
    if (hop >= maxRedirects) throw new ImportSourceError(`${opts.service.name} redirected too many times.`);
    let next: URL;
    try {
      next = new URL(location, url);
    } catch {
      throw new ImportSourceError(`${opts.service.name} sent an invalid redirect.`);
    }
    if (url.protocol === "https:" && next.protocol === "http:" && !isLoopbackHost(bareHost(next))) {
      throw new ImportSourceError(`${opts.service.name} redirected to an insecure (http) address.`);
    }
    const nextPolicy = urlPolicyError(next);
    if (nextPolicy) throw new ImportSourceError(`${opts.service.name} redirected to a blocked address: ${nextPolicy}`);
    const nextHost = bareHost(next);
    if (isIP(nextHost) && blockedAddressReason(nextHost, loopbackAllowed())) {
      throw new ImportSourceError(`${opts.service.name} redirected to a blocked address.`);
    }
    if (next.origin !== origin) {
      if (!(opts.allowRedirectTo?.(next) ?? false)) {
        throw new ImportSourceError(`${opts.service.name} redirected to another site (${bareHost(next)}), which isn't allowed.`);
      }
      // Never forward credentials to another origin.
      headers = Object.fromEntries(Object.entries(headers).filter(([k]) => !secret.has(k.toLowerCase())));
    }
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
      method = "GET";
      body = undefined;
      headers = Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== "content-type"));
    }
    url = next;
  }
}

/** safeRequest + JSON parse. */
export async function safeJson<T>(input: string | URL, opts: SafeRequestOptions): Promise<{ data: T; headers: Record<string, string>; status: number }> {
  const res = await safeRequest(input, {
    ...opts,
    headers: { accept: "application/json", ...(opts.body !== undefined ? { "content-type": "application/json" } : {}), ...opts.headers },
  });
  const text = res.body.toString("utf8");
  if (res.status === 204 || !text.trim()) return { data: null as T, headers: res.headers, status: res.status };
  try {
    return { data: JSON.parse(text) as T, headers: res.headers, status: res.status };
  } catch {
    throw new ImportSourceError(`${opts.service.name} returned something that isn't JSON. Check the address.`);
  }
}

/** Run async tasks with limited concurrency, preserving order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
