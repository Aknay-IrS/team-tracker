"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { BellIcon, CheckCheckIcon, InboxIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/page-header";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import {
  NOTIFICATIONS_CHANGED,
  NotificationRow,
  announceNotificationsChanged,
  changeSource,
} from "@/components/notifications/notification-row";
import { listNotifications, markAllRead, markRead, type NotificationItem } from "@/app/actions/notifications";
import { cn } from "@/lib/utils";

type Tab = "unread" | "all";
type Page = { items: NotificationItem[]; hasMore: boolean };

/** Fixed locale so server and client render the same text; the zone is the user's. */
function formatters(timezone: string) {
  let timeZone = timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    timeZone = "UTC";
  }
  return {
    dayKey: new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }),
    dayLabel: new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "short", day: "numeric" }),
    time: new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }),
  };
}

export function InboxView({ initial, timezone }: { initial: Page; timezone: string }) {
  const { open: openTask } = useOpenTask();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("unread");
  const [page, setPage] = useState<Page>(initial);
  const [loading, setLoading] = useState(false);
  const [, start] = useTransition();
  const fmt = useMemo(() => formatters(timezone), [timezone]);
  const [now] = useState(() => Date.now());

  async function load(next: Tab, append = false) {
    setLoading(true);
    try {
      const before = append ? page.items.at(-1)?.createdAt : undefined;
      const res = await listNotifications({ unreadOnly: next === "unread", limit: 30, before });
      if (res.ok) setPage((p) => (append ? { items: [...p.items, ...res.items], hasMore: res.hasMore } : res));
      else toast.error(res.error);
    } catch {
      toast.error("Couldn't load notifications.");
    } finally {
      setLoading(false);
    }
  }

  // Changes made from the bell popover in this tab: refresh the current list.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  useEffect(() => {
    const onChanged = (e: Event) => {
      if (changeSource(e) !== "inbox") void loadRef.current(tab);
    };
    window.addEventListener(NOTIFICATIONS_CHANGED, onChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, onChanged);
  }, [tab]);

  function changeTab(value: string) {
    const next = value as Tab;
    setTab(next);
    void load(next);
  }

  function select(item: NotificationItem) {
    if (!item.read) {
      // Stays in view (dimmed) until the list is reloaded, so the page doesn't jump.
      setPage((p) => ({ ...p, items: p.items.map((n) => (n.id === item.id ? { ...n, read: true } : n)) }));
      start(async () => {
        await markRead([item.id]);
        announceNotificationsChanged("inbox");
      });
    }
    if (item.taskKey) openTask(item.taskKey);
    else if (item.href) router.push(item.href);
  }

  function readAll() {
    setPage((p) => ({ ...p, items: p.items.map((n) => ({ ...n, read: true })) }));
    start(async () => {
      const res = await markAllRead();
      if (!res.ok) toast.error(res.error);
      announceNotificationsChanged("inbox");
    });
  }

  const groups = useMemo(() => {
    const today = fmt.dayKey.format(now);
    const yesterday = fmt.dayKey.format(now - 86_400_000);
    const out: { key: string; label: string; items: NotificationItem[] }[] = [];
    for (const n of page.items) {
      const key = fmt.dayKey.format(new Date(n.createdAt));
      let g = out.at(-1);
      if (!g || g.key !== key) {
        const label = key === today ? "Today" : key === yesterday ? "Yesterday" : fmt.dayLabel.format(new Date(n.createdAt));
        g = { key, label, items: [] };
        out.push(g);
      }
      g.items.push(n);
    }
    return out;
  }, [page.items, fmt, now]);

  const unreadShown = page.items.some((n) => !n.read);

  return (
    <div className="max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList aria-label="Filter notifications">
            <TabsTrigger value="unread" className="px-3">
              Unread
            </TabsTrigger>
            <TabsTrigger value="all" className="px-3">
              All
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Button variant="outline" size="sm" onClick={readAll} disabled={!unreadShown}>
          <CheckCheckIcon data-icon="inline-start" />
          Mark all read
        </Button>
      </div>

      <div className={cn("transition-opacity", loading && "opacity-60")} aria-busy={loading}>
        {page.items.length === 0 ? (
          tab === "unread" ? (
            <EmptyState
              icon={InboxIcon}
              title="You're all caught up"
              description="New mentions, assignments and updates on tasks you watch will show up here."
              action={
                <Button variant="outline" size="sm" onClick={() => changeTab("all")}>
                  Show all notifications
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={BellIcon}
              title="No notifications yet"
              description="Watch a task, or get mentioned or assigned, and updates will arrive here."
            />
          )
        ) : (
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.key} aria-labelledby={`day-${g.key}`}>
                <h2
                  id={`day-${g.key}`}
                  className="mb-1.5 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  {g.label}
                </h2>
                <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                  {g.items.map((n) => (
                    <li key={n.id} className={cn(!n.read && "bg-primary/[0.03]")}>
                      <NotificationRow item={n} time={fmt.time.format(new Date(n.createdAt))} onSelect={select} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {page.hasMore && (
              <div className="flex justify-center">
                <Button variant="ghost" size="sm" onClick={() => load(tab, true)} disabled={loading}>
                  {loading ? "Loading…" : "Load more"}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
