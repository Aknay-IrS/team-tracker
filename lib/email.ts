import "server-only";
import { Resend } from "resend";
import { appName, appUrl } from "./env";

type CodeEmailKind = "verify" | "reset" | "invite";

const COPY: Record<CodeEmailKind, { subject: string; heading: string; body: string }> = {
  verify: {
    subject: "Your verification code",
    heading: "Confirm your email",
    body: "Enter this code to finish setting up your account. It expires in 10 minutes.",
  },
  reset: {
    subject: "Your password reset code",
    heading: "Reset your password",
    body: "Enter this code to choose a new password. It expires in 10 minutes. If you didn't ask for this, you can ignore this email.",
  },
  invite: {
    subject: "You've been invited",
    heading: "You've been invited",
    body: "An administrator created an account for you. Use this code on the set-password page to choose your password. It expires in 24 hours.",
  },
};

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function renderCodeEmail(kind: CodeEmailKind, code: string, name: string, link: string) {
  const c = COPY[kind];
  const brand = escapeHtml(appName());
  const html = `<!doctype html><html><body style="margin:0;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#1c1c24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e8e8ee;border-radius:16px;padding:40px">
<tr><td style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b6b80;font-weight:600">${brand}</td></tr>
<tr><td style="padding-top:24px;font-size:24px;font-weight:600;letter-spacing:-.01em">${c.heading}</td></tr>
<tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:#4a4a5c">Hi ${escapeHtml(name)}, ${c.body}</td></tr>
<tr><td style="padding:28px 0"><div style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:34px;font-weight:600;letter-spacing:.35em;text-align:center;background:#f3f2fb;border-radius:12px;padding:20px 0;color:#3b2fa6">${code}</div></td></tr>
<tr><td align="center"><a href="${link}" style="display:inline-block;background:#3b2fa6;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:10px">Open ${brand}</a></td></tr>
<tr><td style="padding-top:28px;font-size:12px;line-height:1.6;color:#8a8a9c">Never share this code. ${brand} staff will never ask you for it.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${c.heading}\n\nHi ${name}, ${c.body}\n\nCode: ${code}\n\n${link}`;
  return { subject: `${c.subject}: ${code}`, html, text };
}

export async function sendCodeEmail(to: string, name: string, kind: CodeEmailKind, code: string) {
  const path = kind === "verify" ? "/verify" : "/reset-password";
  const link = `${appUrl()}${path}?email=${encodeURIComponent(to)}`;
  const { subject, html, text } = renderCodeEmail(kind, code, name, link);

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`\n[email:dev] to=${to} kind=${kind} code=${code}\n            ${link}\n`);
    return;
  }
  const resend = new Resend(key);
  const { error } = await resend.emails.send({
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
