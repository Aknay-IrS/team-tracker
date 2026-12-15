"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireAdmin, requireUser, type CurrentUser } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { appUrl } from "@/lib/env";
import { decrypt } from "@/lib/crypto";
import { ctx } from "@/lib/data";
import { checkHostAllowed } from "@/lib/mail/host-policy";
import {
  CHANNEL_KINDS,
  CHANNEL_KIND_LABEL,
  isChannelEvent,
  type ChannelView,
  type ReminderSettings,
} from "@/lib/chat/constants";
import { deleteChannelRow, deliverToChannel, getChannelRow, insertChannel, listChannels, updateChannel } from "@/lib/chat/channels";
import { urlHost, validateWebhookUrl } from "@/lib/chat/http";
import {
  loadSlackConfig,
  saveSlackConfig,
  sendSlackDm,
  slackAuthTest,
  slackView,
  validDevApiBase,
  type SlackView,
} from "@/lib/chat/slack";
import { CHAT_PROVIDER_LABEL, configuredDmProviders } from "@/lib/chat/dm";
import { loadReminderSettings, saveReminderSettings } from "@/lib/chat/reminder-settings";

type Fail = { ok: false; error: string; code?: "password" };
type Result<T extends object = object> = ({ ok: true } & T) | Fail;
const fail = (error: string, code?: Fail["code"]): Fail => ({ ok: false, error, code });
const MIN = 60_000;
const changed = () => revalidatePath("/admin/chat");

/** Admin + re-entered password, rate-limited per admin (same rules as Integrations). */
async function confirmAdmin(password: unknown): Promise<{ admin: CurrentUser } | Fail> {
  const admin = await requireAdmin();
  if (typeof password !== "string" || !password || password.length > 256) return fail("Enter your password to confirm.", "password");
  if (!(await hit("chat-password", admin.id, 20, 15 * MIN))) {
    return fail("Too many password attempts. Wait 15 minutes and try again.", "password");
  }
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, admin.id));
  if (!(await verifyPassword(row?.hash ?? null, password))) {
    await audit(admin.id, "admin.chat_password_failed");
    return fail("That password isn't right.", "password");
  }
  return { admin };
}

/* ─── Admin page data ─────────────────────────────────────────────────────── */

export type ChatAdminData = {
  channels: ChannelView[];
  projects: { id: string; key: string; name: string }[];
  slack: SlackView;
  reminders: ReminderSettings;
  appUrl: string;
  dev: boolean;
};

export async function getChatAdminData(): Promise<ChatAdminData> {
  await requireAdmin();
  const rows = await db
    .select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name, status: schema.projects.status })
    .from(schema.projects);
  const projects = rows
    .filter((p) => p.status !== "archived")
    .map((p) => {
      let name = p.key;
      try {
        name = decrypt(p.name, ctx.projectName(p.id));
      } catch {}
      return { id: p.id, key: p.key, name };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const [channels, slack, reminders] = await Promise.all([listChannels(), slackView(), loadReminderSettings()]);
  return { channels, projects, slack, reminders, appUrl: appUrl(), dev: process.env.NODE_ENV !== "production" };
}

/* ─── Channels ────────────────────────────────────────────────────────────── */

const Uuid = z.string().uuid();
const ChannelInput = z
  .object({
    kind: z.enum(CHANNEL_KINDS),
    name: z.string().trim().min(1, "Give the channel a name.").max(80),
    projectId: Uuid.nullable(),
    events: z.array(z.string()).max(20),
  })
  .strict();

async function projectExists(id: string | null) {
  if (!id) return true;
  const [p] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, id));
  return Boolean(p);
}

async function checkUrl(kind: (typeof CHANNEL_KINDS)[number], raw: string): Promise<{ ok: true; url: string } | Fail> {
  const v = validateWebhookUrl(kind, raw);
  if (!v.ok) return fail(v.error);
  const hostErr = await checkHostAllowed(new URL(v.url).hostname.replace(/^\[|\]$/g, ""));
  if (hostErr) return fail(hostErr);
  return { ok: true, url: v.url };
}

export async function addChannel(input: {
  kind: string;
  name: string;
  url: string;
  projectId: string | null;
  events: string[];
  password: string;
}): Promise<Result<{ id: string }>> {
  await requireAdmin();
  const parsed = ChannelInput.safeParse({ kind: input?.kind, name: input?.name, projectId: input?.projectId ?? null, events: input?.events ?? [] });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const events = [...new Set(parsed.data.events.filter(isChannelEvent))];
  if (!events.length) return fail("Pick at least one thing to post.");
  if (!(await projectExists(parsed.data.projectId))) return fail("That project no longer exists.");
  // Check the URL before the password so a typo doesn't use up password attempts.
  const url = await checkUrl(parsed.data.kind, String(input?.url ?? ""));
  if (!url.ok) return url;
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const id = await insertChannel({ ...parsed.data, events, url: url.url, createdById: auth.admin.id });
  await audit(
    auth.admin.id,
    "admin.chat_channel_added",
    { type: "chat_channel", id },
    `${CHANNEL_KIND_LABEL[parsed.data.kind]} → ${urlHost(url.url)}; ${parsed.data.projectId ? "project" : "workspace"}; ${events.join(",")}`,
  );
  changed();
  return { ok: true, id };
}

export async function editChannel(input: {
  id: string;
  name: string;
  projectId: string | null;
  events: string[];
  /** Optional new webhook URL (needs the password). */
  url?: string;
  password?: string;
}): Promise<Result> {
  const replacingUrl = typeof input?.url === "string" && input.url.trim() !== "";
  const admin = replacingUrl ? await confirmAdmin(input?.password) : { admin: await requireAdmin() };
  if ("ok" in admin) return admin;
  if (!Uuid.safeParse(input?.id).success) return fail("Channel not found.");
  const row = await getChannelRow(input.id);
  if (!row || !(CHANNEL_KINDS as readonly string[]).includes(row.kind)) return fail("Channel not found.");
  const kind = row.kind as (typeof CHANNEL_KINDS)[number];
  const parsed = ChannelInput.safeParse({ kind, name: input?.name, projectId: input?.projectId ?? null, events: input?.events ?? [] });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const events = [...new Set(parsed.data.events.filter(isChannelEvent))];
  if (!events.length) return fail("Pick at least one thing to post.");
  if (!(await projectExists(parsed.data.projectId))) return fail("That project no longer exists.");
  let url: string | undefined;
  if (replacingUrl) {
    const u = await checkUrl(kind, input.url!);
    if (!u.ok) return u;
    url = u.url;
  }
  await updateChannel(row.id, { name: parsed.data.name, projectId: parsed.data.projectId, events, url });
  await audit(
    admin.admin.id,
    "admin.chat_channel_updated",
    { type: "chat_channel", id: row.id },
    `${parsed.data.projectId ? "project" : "workspace"}; ${events.join(",")}${url ? `; new URL → ${urlHost(url)}` : ""}`,
  );
  changed();
  return { ok: true };
}

export async function setChannelActive(input: { id: string; active: boolean }): Promise<Result> {
  const admin = await requireAdmin();
  if (!Uuid.safeParse(input?.id).success || typeof input?.active !== "boolean") return fail("Channel not found.");
  const row = await getChannelRow(input.id);
  if (!row) return fail("Channel not found.");
  await updateChannel(row.id, { active: input.active });
  await audit(admin.id, input.active ? "admin.chat_channel_enabled" : "admin.chat_channel_disabled", { type: "chat_channel", id: row.id });
  changed();
  return { ok: true };
}

export async function deleteChannel(input: { id: string }): Promise<Result> {
  const admin = await requireAdmin();
  if (!Uuid.safeParse(input?.id).success) return fail("Channel not found.");
  const row = await getChannelRow(input.id);
  if (!row) return fail("Channel not found.");
  await deleteChannelRow(row.id);
  await audit(admin.id, "admin.chat_channel_deleted", { type: "chat_channel", id: row.id }, row.kind);
  changed();
  return { ok: true };
}

export async function testChannel(input: { id: string }): Promise<Result> {
  const admin = await requireAdmin();
  if (!Uuid.safeParse(input?.id).success) return fail("Channel not found.");
  if (!(await hit("chat-channel-test", admin.id, 20, 15 * MIN))) return fail("Too many test messages. Wait a few minutes.");
  const row = await getChannelRow(input.id);
  if (!row) return fail("Channel not found.");
  const r = await deliverToChannel(row, {
    title: "Team Tracker is connected",
    text: `This is a test message sent by ${admin.name}. Task updates you picked will appear here.`,
    url: `${appUrl()}/dashboard`,
    linkLabel: "Open Team Tracker",
  });
  await audit(admin.id, "admin.chat_channel_tested", { type: "chat_channel", id: row.id }, r.ok ? "sent" : `failed: ${r.error}`);
  changed();
  return r.ok ? { ok: true } : fail(r.error ?? "Sending failed.");
}

/* ─── Slack app (personal messages) ───────────────────────────────────────── */

export async function saveSlackApp(input: { token?: string; enabled: boolean; apiBase?: string; password: string }): Promise<Result<{ teamName: string }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const current = await loadSlackConfig(true);
  const token = typeof input?.token === "string" ? input.token.trim() : "";
  if (token && !/^xoxb-[A-Za-z0-9-]{10,250}$/.test(token)) return fail("Paste the Bot User OAuth Token. It starts with xoxb-.");
  const botToken = token || current?.botToken;
  if (!botToken) return fail("Paste the Bot User OAuth Token.");
  let apiBase: string | undefined;
  if (typeof input?.apiBase === "string" && input.apiBase.trim()) {
    const v = validDevApiBase(input.apiBase);
    if (!v) return fail("The API override must be a localhost URL, and only works in development.");
    apiBase = v;
  }
  const test = await slackAuthTest({ botToken, apiBase });
  if (!test.ok) return fail(test.error);
  await saveSlackConfig({
    enabled: input?.enabled === true,
    botToken,
    teamId: test.teamId,
    teamName: test.teamName,
    botName: test.botName,
    ...(apiBase ? { apiBase } : {}),
  });
  await audit(
    auth.admin.id,
    "admin.chat_slack_saved",
    { type: "chat_app", id: "slack" },
    `team=${test.teamName} ${input?.enabled ? "on" : "off"}${token ? ", new token" : ""}`,
  );
  changed();
  return { ok: true, teamName: test.teamName };
}

export async function testSlackApp(): Promise<Result<{ teamName: string; botName: string; dm: string }>> {
  const admin = await requireAdmin();
  if (!(await hit("chat-slack-test", admin.id, 20, 15 * MIN))) return fail("Too many tests. Wait a few minutes.");
  const cfg = await loadSlackConfig(true);
  if (!cfg?.botToken) return fail("Save a bot token first.");
  const r = await slackAuthTest(cfg);
  if (!r.ok) {
    await audit(admin.id, "admin.chat_slack_tested", { type: "chat_app", id: "slack" }, `failed: ${r.error}`);
    return fail(r.error);
  }
  let dm = "Switch the app on to send personal messages.";
  if (cfg.enabled) {
    const res = await sendSlackDm(
      { id: admin.id, email: admin.email, name: admin.name },
      { title: "Team Tracker can message you on Slack", text: "This is a test message.", url: `${appUrl()}/settings`, linkLabel: "Notification settings" },
    );
    dm =
      res === "sent"
        ? "A test message was sent to you on Slack."
        : res === "not_linked"
          ? `No Slack account uses ${admin.email}, so no test message was sent.`
          : "The connection works, but the test message couldn't be sent. Check the bot scopes.";
  }
  await audit(admin.id, "admin.chat_slack_tested", { type: "chat_app", id: "slack" }, `ok team=${r.teamName}`);
  return { ok: true, teamName: r.teamName, botName: r.botName, dm };
}

export async function removeSlackApp(input: { password: string }): Promise<Result> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  await saveSlackConfig(null);
  await audit(auth.admin.id, "admin.chat_slack_removed", { type: "chat_app", id: "slack" });
  changed();
  return { ok: true };
}

/* ─── Workspace reminder settings ─────────────────────────────────────────── */

export async function setReminderSettings(input: ReminderSettings): Promise<Result> {
  const admin = await requireAdmin();
  if (typeof input?.standupPrompt !== "boolean") return fail("Invalid settings.");
  await saveReminderSettings({ standupPrompt: input.standupPrompt });
  await audit(admin.id, "admin.reminder_settings_saved", undefined, `standupPrompt=${input.standupPrompt}`);
  changed();
  return { ok: true };
}

/* ─── Personal notification preferences (Settings → Notifications) ───────── */

export type NotificationPrefs = {
  emailMentions: boolean;
  emailDigest: boolean;
  emailReminders: boolean;
  notifyPush: boolean;
  notifyChat: boolean;
  reminderHour: number;
  timezone: string;
  /** Chat apps the workspace has set up for personal messages, e.g. ["Slack"]. */
  chatApps: string[];
};

export async function getNotificationPrefs(): Promise<NotificationPrefs> {
  const user = await requireUser();
  const [row] = await db
    .select({
      emailMentions: schema.users.emailMentions,
      emailDigest: schema.users.emailDigest,
      emailReminders: schema.users.emailReminders,
      notifyPush: schema.users.notifyPush,
      notifyChat: schema.users.notifyChat,
      reminderHour: schema.users.reminderHour,
      timezone: schema.users.timezone,
    })
    .from(schema.users)
    .where(eq(schema.users.id, user.id));
  const providers = await configuredDmProviders();
  return {
    emailMentions: row?.emailMentions ?? true,
    emailDigest: row?.emailDigest ?? true,
    emailReminders: row?.emailReminders ?? true,
    notifyPush: row?.notifyPush ?? true,
    notifyChat: row?.notifyChat ?? true,
    reminderHour: row?.reminderHour ?? 9,
    timezone: row?.timezone ?? user.timezone,
    chatApps: providers.map((p) => CHAT_PROVIDER_LABEL[p]),
  };
}

const PrefsInput = z
  .object({
    emailMentions: z.boolean().optional(),
    emailDigest: z.boolean().optional(),
    emailReminders: z.boolean().optional(),
    notifyPush: z.boolean().optional(),
    notifyChat: z.boolean().optional(),
    reminderHour: z.number().int().min(0).max(23).optional(),
  })
  .strict();

export async function setNotificationPrefs(input: Partial<Omit<NotificationPrefs, "timezone" | "chatApps">>): Promise<Result> {
  const user = await requireUser();
  const parsed = PrefsInput.safeParse(input);
  if (!parsed.success) return fail("Invalid preferences.");
  if (!Object.keys(parsed.data).length) return { ok: true };
  await db.update(schema.users).set(parsed.data).where(eq(schema.users.id, user.id));
  revalidatePath("/settings");
  return { ok: true };
}
