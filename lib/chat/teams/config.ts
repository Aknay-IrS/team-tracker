import "server-only";
import { appUrl } from "../../env";
import { countLinks, devOverrideAllowed, isLoopbackUrl, loadEncryptedSetting, loadStatus, saveEncryptedSetting } from "../app-shared";

/*
 * Microsoft Teams bot settings, stored encrypted in app_settings.chatTeamsBot.
 * The client secret is write-only: it never leaves the server.
 */

export const TEAMS_CONFIG_KEY = "chatTeamsBot";
export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type StoredTeamsConfig = {
  enabled: boolean;
  appId: string;
  tenantId: string;
  clientSecret: string;
  /** Development only: base URL of a mock Bot Framework / Entra server. Ignored in production. */
  devBaseUrl?: string;
  /** Bumped on every save, so a new app package version can be uploaded to Teams. */
  revision?: number;
};

export type TeamsBotView = {
  enabled: boolean;
  appId: string;
  tenantId: string;
  hasSecret: boolean;
  devBaseUrl: string;
  devOverrideAllowed: boolean;
  active: boolean;
  endpoint: string;
  linkedUsers: number;
  lastError: string | null;
  lastErrorAt: string | null;
  lastSentAt: string | null;
  updatedAt: string | null;
};

export const messagingEndpoint = () => `${appUrl()}/api/chat/teams/messages`;

export async function loadTeamsConfig(opts?: { fresh?: boolean }): Promise<StoredTeamsConfig | null> {
  return (await loadEncryptedSetting<StoredTeamsConfig>(TEAMS_CONFIG_KEY, opts)).value;
}

export const saveTeamsConfig = (cfg: StoredTeamsConfig | null) => saveEncryptedSetting(TEAMS_CONFIG_KEY, cfg);

export function isTeamsUsable(c: StoredTeamsConfig | null): c is StoredTeamsConfig {
  return !!c && c.enabled && GUID.test(c.appId) && GUID.test(c.tenantId) && !!c.clientSecret;
}

/** Endpoints, with the development-only mock override applied. */
export function teamsEndpoints(c: Pick<StoredTeamsConfig, "tenantId" | "devBaseUrl">) {
  const dev = devOverrideAllowed() && c.devBaseUrl ? c.devBaseUrl : null;
  const tid = c.tenantId.toLowerCase();
  return {
    dev: !!dev,
    /** Bot Framework OpenID configuration (lists the channel signing keys). */
    botOpenId: `${dev ?? "https://login.botframework.com"}/v1/.well-known/openidconfiguration`,
    botJwksHosts: dev ? [new URL(dev).host] : ["login.botframework.com"],
    /** Entra signing keys, for single-tenant bots whose tokens come from the tenant. */
    entraJwks: `${dev ?? "https://login.microsoftonline.com"}/${tid}/discovery/v2.0/keys`,
    token: `${dev ?? "https://login.microsoftonline.com"}/${tid}/oauth2/v2.0/token`,
  };
}

/**
 * The Bot Connector service URL (from the incoming activity) we'll later send
 * to. It must be https on a Microsoft host; development also allows
 * http://localhost for mock servers.
 */
export function checkServiceUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 300) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password || u.search || u.hash) return null;
  if (devOverrideAllowed() && isLoopbackUrl(u) && (u.protocol === "http:" || u.protocol === "https:")) return normalizeServiceUrl(u);
  if (u.protocol !== "https:" || (u.port && u.port !== "443")) return null;
  const h = u.hostname.toLowerCase();
  const ok =
    h === "smba.trafficmanager.net" ||
    h.endsWith(".botframework.com") ||
    h.endsWith(".botframework.us") ||
    h.endsWith(".botframework.azure.us") ||
    h.endsWith(".teams.microsoft.com") ||
    h.endsWith(".teams.microsoft.us");
  return ok ? normalizeServiceUrl(u) : null;
}

const normalizeServiceUrl = (u: URL) => u.toString().replace(/\/+$/, "") + "/";

export async function teamsView(): Promise<TeamsBotView> {
  const { value: c, updatedAt } = await loadEncryptedSetting<StoredTeamsConfig>(TEAMS_CONFIG_KEY, { fresh: true });
  const [linkedUsers, status] = await Promise.all([countLinks("teams"), loadStatus("teams")]);
  return {
    enabled: c?.enabled ?? false,
    appId: c?.appId ?? "",
    tenantId: c?.tenantId ?? "",
    hasSecret: !!c?.clientSecret,
    devBaseUrl: devOverrideAllowed() ? (c?.devBaseUrl ?? "") : "",
    devOverrideAllowed: devOverrideAllowed(),
    active: isTeamsUsable(c),
    endpoint: messagingEndpoint(),
    linkedUsers,
    lastError: status.lastError ?? null,
    lastErrorAt: status.lastErrorAt ?? null,
    lastSentAt: status.lastSentAt ?? null,
    updatedAt: updatedAt?.toISOString() ?? null,
  };
}
