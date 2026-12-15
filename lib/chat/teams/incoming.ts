import "server-only";
import { deleteLinksWhere, describeFailure, findActiveVerifiedUser, recordError, saveLink } from "../app-shared";
import { checkServiceUrl, type StoredTeamsConfig } from "./config";
import { getTeamsMember, postTeamsActivity, textActivity, type TeamsConversationRef } from "./connector";
import { appName } from "../../env";

/*
 * Handles one verified activity from Teams. Only personal (one-to-one)
 * conversations are used; channel and group chats are ignored.
 *  - Bot installed / added, or any personal message: look the person up in
 *    the tenant, match an active, verified Team Tracker account by email and
 *    remember the conversation (encrypted) so notifications can be sent.
 *  - Bot uninstalled / removed: forget the conversation.
 */

type Account = { id?: unknown; aadObjectId?: unknown; name?: unknown };
export type TeamsActivity = {
  type?: unknown;
  action?: unknown;
  channelId?: unknown;
  serviceUrl?: unknown;
  from?: Account;
  recipient?: Account;
  conversation?: { id?: unknown; conversationType?: unknown; tenantId?: unknown };
  channelData?: { tenant?: { id?: unknown } };
  membersAdded?: Account[];
  membersRemoved?: Account[];
};

export type TeamsOutcome =
  | { status: "ignored"; reason: string }
  | { status: "wrong_tenant" }
  | { status: "linked"; userId: string }
  | { status: "no_account" }
  | { status: "unlinked"; count: number }
  | { status: "error"; message: string };

const str = (v: unknown, max = 512) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

export function activityTenant(a: TeamsActivity): string | null {
  return (str(a.conversation?.tenantId, 64) ?? str(a.channelData?.tenant?.id, 64))?.toLowerCase() ?? null;
}

export async function handleTeamsActivity(a: TeamsActivity, c: StoredTeamsConfig): Promise<TeamsOutcome> {
  if (a.channelId !== "msteams") return { status: "ignored", reason: "not a Teams activity" };
  if (activityTenant(a) !== c.tenantId.toLowerCase()) return { status: "wrong_tenant" };
  const conversationId = str(a.conversation?.id);
  const serviceUrl = checkServiceUrl(a.serviceUrl);
  if (!conversationId || !serviceUrl) return { status: "ignored", reason: "missing conversation" };
  if (a.conversation?.conversationType !== "personal") return { status: "ignored", reason: "not a personal chat" };

  const botId = str(a.recipient?.id);
  const fromId = str(a.from?.id);
  const type = a.type;
  const botAdded = Array.isArray(a.membersAdded) && a.membersAdded.some((m) => m?.id === botId);
  const botRemoved = Array.isArray(a.membersRemoved) && a.membersRemoved.some((m) => m?.id === botId);

  if ((type === "installationUpdate" && typeof a.action === "string" && a.action.startsWith("remove")) || (type === "conversationUpdate" && botRemoved)) {
    const count = await deleteLinksWhere<TeamsConversationRef>("teams", (r) => r.conversationId === conversationId);
    return { status: "unlinked", count };
  }

  const wantsLink =
    type === "message" ||
    (type === "installationUpdate" && (a.action === "add" || a.action === "add-upgrade")) ||
    (type === "conversationUpdate" && botAdded);
  if (!wantsLink || !fromId || fromId === botId) return { status: "ignored", reason: "nothing to do" };

  const ref: TeamsConversationRef = {
    serviceUrl,
    conversationId,
    tenantId: c.tenantId.toLowerCase(),
    userId: fromId,
    ...(str(a.from?.aadObjectId, 64) ? { aadObjectId: str(a.from?.aadObjectId, 64)! } : {}),
  };

  try {
    const member = await getTeamsMember(c, ref, fromId);
    const user = (await findActiveVerifiedUser(member.email)) ?? (await findActiveVerifiedUser(member.upn));
    const name = appName();
    if (!user) {
      await postTeamsActivity(
        c,
        ref,
        textActivity(
          `Hi! I couldn't find a ${name} account for your Microsoft address. Ask your ${name} admin to invite you with the same email address, then send me a message here.`,
        ),
      );
      return { status: "no_account" };
    }
    await saveLink(user.id, "teams", { ...ref, ...(member.aadObjectId ? { aadObjectId: member.aadObjectId } : {}) });
    await postTeamsActivity(
      c,
      ref,
      textActivity(`You're connected. You'll get ${name} notifications here. You can turn them off in ${name} settings.`),
    );
    return { status: "linked", userId: user.id };
  } catch (err) {
    const message = describeFailure(err);
    await recordError("teams", `Couldn't connect a person who messaged the bot: ${message}`);
    return { status: "error", message };
  }
}
