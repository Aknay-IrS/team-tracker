import "server-only";
import type { ChatMessage, DmProvider, DmResult } from "./types";
import { describeFailure, getLink, HttpError, recordError, recordSent } from "./app-shared";
import { isGchatUsable, loadGchatConfig } from "./gchat/config";
import { gchatCardMessage, postGchatMessage, SPACE_NAME, type GchatSpaceRef } from "./gchat/api";

/**
 * Personal messages through the Google Chat app. A person is reachable once
 * they've added the app or messaged it in Google Chat; see
 * lib/chat/gchat/incoming.ts. Never throws.
 */
export const gchatDmProvider: DmProvider = {
  id: "gchat",

  async isConfigured() {
    try {
      return isGchatUsable(await loadGchatConfig());
    } catch {
      return false;
    }
  },

  async send(user, msg: ChatMessage): Promise<DmResult> {
    try {
      const c = await loadGchatConfig();
      if (!isGchatUsable(c)) return "not_configured";
      const ref = await getLink<GchatSpaceRef>(user.id, "gchat");
      if (!ref || !SPACE_NAME.test(ref.space)) return "not_linked";
      await postGchatMessage(c, ref.space, gchatCardMessage(msg));
      await recordSent("gchat");
      return "sent";
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 0;
      const hint = status === 403 || status === 404 ? " The person may have removed the app in Google Chat." : "";
      await recordError("gchat", `Sending a message failed: ${describeFailure(err)}${hint}`);
      return "failed";
    }
  },
};
