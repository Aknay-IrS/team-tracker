import "server-only";
import { appName } from "../../env";
import { deleteLinksWhere, findActiveVerifiedUser, findUserIdByEmail, deleteLink, saveLink } from "../app-shared";
import { SPACE_NAME, type GchatSpaceRef } from "./api";
import type { StoredGchatConfig } from "./config";

/*
 * Handles one verified Google Chat interaction event (classic Chat app
 * format). Only direct messages with the app are used.
 *  - ADDED_TO_SPACE or MESSAGE in a DM: match an active, verified Team
 *    Tracker account by the person's Google email and remember the DM space
 *    (encrypted). Reply synchronously.
 *  - REMOVED_FROM_SPACE: forget that space.
 */

export type GchatEvent = {
  type?: unknown;
  space?: { name?: unknown; type?: unknown; spaceType?: unknown; singleUserBotDm?: unknown };
  user?: { name?: unknown; email?: unknown; type?: unknown };
};

export type GchatOutcome =
  | { status: "ignored"; reply: null }
  | { status: "linked"; userId: string; reply: { text: string } }
  | { status: "no_account" | "domain_not_allowed"; reply: { text: string } }
  | { status: "unlinked"; reply: null };

const isDm = (s: GchatEvent["space"]) => s?.type === "DM" || s?.spaceType === "DIRECT_MESSAGE" || s?.singleUserBotDm === true;

export async function handleGchatEvent(e: GchatEvent, c: StoredGchatConfig): Promise<GchatOutcome> {
  const space = typeof e.space?.name === "string" && SPACE_NAME.test(e.space.name) ? e.space.name : null;
  if (!space) return { status: "ignored", reply: null };
  const email = typeof e.user?.email === "string" ? e.user.email.trim().toLowerCase() : "";

  if (e.type === "REMOVED_FROM_SPACE") {
    await deleteLinksWhere<GchatSpaceRef>("gchat", (r) => r.space === space);
    return { status: "unlinked", reply: null };
  }
  if (e.type !== "ADDED_TO_SPACE" && e.type !== "MESSAGE") return { status: "ignored", reply: null };
  if (!isDm(e.space) || e.user?.type === "BOT") return { status: "ignored", reply: null };

  const name = appName();
  const domain = email.split("@")[1] ?? "";
  if (c.allowedDomains.length && !c.allowedDomains.includes(domain)) {
    // Someone outside the allowed domains: make sure they're not linked.
    const uid = await findUserIdByEmail(email);
    if (uid) await deleteLink(uid, "gchat");
    return { status: "domain_not_allowed", reply: { text: `Sorry, ${name} notifications aren't available for your account.` } };
  }
  const user = await findActiveVerifiedUser(email);
  if (!user) {
    return {
      status: "no_account",
      reply: {
        text: `Hi! I couldn't find a ${name} account for your Google address. Ask your ${name} admin to invite you with the same email address, then send me a message here.`,
      },
    };
  }
  const userName = typeof e.user?.name === "string" && /^users\/[A-Za-z0-9_-]{1,128}$/.test(e.user.name) ? e.user.name : undefined;
  await saveLink(user.id, "gchat", { space, ...(userName ? { userName } : {}) } satisfies GchatSpaceRef);
  return {
    status: "linked",
    userId: user.id,
    reply: { text: `You're connected. You'll get ${name} notifications here. You can turn them off in ${name} settings.` },
  };
}
