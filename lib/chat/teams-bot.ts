import "server-only";
import type { ChatMessage, DmProvider, DmResult } from "./types";
import { describeFailure, getLink, HttpError, recordError, recordSent } from "./app-shared";
import { checkServiceUrl, isTeamsUsable, loadTeamsConfig } from "./teams/config";
import { postTeamsActivity, teamsCardActivity, type TeamsConversationRef } from "./teams/connector";

/**
 * Personal messages through the Microsoft Teams bot. A person is reachable
 * once they've installed the bot (or messaged it) in Teams; see
 * lib/chat/teams/incoming.ts. Never throws.
 */
export const teamsDmProvider: DmProvider = {
  id: "teams",

  async isConfigured() {
    try {
      return isTeamsUsable(await loadTeamsConfig());
    } catch {
      return false;
    }
  },

  async send(user, msg: ChatMessage): Promise<DmResult> {
    try {
      const c = await loadTeamsConfig();
      if (!isTeamsUsable(c)) return "not_configured";
      const ref = await getLink<TeamsConversationRef>(user.id, "teams");
      if (!ref || ref.tenantId !== c.tenantId.toLowerCase() || !checkServiceUrl(ref.serviceUrl)) return "not_linked";
      await postTeamsActivity(c, ref, teamsCardActivity(msg));
      await recordSent("teams");
      return "sent";
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 0;
      // 403/404: the person removed the bot or left the tenant. Keep the link (they may reinstall), but say so.
      const hint = status === 403 || status === 404 ? " The person may have removed the app in Teams." : "";
      await recordError("teams", `Sending a message failed: ${describeFailure(err)}${hint}`);
      return "failed";
    }
  },
};
