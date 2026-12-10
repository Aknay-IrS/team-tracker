import "server-only";
import { isIP } from "node:net";
import nodemailer from "nodemailer";
import { appName } from "../env";
import { MailProviderError } from "./errors";
import type { MailMessage, SmtpConfig } from "./types";

/** SMTP (in-house Exchange, Gmail, Zoho, …) via nodemailer. TLS is always required. */
export function smtpTransportOptions(cfg: SmtpConfig) {
  return {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.security === "tls", // implicit TLS (usually 465)
    requireTLS: cfg.security === "starttls", // refuse to continue without STARTTLS (usually 587)
    auth: cfg.username ? { user: cfg.username, pass: cfg.password } : undefined,
    tls: { minVersion: "TLSv1.2" as const, ...(isIP(cfg.host) ? {} : { servername: cfg.host }) },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    dnsTimeout: 5_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

export async function sendViaSmtp(cfg: SmtpConfig, msg: MailMessage): Promise<void> {
  const transport = nodemailer.createTransport(smtpTransportOptions(cfg));
  try {
    await transport.sendMail({
      from: { name: appName(), address: cfg.from },
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
    });
  } catch (err) {
    const e = err as { message?: string; code?: string; response?: string };
    const parts = [e.code, e.response ?? e.message].filter(Boolean).join(": ");
    const text = (parts || "Unknown SMTP error").replace(/\s+/g, " ").slice(0, 400);
    throw new MailProviderError(`SMTP sending failed (${text}).`);
  } finally {
    transport.close();
  }
}
