import "server-only";
import { Resend } from "resend";
import { appName } from "../env";

export type MailMessage = { to: string; subject: string; html: string; text: string };

/**
 * Sends one email. Resend when RESEND_API_KEY is set, otherwise prints to the
 * dev log. Throws a user-safe Error when the provider rejects the message.
 * (Owned by the Integrations agent: provider choice lands here.)
 */
export async function sendMail({ to, subject, html, text }: MailMessage): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`\n[email:dev] to=${to} subject="${subject}"\n${text}\n`);
    return;
  }
  const { error } = await new Resend(key).emails.send({
    from: process.env.EMAIL_FROM ?? `${appName()} <onboarding@resend.dev>`,
    to,
    subject,
    html,
    text,
  });
  if (error) {
    console.error("[email] Resend error:", error);
    throw new Error("We couldn't send the email. Try again in a moment.");
  }
}
