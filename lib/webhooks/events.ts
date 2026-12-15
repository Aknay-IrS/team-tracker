// Client-safe list of outgoing webhook events.

export const WEBHOOK_EVENTS = [
  { id: "task.created", label: "Task created" },
  { id: "task.updated", label: "Task updated", description: "Any field change, including status and assignee" },
  { id: "task.status_changed", label: "Status changed" },
  { id: "task.assigned", label: "Task assigned" },
  { id: "task.deleted", label: "Task deleted" },
  { id: "comment.created", label: "Comment added" },
  { id: "project.created", label: "Project created" },
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]["id"] | "ping";

export const WEBHOOK_EVENT_IDS: string[] = WEBHOOK_EVENTS.map((e) => e.id);

/** Retry schedule after a failed attempt (attempt 1 failed → wait 1 min, …). Six attempts in total. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 12 * 3_600_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
/** Consecutive failed attempts after which a webhook is switched off. */
export const AUTO_DISABLE_AFTER = 20;
export const MAX_WEBHOOKS = 50;
