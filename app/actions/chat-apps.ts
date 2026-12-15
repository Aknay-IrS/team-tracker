"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireAdmin, type CurrentUser } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { appName } from "@/lib/env";
import { parseDomains } from "@/lib/sso/config";
import { clearStatus, deleteAllLinks, describeFailure, dropTokens, parseDevBase } from "@/lib/chat/app-shared";
import type { ChatMessage, DmResult } from "@/lib/chat/types";
import { GUID, isTeamsUsable, loadTeamsConfig, saveTeamsConfig, teamsView, type TeamsBotView } from "@/lib/chat/teams/config";
import { teamsBotToken } from "@/lib/chat/teams/auth";
import { teamsDmProvider } from "@/lib/chat/teams-bot";
import {
  gchatView,
  isGchatUsable,
  loadGchatConfig,
  parseServiceAccount,
  PROJECT_NUMBER,
  saveGchatConfig,
  type GchatAppView,
} from "@/lib/chat/gchat/config";
import { gchatBotToken } from "@/lib/chat/gchat/auth";
import { gchatDmProvider } from "@/lib/chat/gchat-app";

/*
 * Admin settings for the Microsoft Teams bot and the Google Chat app (personal
 * messages). Saving or disconnecting needs the admin's password again, like
 * the Integrations page. Secrets are write-only and never returned.
 */

type Fail = { ok: false; error: string };
type Result<T extends object = object> = ({ ok: true } & T) | Fail;
const fail = (error: string): Fail => ({ ok: false, error });
const MIN = 60_000;
const changed = () => revalidatePath("/", "layout");

/** Admin + re-entered password; shares the Integrations page's attempt counter. */
async function confirmAdmin(password: unknown): Promise<{ admin: CurrentUser } | Fail> {
  const admin = await requireAdmin();
  if (typeof password !== "string" || !password || password.length > 256) return fail("Enter your password to confirm.");
  if (!(await hit("integrations-password", admin.id, 10, 15 * MIN))) {
    return fail("Too many password attempts. Wait 15 minutes and try again.");
  }
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, admin.id));
  if (!(await verifyPassword(row?.hash ?? null, password))) {
    await audit(admin.id, "admin.integration_password_failed");
    return fail("That password isn't right.");
  }
  return { admin };
}

const testMessage = (): ChatMessage => ({
  title: `Test message from ${appName()}`,
  text: "If you can read this, personal notifications are working.",
  facts: [["Sent", new Date().toUTCString()]],
});

function testOutcome(r: DmResult, where: string): Result<{ message: string }> {
  if (r === "sent") return { ok: true, message: `Sent. Check ${where}.` };
  if (r === "not_linked") {
    return fail(
      `The connection works, but you aren't connected in ${where} yet. Open the ${appName()} app in ${where} and send it any message (your ${where} email must match ${appName()}).`,
    );
  }
  if (r === "not_configured") return fail("Save and switch it on first.");
  return fail("Sending failed. See the last error below.");
}

// ── Microsoft Teams ──────────────────────────────────────────────────────────

const TeamsInput = z.object({
  enabled: z.boolean(),
  appId: z.string().trim().max(100),
  tenantId: z.string().trim().max(100),
  clientSecret: z.string().trim().max(500),
  devBaseUrl: z.string().trim().max(300).default(""),
});
export type TeamsBotInput = z.input<typeof TeamsInput>;

export async function getTeamsBotSettings(): Promise<TeamsBotView> {
  await requireAdmin();
  return teamsView();
}

export async function saveTeamsBot(input: { config: TeamsBotInput; password: string }): Promise<Result<{ view: TeamsBotView }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const parsed = TeamsInput.safeParse(input?.config);
  if (!parsed.success) return fail("Invalid settings.");
  const v = parsed.data;
  const appId = v.appId.toLowerCase();
  const tenantId = v.tenantId.toLowerCase();
  if (appId && !GUID.test(appId)) return fail("The Microsoft App ID must be a GUID (copy it from the Azure Bot's Configuration page).");
  if (tenantId && !GUID.test(tenantId)) return fail("The tenant ID must be a GUID (Directory (tenant) ID on the app registration).");
  const dev = parseDevBase(v.devBaseUrl);
  if (!dev.ok) return fail(dev.error);

  const stored = await loadTeamsConfig({ fresh: true });
  const sameApp = !!stored && stored.appId === appId && stored.tenantId === tenantId;
  const clientSecret = v.clientSecret || (sameApp ? stored?.clientSecret : "") || "";
  if (v.enabled) {
    if (!appId) return fail("Enter the Microsoft App ID.");
    if (!tenantId) return fail("Enter the tenant ID.");
    if (!clientSecret) return fail("Enter the client secret.");
  }

  await saveTeamsConfig({
    enabled: v.enabled,
    appId,
    tenantId,
    clientSecret,
    ...(dev.value ? { devBaseUrl: dev.value } : {}),
    revision: (stored?.revision ?? 0) + 1,
  });
  dropTokens("teams:");
  // A different bot or tenant can't reach the old conversations.
  let dropped = 0;
  if (stored && !sameApp) dropped = await deleteAllLinks("teams");
  const detail = [v.enabled ? "enabled" : "disabled", appId && `app=${appId}`, tenantId && `tenant=${tenantId}`, v.clientSecret && "new secret", dev.value && "dev override", dropped && `${dropped} links removed`]
    .filter(Boolean)
    .join(" ");
  await audit(auth.admin.id, "admin.chat_teams_saved", { type: "chat", id: "teams" }, detail);
  changed();
  return { ok: true, view: await teamsView() };
}

export async function disconnectTeamsBot(input: { password: string }): Promise<Result<{ view: TeamsBotView }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  await saveTeamsConfig(null);
  const n = await deleteAllLinks("teams");
  await clearStatus("teams");
  dropTokens("teams:");
  await audit(auth.admin.id, "admin.chat_teams_disconnected", { type: "chat", id: "teams" }, `${n} links removed`);
  changed();
  return { ok: true, view: await teamsView() };
}

export async function sendTeamsTest(): Promise<Result<{ message: string }>> {
  const admin = await requireAdmin();
  if (!(await hit("chat-app-test", admin.id, 20, 15 * MIN))) return fail("Too many tests. Wait a few minutes.");
  const c = await loadTeamsConfig({ fresh: true });
  if (!isTeamsUsable(c)) return fail("Save and switch it on first.");
  try {
    await teamsBotToken(c);
  } catch (err) {
    return fail(`Couldn't sign in as the bot: ${describeFailure(err)} Check the App ID, tenant ID and client secret.`);
  }
  const r = await teamsDmProvider.send({ id: admin.id, email: admin.email, name: admin.name }, testMessage());
  await audit(admin.id, "admin.chat_teams_test", { type: "chat", id: "teams" }, r);
  return testOutcome(r, "Teams");
}

// ── Google Chat ──────────────────────────────────────────────────────────────

const GchatInput = z.object({
  enabled: z.boolean(),
  serviceAccountJson: z.string().max(20_000),
  projectNumber: z.string().trim().max(30),
  audienceMode: z.enum(["project", "url"]),
  allowedDomains: z.string().max(2000),
  devBaseUrl: z.string().trim().max(300).default(""),
});
export type GchatAppInput = z.input<typeof GchatInput>;

export async function getGchatAppSettings(): Promise<GchatAppView> {
  await requireAdmin();
  return gchatView();
}

export async function saveGchatApp(input: { config: GchatAppInput; password: string }): Promise<Result<{ view: GchatAppView }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const parsed = GchatInput.safeParse(input?.config);
  if (!parsed.success) return fail("Invalid settings.");
  const v = parsed.data;
  if (v.projectNumber && !PROJECT_NUMBER.test(v.projectNumber)) return fail("The project number is digits only (Google Cloud console → project settings).");
  const domains = parseDomains(v.allowedDomains);
  if (!domains.ok) return fail(domains.error);
  const dev = parseDevBase(v.devBaseUrl);
  if (!dev.ok) return fail(dev.error);

  const stored = await loadGchatConfig({ fresh: true });
  let serviceAccount = stored?.serviceAccount ?? null;
  const newKey = v.serviceAccountJson.trim();
  if (newKey) {
    const sa = parseServiceAccount(newKey);
    if (!sa.ok) return fail(sa.error);
    serviceAccount = sa.value;
  }
  if (v.enabled) {
    if (!serviceAccount) return fail("Paste the service-account key (JSON).");
    if (v.audienceMode === "project" && !v.projectNumber) return fail("Enter the Cloud project number.");
  }

  await saveGchatConfig({
    enabled: v.enabled,
    serviceAccount,
    projectNumber: v.projectNumber,
    audienceMode: v.audienceMode,
    allowedDomains: domains.domains,
    ...(dev.value ? { devBaseUrl: dev.value } : {}),
  });
  dropTokens("gchat:");
  const detail = [
    v.enabled ? "enabled" : "disabled",
    serviceAccount && `sa=${serviceAccount.clientEmail}`,
    newKey && "new key",
    v.projectNumber && `project=${v.projectNumber}`,
    `audience=${v.audienceMode}`,
    domains.domains.length && `domains=${domains.domains.join(",")}`,
    dev.value && "dev override",
  ]
    .filter(Boolean)
    .join(" ");
  await audit(auth.admin.id, "admin.chat_gchat_saved", { type: "chat", id: "gchat" }, detail);
  changed();
  return { ok: true, view: await gchatView() };
}

export async function disconnectGchatApp(input: { password: string }): Promise<Result<{ view: GchatAppView }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  await saveGchatConfig(null);
  const n = await deleteAllLinks("gchat");
  await clearStatus("gchat");
  dropTokens("gchat:");
  await audit(auth.admin.id, "admin.chat_gchat_disconnected", { type: "chat", id: "gchat" }, `${n} links removed`);
  changed();
  return { ok: true, view: await gchatView() };
}

export async function sendGchatTest(): Promise<Result<{ message: string }>> {
  const admin = await requireAdmin();
  if (!(await hit("chat-app-test", admin.id, 20, 15 * MIN))) return fail("Too many tests. Wait a few minutes.");
  const c = await loadGchatConfig({ fresh: true });
  if (!isGchatUsable(c)) return fail("Save and switch it on first.");
  try {
    await gchatBotToken(c);
  } catch (err) {
    return fail(`Couldn't sign in with the service account: ${describeFailure(err)}`);
  }
  const r = await gchatDmProvider.send({ id: admin.id, email: admin.email, name: admin.name }, testMessage());
  await audit(admin.id, "admin.chat_gchat_test", { type: "chat", id: "gchat" }, r);
  return testOutcome(r, "Google Chat");
}
