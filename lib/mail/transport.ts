import "server-only";
import { Resend } from "resend";
import { appName } from "../env";
import { loadMailConfig } from "./config";
import { MailProviderError } from "./errors";
import { sendViaGraph } from "./graph";
import { sendViaSmtp } from "./smtp";
import type { MailMessage, StoredMailConfig } from "./types";

export type { MailMessage } from "./types";

export type ProviderName = "graph" | "smtp" | "resend" | "console";

/** Which provider a config resolves to: the admin's choice, else env Resend, else the dev log. */
export function resolveProvider(cfg: StoredMailConfig | null): ProviderName {
  if (cfg?.provider === "graph" && cfg.graph) return "graph";
  if (cfg?.provider === "smtp" && cfg.smtp) return "smtp";
  return process.env.RESEND_API_KEY ? "resend" : "console";
}

async function sendViaResend(msg: MailMessage) {
  let error: { message?: string; name?: string } | null = null;
  try {
    ({ error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: process.env.EMAIL_FROM ?? `${appName()} <onboarding@resend.dev>`,
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
    }));
  } catch (err) {
    throw new MailProviderError(`Resend request failed: ${err instanceof Error ? err.message.slice(0, 200) : "unknown error"}`);
  }
  if (error) throw new MailProviderError(`Resend rejected the message (${error.name ?? "error"}: ${error.message ?? ""}).`);
}

/**
 * Sends with an explicit config (used by "Send test email"). Throws
 * MailProviderError whose message is the provider's error text.
 */
export async function sendMailWith(cfg: StoredMailConfig | null, msg: MailMessage): Promise<ProviderName> {
  const provider = resolveProvider(cfg);
  switch (provider) {
    case "graph":
      await sendViaGraph(cfg!.graph!, msg);
      break;
    case "smtp":
      await sendViaSmtp(cfg!.smtp!, msg);
      break;
    case "resend":
      await sendViaResend(msg);
      break;
    case "console":
      console.log(`\n[email:dev] to=${msg.to} subject="${msg.subject}"\n${msg.text}\n`);
      break;
  }
  return provider;
}

/**
 * Sends one email through the configured provider (Microsoft 365 / SMTP set
 * by an admin, else Resend when RESEND_API_KEY is set, else the dev log).
 * Throws a user-safe Error when the provider rejects the message; the
 * provider's detail goes to the server log only.
 */
export async function sendMail(msg: MailMessage): Promise<void> {
  let cfg: StoredMailConfig | null = null;
  try {
    cfg = await loadMailConfig();
  } catch (err) {
    console.error("[email] could not load the mail settings; using the default provider", err);
  }
  try {
    await sendMailWith(cfg, msg);
  } catch (err) {
    console.error(`[email] ${resolveProvider(cfg)} error:`, err instanceof Error ? err.message : err);
    throw new Error("We couldn't send the email. Try again in a moment.");
  }
}
