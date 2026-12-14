// Client-safe single sign-on types (no secrets in the *View types).

export type SsoProviderId = "google" | "microsoft";

export const SSO_PROVIDERS: { id: SsoProviderId; label: string }[] = [
  { id: "google", label: "Google" },
  { id: "microsoft", label: "Microsoft" },
];

export const ssoLabel = (id: SsoProviderId) => (id === "google" ? "Google" : "Microsoft");

export const isSsoProvider = (v: unknown): v is SsoProviderId => v === "google" || v === "microsoft";

/** What is stored (encrypted) per provider in app_settings.ssoConfig. */
export type StoredSsoProvider = {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  /** Microsoft only: the Directory (tenant) ID, a GUID. */
  tenantId?: string;
  /** Lower-case domains without "@". Required for Microsoft, optional for Google. */
  allowedDomains: string[];
  /** Development only: point the provider at a local mock issuer. Ignored in production. */
  devIssuer?: string;
};

export type StoredSsoConfig = Partial<Record<SsoProviderId, StoredSsoProvider>>;

/** Safe to send to the browser. */
export type SsoProviderView = {
  id: SsoProviderId;
  enabled: boolean;
  clientId: string;
  hasSecret: boolean;
  tenantId: string;
  allowedDomains: string;
  devIssuer: string;
  /** Where the active config comes from. */
  source: "settings" | "env" | "none";
  /** Whether sign-in with this provider is offered on the login page right now. */
  active: boolean;
  redirectUri: string;
};

export type SsoView = {
  providers: Record<SsoProviderId, SsoProviderView>;
  /** The issuer override field is only accepted outside production. */
  devOverrideAllowed: boolean;
  updatedAt: string | null;
};

/** Form input. An empty clientSecret means "keep the saved one". */
export type SsoProviderInput = {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  tenantId: string;
  allowedDomains: string;
  devIssuer: string;
};

/** ?sso_error=… codes shown on /login. */
export type SsoErrorCode = "denied" | "expired" | "cancelled" | "unavailable" | "rate";

export function ssoErrorMessage(code: string, provider: string): string | null {
  const name = isSsoProvider(provider) ? ssoLabel(provider) : "single sign-on";
  switch (code) {
    case "denied":
      return `We couldn't sign you in with ${name}. Use your password, or ask an admin to add you.`;
    case "expired":
      return "That sign-in attempt expired or was already used. Please try again.";
    case "cancelled":
      return `Sign-in with ${name} was cancelled.`;
    case "unavailable":
      return `Sign-in with ${name} isn't available right now. Use your password.`;
    case "rate":
      return "Too many requests from your network. Please wait a few minutes and try again.";
    default:
      return null;
  }
}
