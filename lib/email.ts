import "server-only";
import { sendMail } from "./mail/transport";
import { appUrl } from "./env";
import { getBrand, logoUrlAbsolute } from "./brand";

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

function renderCodeEmail(kind: CodeEmailKind, code: string, name: string, link: string, brandName: string) {
  const c = COPY[kind];
  const brand = escapeHtml(brandName);
  const html = `<!doctype html><html><body style="margin:0;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#1c1c24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e8e8ee;border-radius:16px;padding:40px">
${BRAND_HEADER}
<tr><td style="padding-top:24px;font-size:24px;font-weight:600;letter-spacing:-.01em">${c.heading}</td></tr>
<tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:#4a4a5c">Hi ${escapeHtml(name)}, ${c.body}</td></tr>
<tr><td style="padding:28px 0"><div style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:34px;font-weight:600;letter-spacing:.35em;text-align:center;background:#f3f2fb;border-radius:12px;padding:20px 0;color:#3b2fa6">${code}</div></td></tr>
<tr><td align="center"><a href="${link}" style="display:inline-block;background:#3b2fa6;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:10px">Open ${brand}</a></td></tr>
<tr><td style="padding-top:28px;font-size:12px;line-height:1.6;color:#8a8a9c">Never share this code. ${brand} staff will never ask you for it.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${c.heading}\n\nHi ${name}, ${c.body}\n\nCode: ${code}\n\n${link}`;
  return { subject: `${c.subject}: ${code}`, html, text };
}

/* ─── Workspace branding (Admin → Branding) ───────────────────────────────────
 * Every layout puts BRAND_HEADER where the header goes; deliver() swaps in the
 * workspace logo (absolute URL) or name, and adds the footer text under the card.
 */
const BRAND_HEADER = "<!--tt:brand-header-->";
const CARD_END = "</table></td></tr></table></body></html>";

async function applyBrand(html: string, text: string) {
  const b = await getBrand();
  const name = escapeHtml(b.name);
  const logo = logoUrlAbsolute(b);
  const header = logo
    ? `<tr><td><img src="${escapeHtml(logo)}" alt="${name}" height="32" style="display:block;height:32px;width:auto;max-width:200px;border:0"></td></tr>`
    : `<tr><td style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b6b80;font-weight:600">${name}</td></tr>`;
  html = html.split(BRAND_HEADER).join(header);
  if (b.emailFooter && html.endsWith(CARD_END)) {
    const footer = `<tr><td align="center" style="padding:18px 24px 0;font-size:12px;line-height:1.6;color:#8a8a9c">${escapeHtml(b.emailFooter).replace(/\n/g, "<br>")}</td></tr>`;
    html = html.slice(0, -CARD_END.length) + `</table></td></tr>${footer}</table></body></html>`;
  }
  if (b.emailFooter) text = `${text}\n\n--\n${b.emailFooter}`;
  return { html, text };
}

async function deliver(to: string, subject: string, html: string, text: string) {
  const branded = await applyBrand(html, text);
  await sendMail({ to, subject, html: branded.html, text: branded.text });
}

/**
 * Sent when someone tries to sign up with an address that already has an
 * account, so the sign-up form never reveals which emails are registered.
 */
export async function sendAccountExistsEmail(to: string, name: string) {
  const login = `${appUrl()}/login`;
  const reset = `${appUrl()}/forgot-password`;
  const html = `<!doctype html><html><body style="margin:0;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#1c1c24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border:1px solid #e8e8ee;border-radius:16px;padding:40px">
${BRAND_HEADER}
<tr><td style="padding-top:24px;font-size:22px;font-weight:600">You already have an account</td></tr>
<tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:#4a4a5c">Hi ${escapeHtml(name)}, someone (hopefully you) tried to create a new account with this email address. You can <a href="${login}" style="color:#3b2fa6">sign in</a> or <a href="${reset}" style="color:#3b2fa6">reset your password</a>. If this wasn't you, no action is needed; your account is unchanged.</td></tr>
</table></td></tr></table></body></html>`;
  await deliver(to, "Sign-up attempt on your account", html, `You already have an account. Sign in: ${login}  Reset password: ${reset}`);
}

export async function sendCodeEmail(to: string, name: string, kind: CodeEmailKind, code: string) {
  const path = kind === "verify" ? "/verify" : "/reset-password";
  const link = `${appUrl()}${path}?email=${encodeURIComponent(to)}`;
  const { subject, html, text } = renderCodeEmail(kind, code, name, link, (await getBrand()).name);
  await deliver(to, subject, html, text);
}

/* ─── Notification emails (Notifications agent) ──────────────────────────────
 * Only the task key and title ever go into these emails: never notes or
 * comment text. Every item links to `/t/<KEY>`.
 */

export type NotificationEmailKind = "mention" | "assigned";

const taskLink = (key: string) => `${appUrl()}/t/${encodeURIComponent(key)}`;

function notificationShell(inner: string) {
  return `<!doctype html><html><body style="margin:0;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#1c1c24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border:1px solid #e8e8ee;border-radius:16px;padding:36px">
${BRAND_HEADER}
${inner}
<tr><td style="padding-top:28px;font-size:12px;line-height:1.6;color:#8a8a9c">You can turn these emails off in Settings → Notifications.</td></tr>
</table></td></tr></table></body></html>`;
}

/** Instant email for a mention or an assignment. */
export async function sendNotificationEmail(input: {
  to: string;
  name: string;
  kind: NotificationEmailKind;
  actorName: string;
  taskKey: string;
  taskTitle: string;
}) {
  const { to, name, kind, actorName, taskKey, taskTitle } = input;
  const link = taskLink(taskKey);
  const verb = kind === "mention" ? "mentioned you on" : "assigned you to";
  const subject = `${kind === "mention" ? "Mentioned" : "Assigned"}: ${taskKey} ${taskTitle}`.slice(0, 160);
  const html = notificationShell(`
<tr><td style="padding-top:22px;font-size:15px;line-height:1.6;color:#4a4a5c">Hi ${escapeHtml(name)}, ${escapeHtml(actorName)} ${verb}</td></tr>
<tr><td style="padding-top:10px;font-size:18px;font-weight:600;line-height:1.4"><span style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:13px;color:#6b6b80;margin-right:8px">${escapeHtml(taskKey)}</span>${escapeHtml(taskTitle)}</td></tr>
<tr><td style="padding-top:24px"><a href="${link}" style="display:inline-block;background:#3b2fa6;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:10px">Open task</a></td></tr>`);
  const text = `Hi ${name}, ${actorName} ${verb} ${taskKey}: ${taskTitle}\n\nOpen task: ${link}`;
  await deliver(to, subject, html, text);
}

export type DigestItem = { sentence: string; at: Date };
/** One group in the digest: a task (key + title), or a task-less item with its own app path (e.g. a weekly report). */
export type DigestTask = { key: string | null; title: string; href?: string; items: DigestItem[] };
const digestLink = (t: DigestTask) => (t.href ? `${appUrl()}${t.href}` : taskLink(t.key ?? ""));
const keySpan = (key: string | null, size: number) =>
  key ? `<span style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:${size}px;color:#6b6b80;margin-right:6px">${escapeHtml(key)}</span>` : "";

/** Daily digest of unread notifications, grouped by task. */
export async function sendDigestEmail(input: { to: string; name: string; tasks: DigestTask[]; total: number }) {
  const { to, name, tasks, total } = input;
  const inbox = `${appUrl()}/inbox`;
  const subject = `Daily digest: ${total} unread update${total === 1 ? "" : "s"}`;
  const blocks = tasks
    .map(
      (t) => `<tr><td style="padding-top:18px">
<a href="${digestLink(t)}" style="color:#1c1c24;text-decoration:none;font-size:15px;font-weight:600">${keySpan(t.key, 12)}${escapeHtml(t.title)}</a>
<ul style="margin:6px 0 0;padding-left:18px;font-size:14px;line-height:1.6;color:#4a4a5c">${t.items.map((i) => `<li>${escapeHtml(i.sentence)}</li>`).join("")}</ul>
</td></tr>`,
    )
    .join("");
  const html = notificationShell(`
<tr><td style="padding-top:22px;font-size:20px;font-weight:600">Your daily digest</td></tr>
<tr><td style="padding-top:8px;font-size:15px;line-height:1.6;color:#4a4a5c">Hi ${escapeHtml(name)}, here's what you missed in the last 24 hours.</td></tr>
${blocks}
<tr><td style="padding-top:26px"><a href="${inbox}" style="display:inline-block;background:#3b2fa6;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:10px">Open inbox</a></td></tr>`);
  const text = [
    `Your daily digest`,
    ``,
    `Hi ${name}, here's what you missed in the last 24 hours.`,
    ...tasks.flatMap((t) => [``, t.key ? `${t.key} ${t.title}` : t.title, ...t.items.map((i) => `  - ${i.sentence}`), `  ${digestLink(t)}`]),
    ``,
    `Open inbox: ${inbox}`,
  ].join("\n");
  await deliver(to, subject, html, text);
}

/* ─── Reminder emails (Chat & reminders agent) ───────────────────────────────
 * One email per person per day: tasks due tomorrow / today / overdue, check-in
 * nudges for recurring tasks and an optional stand-up prompt. Task key and
 * title only.
 */

export type ReminderEmailItem = { key: string; title: string; note?: string };
export type ReminderEmailSection = { heading: string; items: ReminderEmailItem[]; more?: number };

export async function sendReminderEmail(input: {
  to: string;
  name: string;
  subject: string;
  sections: ReminderEmailSection[];
  /** Adds a "Post your stand-up" button linking to /standup. */
  standup?: boolean;
}) {
  const { to, name, subject, sections, standup } = input;
  const home = `${appUrl()}/dashboard`;
  const standupUrl = `${appUrl()}/standup`;
  const blocks = sections
    .map(
      (s) => `<tr><td style="padding-top:20px;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#6b6b80">${escapeHtml(s.heading)}</td></tr>
<tr><td><ul style="margin:6px 0 0;padding-left:18px;font-size:14px;line-height:1.7;color:#4a4a5c">${s.items
        .map(
          (i) =>
            `<li><a href="${taskLink(i.key)}" style="color:#1c1c24;text-decoration:none">${keySpan(i.key, 12)}${escapeHtml(i.title)}</a>${i.note ? ` <span style="color:#8a8a9c">· ${escapeHtml(i.note)}</span>` : ""}</li>`,
        )
        .join("")}${s.more ? `<li style="color:#8a8a9c">and ${s.more} more</li>` : ""}</ul></td></tr>`,
    )
    .join("");
  const html = notificationShell(`
<tr><td style="padding-top:22px;font-size:20px;font-weight:600">${escapeHtml(subject)}</td></tr>
<tr><td style="padding-top:8px;font-size:15px;line-height:1.6;color:#4a4a5c">Hi ${escapeHtml(name)}, here's what needs your attention.</td></tr>
${blocks}
<tr><td style="padding-top:26px">${
    standup
      ? `<a href="${standupUrl}" style="display:inline-block;background:#3b2fa6;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:10px;margin-right:8px">Post your stand-up</a>`
      : ""
  }<a href="${home}" style="display:inline-block;background:${standup ? "#fff;color:#3b2fa6;border:1px solid #d8d6f0" : "#3b2fa6;color:#fff"};text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:10px">Open dashboard</a></td></tr>`);
  const text = [
    subject,
    ``,
    `Hi ${name}, here's what needs your attention.`,
    ...sections.flatMap((s) => [
      ``,
      s.heading,
      ...s.items.map((i) => `  - ${i.key} ${i.title}${i.note ? ` (${i.note})` : ""}: ${taskLink(i.key)}`),
      ...(s.more ? [`  - and ${s.more} more`] : []),
    ]),
    ...(standup ? [``, `Post your stand-up: ${standupUrl}`] : []),
    ``,
    `Open: ${home}`,
  ].join("\n");
  await deliver(to, subject.slice(0, 160), html, text);
}
