import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Outbound host policy for admin-configured integrations (external database,
 * SMTP server). Admins legitimately point these at private networks, so RFC
 * 1918 ranges are allowed; what is always refused is link-local / cloud
 * metadata space. Loopback is refused in production unless
 * INTEGRATIONS_ALLOW_LOCALHOST=1 (self-hosted installs with a local server).
 */

const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.?$/i;
const BLOCKED_NAMES = new Set(["metadata", "metadata.google.internal", "metadata.goog", "instance-data"]);

function ipv4Parts(ip: string) {
  return ip.split(".").map((n) => Number(n));
}

/** Returns a reason when the address must not be contacted, otherwise null. */
export function blockedAddressReason(ip: string, allowLoopback: boolean): string | null {
  let v4 = ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) v4 = mapped[1];
  if (isIP(v4) === 4) {
    const [a, b] = ipv4Parts(v4);
    if (a === 169 && b === 254) return "link-local / cloud metadata addresses are not allowed";
    if (a === 0) return "this address is not allowed";
    if (a >= 224) return "multicast and reserved addresses are not allowed";
    if (v4 === "100.100.100.200") return "cloud metadata addresses are not allowed";
    if (a === 127 && !allowLoopback) return "localhost is not allowed in production";
    return null;
  }
  const low = ip.toLowerCase();
  if (low === "::") return "this address is not allowed";
  if (low === "::1") return allowLoopback ? null : "localhost is not allowed in production";
  if (/^fe[89ab]/.test(low)) return "link-local addresses are not allowed";
  if (/^ff/.test(low)) return "multicast addresses are not allowed";
  if (low.startsWith("fd00:ec2:")) return "cloud metadata addresses are not allowed";
  return null;
}

export const loopbackAllowed = () =>
  process.env.NODE_ENV !== "production" || process.env.INTEGRATIONS_ALLOW_LOCALHOST === "1";

/** Syntax-only host check (no DNS). */
export function hostSyntaxError(host: string): string | null {
  if (!host) return "Enter a host name.";
  if (host.length > 253) return "That host name is too long.";
  if (BLOCKED_NAMES.has(host.toLowerCase())) return "That host is not allowed.";
  if (isIP(host)) return blockedAddressReason(host, loopbackAllowed()) ? "That address is not allowed." : null;
  if (!HOSTNAME_RE.test(host)) return "That doesn't look like a valid host name.";
  if (/^localhost\.?$/i.test(host) && !loopbackAllowed()) return "localhost is not allowed in production.";
  return null;
}

/**
 * Resolves the host and refuses blocked addresses. Returns a user-safe error
 * or null. DNS has a 5 s budget.
 */
export async function checkHostAllowed(host: string): Promise<string | null> {
  const syntax = hostSyntaxError(host);
  if (syntax) return syntax;
  if (isIP(host)) return null;
  let addrs: { address: string }[];
  try {
    addrs = await Promise.race([
      lookup(host, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000)),
    ]);
  } catch (err) {
    const timeout = err instanceof Error && err.message === "timeout";
    return timeout ? `Looking up ${host} timed out.` : `The host ${host} could not be found (DNS lookup failed).`;
  }
  for (const a of addrs) {
    const reason = blockedAddressReason(a.address, loopbackAllowed());
    if (reason) return `${host} resolves to ${a.address}: ${reason}.`;
  }
  return null;
}
