/**
 * Shared contract for chat delivery (Slack, Microsoft Teams, Google Chat).
 *
 * Two kinds of delivery:
 *  - Channel posts through incoming webhooks (lib/chat/channels.ts, agent N).
 *  - Personal messages to one person through an installed chat app:
 *    Slack (lib/chat/slack.ts, agent N), Teams bot (lib/chat/teams-bot.ts) and
 *    Google Chat app (lib/chat/gchat-app.ts), the last two by agent T.
 *    lib/chat/dm.ts (agent N) picks the provider(s) and calls them.
 */

export type ChatProviderId = "slack" | "teams" | "gchat";

/** Plain, provider-neutral message. Providers render it in their own format (Block Kit, Adaptive Card, Chat card). */
export type ChatMessage = {
  /** One line, e.g. "Priya mentioned you on WEB-12". */
  title: string;
  /** Optional plain-text body (no markup); providers escape it. */
  text?: string;
  /** Absolute https link into Team Tracker. */
  url?: string;
  /** Short label for the link button, default "Open". */
  linkLabel?: string;
  /** Optional key/value facts, e.g. [["Due", "Tomorrow"], ["Project", "Website"]]. */
  facts?: [string, string][];
};

export type DmResult = "sent" | "not_linked" | "not_configured" | "failed";

/** A personal-message provider. Implementations never throw. */
export interface DmProvider {
  id: ChatProviderId;
  /** True when an admin has set this provider up and switched it on. */
  isConfigured(): Promise<boolean>;
  /** Send to one Team Tracker user (look up / use their chat_user_links row; Slack may look up by email). */
  send(user: { id: string; email: string; name: string }, msg: ChatMessage): Promise<DmResult>;
}
