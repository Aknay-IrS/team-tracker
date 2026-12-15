import "server-only";
import { checkHostAllowed, hostSyntaxError } from "@/lib/mail/host-policy";

const isDev = () => process.env.NODE_ENV === "development";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Syntax and scheme rules for a webhook URL. https only; plain http is accepted
 * for localhost in development (local receivers while testing). No credentials
 * in the URL, default or explicit port.
 */
export function webhookUrlSyntaxError(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return "Enter a full URL, starting with https://";
  }
  if (raw.length > 2000) return "That URL is too long.";
  if (u.username || u.password) return "Don't put a user name or password in the URL. Verify requests with the signing secret instead.";
  const host = u.hostname.toLowerCase();
  if (u.protocol === "http:") {
    if (!(isDev() && LOCAL_HOSTS.has(host))) return "The URL must start with https:// (plain http is only allowed for localhost in development).";
  } else if (u.protocol !== "https:") {
    return "The URL must start with https://";
  }
  const bare = host.replace(/^\[|\]$/g, "");
  return hostSyntaxError(bare);
}

/**
 * Full check, run when saving and again before every delivery (DNS can change):
 * syntax + the shared outbound host policy (no link-local / cloud metadata
 * addresses; no loopback in production unless INTEGRATIONS_ALLOW_LOCALHOST=1).
 */
export async function checkWebhookUrl(raw: string): Promise<string | null> {
  const syntax = webhookUrlSyntaxError(raw);
  if (syntax) return syntax;
  const host = new URL(raw.trim()).hostname.replace(/^\[|\]$/g, "");
  return checkHostAllowed(host);
}

/** For display: origin + path, without the query string (which may carry tokens). */
export function displayUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname}${u.search ? "?…" : ""}`;
  } catch {
    return "(invalid URL)";
  }
}
