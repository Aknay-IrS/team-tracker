// Client-safe wording for notifications (used by the inbox, the bell and the digest email).

import { STATUS_LABEL } from "@/lib/constants";

export type NotificationKind = "mention" | "assigned" | "comment" | "status" | "blocker" | "report" | "webhook";

/** Decrypted `notifications.data`: snapshots taken when the notification was created. */
export type NotificationData = {
  /** Task key at the time (e.g. `WEB-12`). */
  key?: string;
  /** Task title at the time. */
  title?: string;
  from?: unknown;
  to?: unknown;
  /** blocker: "blocked" | "overdue", and for how many days. */
  reason?: unknown;
  days?: unknown;
  /** report: where the item leads (an app-relative path). */
  href?: unknown;
  [k: string]: unknown;
};

const statusLabel = (v: unknown) =>
  typeof v === "string" && v in STATUS_LABEL ? STATUS_LABEL[v as keyof typeof STATUS_LABEL] : null;

/** "Blocked for 3 days" / "Overdue by 2 days" / "Blocked or overdue". */
function blockerText(data: NotificationData): string {
  const days = typeof data.days === "number" && data.days > 0 ? Math.round(data.days) : null;
  const d = days ? `${days} day${days === 1 ? "" : "s"}` : null;
  if (data.reason === "blocked") return d ? `Blocked for ${d}` : "Blocked";
  if (data.reason === "overdue") return d ? `Overdue by ${d}` : "Overdue";
  return "Blocked or overdue";
}

/** What happened, as a phrase that follows the actor's name ("Ana" + "assigned you"). */
export function notificationPhrase(kind: string, data: NotificationData): string {
  switch (kind) {
    case "mention":
      return "mentioned you";
    case "assigned":
      return "assigned you";
    case "comment":
      return "commented";
    case "status": {
      const to = statusLabel(data.to);
      return to ? `moved it to ${to}` : "changed the status";
    }
    case "blocker":
      return blockerText(data).toLowerCase();
    case "report":
      return "shared the weekly report";
    case "webhook":
      return "turned off a webhook";
    default:
      return "updated it";
  }
}

/** Full sentence, e.g. "Ana Ruiz assigned you" or "Blocked or overdue" when there is no actor. */
export function notificationSentence(kind: string, data: NotificationData, actorName: string | null): string {
  if (actorName) return `${actorName} ${notificationPhrase(kind, data)}`;
  switch (kind) {
    case "blocker":
      return blockerText(data);
    case "report":
      return "Your weekly report is ready";
    case "webhook":
      return "A webhook was turned off";
    default: {
      const p = notificationPhrase(kind, data);
      return `Someone ${p}`;
    }
  }
}

export const initialsOf = (name: string | null | undefined) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

/** Accepts only same-origin app paths ("/reports?…"), never "//host" or "javascript:". */
export function safeAppPath(v: unknown): string | null {
  return typeof v === "string" && /^\/(?![\/\\])[^\s]*$/.test(v) && v.length <= 500 ? v : null;
}
