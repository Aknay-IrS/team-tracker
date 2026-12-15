import "server-only";
import { appUrl } from "../../env";
import { countLinks, devOverrideAllowed, loadEncryptedSetting, loadStatus, saveEncryptedSetting } from "../app-shared";

/*
 * Google Chat app settings, stored encrypted in app_settings.chatGchatApp.
 * The service-account key is write-only: it never leaves the server.
 */

export const GCHAT_CONFIG_KEY = "chatGchatApp";
export const CHAT_ISSUER = "chat@system.gserviceaccount.com";

export type GchatAudienceMode = "project" | "url";

export type ServiceAccount = { clientEmail: string; privateKey: string; privateKeyId: string; projectId: string };

export type StoredGchatConfig = {
  enabled: boolean;
  serviceAccount: ServiceAccount | null;
  /** Cloud project number: the audience of incoming tokens in "project" mode. */
  projectNumber: string;
  /** How Google Chat signs requests: "Project number" (default) or "HTTP endpoint URL" in the Chat API configuration. */
  audienceMode: GchatAudienceMode;
  /** Only people with these email domains are connected (empty: any). */
  allowedDomains: string[];
  /** Development only: base URL of a mock Google server. Ignored in production. */
  devBaseUrl?: string;
};

export type GchatAppView = {
  enabled: boolean;
  hasKey: boolean;
  serviceAccountEmail: string;
  projectNumber: string;
  audienceMode: GchatAudienceMode;
  allowedDomains: string;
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

export const eventsEndpoint = () => `${appUrl()}/api/chat/gchat/events`;

export async function loadGchatConfig(opts?: { fresh?: boolean }): Promise<StoredGchatConfig | null> {
  return (await loadEncryptedSetting<StoredGchatConfig>(GCHAT_CONFIG_KEY, opts)).value;
}

export const saveGchatConfig = (cfg: StoredGchatConfig | null) => saveEncryptedSetting(GCHAT_CONFIG_KEY, cfg);

export const PROJECT_NUMBER = /^[0-9]{6,20}$/;

export function isGchatUsable(c: StoredGchatConfig | null): c is StoredGchatConfig & { serviceAccount: ServiceAccount } {
  if (!c || !c.enabled || !c.serviceAccount) return false;
  return c.audienceMode === "url" || PROJECT_NUMBER.test(c.projectNumber);
}

export function gchatEndpoints(c: Pick<StoredGchatConfig, "devBaseUrl">) {
  const dev = devOverrideAllowed() && c.devBaseUrl ? c.devBaseUrl : null;
  return {
    dev: !!dev,
    /** Keys for tokens with iss chat@system.gserviceaccount.com (project-number audience). */
    chatJwks: `${dev ?? "https://www.googleapis.com"}/service_accounts/v1/jwk/${CHAT_ISSUER}`,
    /** Google's OIDC keys (endpoint-URL audience: Google-signed ID tokens). */
    googleJwks: `${dev ?? "https://www.googleapis.com"}/oauth2/v3/certs`,
    token: `${dev ?? "https://oauth2.googleapis.com"}/token`,
    /** The `aud` of our service-account assertion. Always Google's real token URL, even against a mock. */
    tokenAudience: "https://oauth2.googleapis.com/token",
    chatApi: `${dev ?? "https://chat.googleapis.com"}/v1`,
  };
}

/**
 * Parses a pasted service-account JSON key. Only the fields we need are kept;
 * `token_uri` and other URLs in the file are ignored (we always use Google's).
 */
export function parseServiceAccount(raw: string): { ok: true; value: ServiceAccount } | { ok: false; error: string } {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "That isn't valid JSON. Paste the whole key file you downloaded." };
  }
  if (!j || typeof j !== "object" || j.type !== "service_account") return { ok: false, error: "That isn't a service-account key (its type should be service_account)." };
  const s = (k: string, max: number) => (typeof j[k] === "string" && (j[k] as string).length <= max ? (j[k] as string) : "");
  const clientEmail = s("client_email", 320);
  const privateKey = s("private_key", 8000);
  const privateKeyId = s("private_key_id", 100);
  const projectId = s("project_id", 100);
  if (!/^[^\s@]+@[a-z0-9.-]+\.iam\.gserviceaccount\.com$/i.test(clientEmail)) return { ok: false, error: "The key's client_email is missing or isn't a service account." };
  if (!/^-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----\s*$/.test(privateKey)) return { ok: false, error: "The key's private_key is missing or malformed." };
  return { ok: true, value: { clientEmail, privateKey, privateKeyId, projectId } };
}

export async function gchatView(): Promise<GchatAppView> {
  const { value: c, updatedAt } = await loadEncryptedSetting<StoredGchatConfig>(GCHAT_CONFIG_KEY, { fresh: true });
  const [linkedUsers, status] = await Promise.all([countLinks("gchat"), loadStatus("gchat")]);
  return {
    enabled: c?.enabled ?? false,
    hasKey: !!c?.serviceAccount,
    serviceAccountEmail: c?.serviceAccount?.clientEmail ?? "",
    projectNumber: c?.projectNumber ?? "",
    audienceMode: c?.audienceMode ?? "project",
    allowedDomains: (c?.allowedDomains ?? []).join(", "),
    devBaseUrl: devOverrideAllowed() ? (c?.devBaseUrl ?? "") : "",
    devOverrideAllowed: devOverrideAllowed(),
    active: isGchatUsable(c),
    endpoint: eventsEndpoint(),
    linkedUsers,
    lastError: status.lastError ?? null,
    lastErrorAt: status.lastErrorAt ?? null,
    lastSentAt: status.lastSentAt ?? null,
    updatedAt: updatedAt?.toISOString() ?? null,
  };
}
