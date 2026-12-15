import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { gchatDmProvider } from "./gchat-app";
import { slackDmProvider } from "./slack";
import { teamsDmProvider } from "./teams-bot";
import type { ChatMessage, ChatProviderId, DmProvider, DmResult } from "./types";

/** Order in which personal-message providers are tried. */
const PROVIDERS: DmProvider[] = [slackDmProvider, teamsDmProvider, gchatDmProvider];

export const CHAT_PROVIDER_LABEL: Record<ChatProviderId, string> = { slack: "Slack", teams: "Microsoft Teams", gchat: "Google Chat" };

/** Providers an admin has set up and switched on. Never throws. */
export async function configuredDmProviders(): Promise<ChatProviderId[]> {
  const flags = await Promise.all(PROVIDERS.map((p) => p.isConfigured().catch(() => false)));
  return PROVIDERS.filter((_, i) => flags[i]).map((p) => p.id);
}

export type DmUser = { id: string; email: string; name: string; notifyChat?: boolean };

/**
 * Sends a personal chat message to one person through the first configured
 * provider that reaches them (Slack, then Teams, then Google Chat), so a
 * workspace with several chat apps doesn't message someone twice. Honors
 * users.notify_chat. Never throws.
 */
export async function sendDm(user: DmUser, msg: ChatMessage): Promise<{ provider: ChatProviderId | null; result: DmResult }> {
  try {
    let wants = user.notifyChat;
    if (wants === undefined) {
      const [row] = await db
        .select({ notifyChat: schema.users.notifyChat, status: schema.users.status })
        .from(schema.users)
        .where(eq(schema.users.id, user.id));
      wants = row?.status === "active" && row.notifyChat;
    }
    if (!wants) return { provider: null, result: "not_configured" };
    let last: DmResult = "not_configured";
    for (const p of PROVIDERS) {
      if (!(await p.isConfigured().catch(() => false))) continue;
      const r = await p.send({ id: user.id, email: user.email, name: user.name }, msg).catch((): DmResult => "failed");
      if (r === "sent") return { provider: p.id, result: r };
      if (last !== "failed") last = r;
    }
    return { provider: null, result: last };
  } catch (err) {
    console.error("[chat] sendDm failed", err instanceof Error ? err.message : err);
    return { provider: null, result: "failed" };
  }
}
