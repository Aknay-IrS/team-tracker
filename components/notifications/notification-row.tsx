"use client";

import { AlertTriangleIcon, FileTextIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import type { NotificationItem } from "@/app/actions/notifications";
import { cn } from "@/lib/utils";
import { initialsOf, notificationPhrase, notificationSentence } from "./format";

/** Fired on `window` whenever notifications change in this tab, so the bell can refresh. */
export const NOTIFICATIONS_CHANGED = "notifications:changed";
export const announceNotificationsChanged = (source: "bell" | "inbox") =>
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED, { detail: { source } }));
export const changeSource = (e: Event) => (e as CustomEvent<{ source?: string }>).detail?.source;

const TONES = [
  "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  "bg-amber-500/20 text-amber-800 dark:text-amber-300",
  "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300",
];
function tone(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return TONES[Math.abs(h) % TONES.length];
}

export function ActorAvatar({ item, className }: { item: NotificationItem; className?: string }) {
  if (!item.actorName) {
    const Icon = item.kind === "report" ? FileTextIcon : AlertTriangleIcon;
    return (
      <span
        aria-hidden
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-full",
          item.kind === "blocker" ? "bg-destructive/10 text-destructive" : "bg-accent text-accent-foreground",
          className,
        )}
      >
        <Icon className="size-4" />
      </span>
    );
  }
  return (
    <Avatar className={cn("size-8", className)} aria-hidden>
      <AvatarFallback className={cn("text-[11px] font-semibold", tone(item.actorId ?? item.actorName))}>
        {initialsOf(item.actorName)}
      </AvatarFallback>
    </Avatar>
  );
}

/** "just now", "5m ago", "3h ago", "2d ago", then a short date. */
export function timeAgo(iso: string, now = Date.now()) {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/**
 * One notification as a full-width button: avatar, sentence, task key + title, time.
 * Unread items are emphasised and carry a dot.
 */
export function NotificationRow({
  item,
  time,
  onSelect,
  compact,
}: {
  item: NotificationItem;
  /** Preformatted time label. */
  time: string;
  onSelect: (item: NotificationItem) => void;
  compact?: boolean;
}) {
  const sentence = notificationSentence(item.kind, item.data, item.actorName);
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={cn(
        "group flex w-full items-start gap-3 rounded-lg text-left transition-colors outline-none hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50",
        compact ? "px-2.5 py-2" : "px-3 py-3",
      )}
      aria-label={`${sentence}: ${item.taskKey ?? ""} ${item.taskTitle ?? ""}${item.read ? "" : " (unread)"}`}
    >
      <ActorAvatar item={item} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm leading-snug", item.read ? "text-muted-foreground" : "text-foreground")}>
          {item.actorName ? (
            <>
              <span className={cn("font-medium", !item.read && "text-foreground")}>{item.actorName}</span>{" "}
              {notificationPhrase(item.kind, item.data)}
            </>
          ) : (
            <span className="font-medium">{sentence}</span>
          )}
        </span>
        {(item.taskKey || item.taskTitle) && (
          <span className="mt-0.5 flex min-w-0 items-baseline gap-1.5 text-sm">
            {item.taskKey && (
              <span className="shrink-0 font-mono text-[11px] font-medium text-muted-foreground">{item.taskKey}</span>
            )}
            <span className={cn("truncate", item.read ? "text-muted-foreground" : "text-foreground")}>{item.taskTitle}</span>
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{time}</span>
        {!item.read && <span className="size-2 rounded-full bg-primary" aria-hidden />}
      </span>
    </button>
  );
}
