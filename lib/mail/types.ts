// Client-safe mail types (no secrets in the *View types).

export type MailMessage = { to: string; subject: string; html: string; text: string };

export type MailProvider = "default" | "graph" | "smtp";
export type SmtpSecurity = "starttls" | "tls";

export type GraphConfig = { tenantId: string; clientId: string; clientSecret: string; sender: string };
export type SmtpConfig = {
  host: string;
  port: number;
  security: SmtpSecurity;
  username: string;
  password: string;
  from: string;
};

/** What is stored (encrypted) in app_settings.mailConfig. */
export type StoredMailConfig = { provider: MailProvider; graph?: GraphConfig; smtp?: SmtpConfig };

/** Safe to send to the browser: secrets replaced by flags. */
export type MailConfigView = {
  provider: MailProvider;
  graph: { tenantId: string; clientId: string; sender: string; hasSecret: boolean };
  smtp: { host: string; port: number; security: SmtpSecurity; username: string; from: string; hasPassword: boolean };
  /** What "default" resolves to in this deployment. */
  envFallback: "resend" | "console";
  updatedAt: string | null;
};

/** Form input. Empty secret fields mean "keep the stored value". */
export type MailConfigInput = {
  provider: MailProvider;
  graph: { tenantId: string; clientId: string; clientSecret: string; sender: string };
  smtp: { host: string; port: number; security: SmtpSecurity; username: string; password: string; from: string };
};
