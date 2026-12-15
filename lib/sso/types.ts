// Client-safe single sign-on types (no secrets in the *View types).

/** Built-in OpenID Connect providers with fixed issuers. */
export type BuiltinOidcId = "google" | "microsoft";
/** Every provider that uses the OpenID Connect flow under /api/auth/sso/<id>/…. */
export type OidcProviderId = BuiltinOidcId | "oidc";
/** Every sign-in option, including SAML 2.0 (/api/auth/saml/…). */
export type SsoProviderId = OidcProviderId | "saml";

export const BUILTIN_OIDC: BuiltinOidcId[] = ["google", "microsoft"];
export const ALL_SSO: SsoProviderId[] = ["google", "microsoft", "oidc", "saml"];

export const SSO_PROVIDERS: { id: BuiltinOidcId; label: string }[] = [
  { id: "google", label: "Google" },
  { id: "microsoft", label: "Microsoft" },
];

/** Label of a built-in provider. Custom providers carry their own display name. */
export const ssoLabel = (id: BuiltinOidcId) => (id === "google" ? "Google" : "Microsoft");

export const isBuiltinOidc = (v: unknown): v is BuiltinOidcId => v === "google" || v === "microsoft";
export const isOidcProvider = (v: unknown): v is OidcProviderId => isBuiltinOidc(v) || v === "oidc";
export const isAnySsoProvider = (v: unknown): v is SsoProviderId => isOidcProvider(v) || v === "saml";

/** Where the login button points. */
export const ssoStartPath = (id: SsoProviderId) => (id === "saml" ? "/api/auth/saml/login" : `/api/auth/sso/${id}/start`);

/** A button on the login page. */
export type SsoButton = { id: SsoProviderId; label: string };

/** What is stored (encrypted) per built-in provider in app_settings.ssoConfig. */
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

/** A custom OpenID Connect provider (Okta, Auth0, Keycloak, OneLogin, JumpCloud, Ping, Authentik, …). */
export type StoredCustomOidc = {
  enabled: boolean;
  displayName: string;
  /** Exact issuer; discovery is at `${issuer}/.well-known/openid-configuration`. */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Space-separated, always includes "openid". */
  scopes: string;
  /** Required: custom providers may not check who owns an address. */
  allowedDomains: string[];
  /** Refuse ID tokens unless `email_verified` is true. */
  requireEmailVerified: boolean;
  /** How the client secret is sent to the token endpoint (OIDC default: HTTP Basic). */
  tokenAuth: TokenAuthMethod;
};

export type TokenAuthMethod = "client_secret_basic" | "client_secret_post";

/** SAML 2.0 identity provider (ADFS, Okta, Entra, OneLogin, Ping, Shibboleth, Google Workspace…). */
export type StoredSaml = {
  enabled: boolean;
  displayName: string;
  /** IdP single sign-on URL (HTTP-Redirect binding). */
  idpSsoUrl: string;
  /** IdP entity ID: the expected <Issuer>. */
  idpEntityId: string;
  /** PEM signing certificates (1 or 2, for rollover). */
  idpCerts: string[];
  /** Attribute holding the email; blank = NameID (emailAddress format), then common email attributes. */
  emailAttribute: string;
  allowedDomains: string[];
  /** Sign AuthnRequests with this app's own key. */
  signRequests: boolean;
  /** This app's SAML signing key pair, generated on first need. The key never leaves the server. */
  spKey?: string;
  spCert?: string;
};

export type StoredSsoConfig = Partial<Record<BuiltinOidcId, StoredSsoProvider>> & {
  oidc?: StoredCustomOidc;
  saml?: StoredSaml;
};

/** Safe to send to the browser. */
export type SsoProviderView = {
  id: BuiltinOidcId;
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

export type CustomOidcView = {
  enabled: boolean;
  displayName: string;
  issuer: string;
  clientId: string;
  hasSecret: boolean;
  scopes: string;
  allowedDomains: string;
  requireEmailVerified: boolean;
  tokenAuth: TokenAuthMethod;
  active: boolean;
  redirectUri: string;
};

export type CertInfo = { subject: string; fingerprint: string; validTo: string; expired: boolean };

export type SamlView = {
  enabled: boolean;
  displayName: string;
  idpSsoUrl: string;
  idpEntityId: string;
  /** IdP certificates are public; shown so the admin can compare fingerprints. */
  idpCerts: string[];
  certInfo: CertInfo[];
  emailAttribute: string;
  allowedDomains: string;
  signRequests: boolean;
  /** This app's public signing certificate (PEM), when one was generated. */
  spCert: string;
  active: boolean;
  spEntityId: string;
  acsUrl: string;
  metadataUrl: string;
};

export type SsoView = {
  providers: Record<BuiltinOidcId, SsoProviderView>;
  oidc: CustomOidcView;
  saml: SamlView;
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

export type CustomOidcInput = {
  enabled: boolean;
  displayName: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  allowedDomains: string;
  requireEmailVerified: boolean;
  tokenAuth: TokenAuthMethod;
};

export type SamlInput = {
  enabled: boolean;
  displayName: string;
  idpSsoUrl: string;
  idpEntityId: string;
  /** PEM text; may hold up to two certificates. */
  idpCerts: string;
  emailAttribute: string;
  allowedDomains: string;
  signRequests: boolean;
};

/** ?sso_error=… codes shown on /login. */
export type SsoErrorCode = "denied" | "expired" | "cancelled" | "unavailable" | "rate";

/** `name` is the provider's display name, when the login page knows it. */
export function ssoErrorMessage(code: string, provider: string, name?: string | null): string | null {
  const label = name || (isBuiltinOidc(provider) ? ssoLabel(provider) : "single sign-on");
  switch (code) {
    case "denied":
      return `We couldn't sign you in with ${label}. Use your password, or ask an admin to add you.`;
    case "expired":
      return "That sign-in attempt expired or was already used. Please try again.";
    case "cancelled":
      return `Sign-in with ${label} was cancelled.`;
    case "unavailable":
      return `Sign-in with ${label} isn't available right now. Use your password.`;
    case "rate":
      return "Too many requests from your network. Please wait a few minutes and try again.";
    default:
      return null;
  }
}
