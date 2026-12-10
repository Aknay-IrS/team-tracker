"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BellIcon, CheckCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import {
  listNotifications,
  markAllRead,
  markRead,
  unreadCount,
  type NotificationItem,
} from "@/app/actions/notifications";
import { cn } from "@/lib/utils";
import { NOTIFICATIONS_CHANGED, NotificationRow, announceNotificationsChanged, changeSource, timeAgo } from "./notification-row";

const REFRESH_MS = 60_000;

/** Top-bar bell: unread badge (99+), popover with the latest 8, links to the Inbox. */
export function NotificationBell({ className }: { className?: string }) {
  const pathname = usePathname();
  const { open: openTask } = useOpenTask();
  const router = useRouter();
  const [count, setCount] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [now, setNow] = useState(0);
  const [, start] = useTransition();
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      setCount(await unreadCount());
    } catch {
      // Offline or signed out: keep the last value.
    } finally {
      inFlight.current = false;
    }
  }, []);

  const loadItems = useCallback(async () => {
    try {
      const res = await listNotifications({ limit: 8 });
      if (res.ok) setItems(res.items);
    } catch {
      setItems((prev) => prev ?? []);
    }
  }, []);

  // After every navigation (and on first mount).
  useEffect(() => {
    let alive = true;
    unreadCount()
      .then((c) => alive && setCount(c))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pathname]);

  // On focus, when the tab becomes visible, every 60 s, and when this tab changes notifications.
  useEffect(() => {
    const onFocus = () => void refresh();
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    const onChanged = (e: Event) => {
      if (changeSource(e) === "bell") return;
      void refresh();
      if (open) void loadItems();
    };
    const timer = window.setInterval(() => document.visibilityState === "visible" && void refresh(), REFRESH_MS);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTIFICATIONS_CHANGED, onChanged);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(NOTIFICATIONS_CHANGED, onChanged);
    };
  }, [refresh, loadItems, open]);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setNow(Date.now());
      void loadItems();
      void refresh();
    }
  }

  function select(item: NotificationItem) {
    setOpen(false);
    if (!item.read) {
      setItems((list) => list?.map((n) => (n.id === item.id ? { ...n, read: true } : n)) ?? null);
      setCount((c) => (c ? c - 1 : c));
      start(async () => {
        await markRead([item.id]);
        announceNotificationsChanged("bell");
      });
    }
    if (item.taskKey) openTask(item.taskKey);
    else if (item.href) router.push(item.href);
  }

  function readAll() {
    setItems((list) => list?.map((n) => ({ ...n, read: true })) ?? null);
    setCount(0);
    start(async () => {
      await markAllRead();
      announceNotificationsChanged("bell");
    });
  }

  const badge = count && count > 99 ? "99+" : count ? String(count) : null;
  const label = count ? `Notifications, ${count} unread` : "Notifications";

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className={cn("relative", className)} aria-label={label}>
          <BellIcon className="size-4 text-muted-foreground" />
          {badge && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background"
            >
              {badge}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 p-0">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Notifications</h2>
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2 h-7 px-2 text-xs text-muted-foreground"
            onClick={readAll}
            disabled={!count}
          >
            <CheckCheckIcon className="size-3.5" /> Mark all read
          </Button>
        </div>
        <div className="max-h-[min(28rem,70vh)] overflow-y-auto p-1.5">
          {items === null ? (
            <div className="space-y-2 p-2" aria-busy>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton className="size-8 rounded-full" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-3/4" />
                    <Skeleton className="h-3.5 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-10 text-center">
              <div className="mb-3 grid size-9 place-items-center rounded-lg bg-accent text-accent-foreground">
                <BellIcon className="size-4" />
              </div>
              <p className="text-sm font-medium">No notifications yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Mentions, assignments and updates on tasks you watch land here.</p>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {items.map((n) => (
                <li key={n.id}>
                  <NotificationRow item={n} time={timeAgo(n.createdAt, now)} onSelect={select} compact />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-t p-1.5">
          <Button variant="ghost" size="sm" className="w-full text-xs" asChild>
            <Link href="/inbox" onClick={() => setOpen(false)}>
              Open inbox
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
