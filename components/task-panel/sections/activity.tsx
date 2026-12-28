"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowRightIcon,
  CalendarIcon,
  CheckIcon,
  CircleDotIcon,
  ClockIcon,
  FlagIcon,
  LinkIcon,
  ListChecksIcon,
  PaperclipIcon,
  PencilIcon,
  PlusIcon,
  RepeatIcon,
  TagIcon,
  PackageIcon,
  TargetIcon,
  UserIcon,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listActivity, type ActivityItem } from "@/app/actions/comments";
import { PRIORITY_LABEL, STATUS_LABEL } from "@/lib/constants";
import { TASK_TYPE_LABEL, formatMinutes } from "@/lib/effort";
import type { TaskType } from "@/lib/db/schema";
import { PersonAvatar, TimeAgo, useNow } from "@/components/mentions/people";
import type { TaskSectionProps } from "../types";
import { TaskSection } from "../task-section";

/* ─── Refresh signal ───────────────────────────────────────────────────────
 * Sections that write activity (comments, attachments, checklist…) call
 * `announceTaskActivity(taskId)` so the timeline re-fetches without a panel reload.
 */
const EVENT = "tt:task-activity";

export function announceTaskActivity(taskId: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENT, { detail: { taskId } }));
}

export function useActivitySignal(taskId: string, onSignal: () => void) {
  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent<{ taskId?: string }>).detail?.taskId === taskId) onSignal();
    };
    window.addEventListener(EVENT, handler);
    return () => window.removeEventListener(EVENT, handler);
  }, [taskId, onSignal]);
}

/* ─── Sentences ────────────────────────────────────────────────────────── */

const SIZE_LABEL: Record<string, string> = { s: "S", m: "M", l: "L" };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const statusLabel = (v: unknown) => (typeof v === "string" ? (STATUS_LABEL as Record<string, string>)[v] ?? v : null);
const priorityLabel = (v: unknown) => (typeof v === "string" ? (PRIORITY_LABEL as Record<string, string>)[v] ?? v : null);
const formatDay = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};
const minutesLabel = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const h = Math.floor(n / 60);
  const m = Math.round(n % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
};
/** First string among the keys: lets the timeline read data written by other sections. */
const pick = (d: Record<string, unknown>, ...keys: string[]) => {
  for (const k of keys) {
    const v = str(d[k]);
    if (v) return v;
  }
  return null;
};

function B({ children }: { children: React.ReactNode }) {
  return <span className="font-medium text-foreground">{children}</span>;
}
function Q({ children }: { children: React.ReactNode }) {
  return <span className="font-medium text-foreground">“{children}”</span>;
}

type Line = { icon: LucideIcon; text: React.ReactNode };

/** One activity row as a sentence (without the actor, which is rendered in front). */
function describe(item: ActivityItem, names: Record<string, string>): Line {
  const d = item.data;
  const person = (v: unknown) => (typeof v === "string" ? names[v] ?? "a former member" : null);
  switch (item.kind) {
    case "created":
      return { icon: PlusIcon, text: "created this task" };
    case "status": {
      const from = statusLabel(d.from);
      const to = statusLabel(d.to);
      return {
        icon: CircleDotIcon,
        text: from ? (
          <>
            moved this from <B>{from}</B> to <B>{to ?? "a new status"}</B>
          </>
        ) : (
          <>
            set the status to <B>{to ?? "a new status"}</B>
          </>
        ),
      };
    }
    case "moved": {
      const from = pick(d, "fromName", "from");
      const to = pick(d, "toName", "to", "name");
      const uuidish = (s: string | null) => !s || /^[0-9a-f-]{36}$/i.test(s);
      return {
        icon: ArrowRightIcon,
        text:
          !uuidish(to) && !uuidish(from) ? (
            <>
              moved this from <B>{from}</B> to <B>{to}</B>
            </>
          ) : !uuidish(to) ? (
            <>
              moved this to <B>{to}</B>
            </>
          ) : (
            "moved this on the board"
          ),
      };
    }
    case "assignee": {
      const to = person(d.to);
      const from = person(d.from);
      if (to && d.to === item.actorId) return { icon: UserIcon, text: "assigned this to themselves" };
      if (to) return { icon: UserIcon, text: <>assigned this to <B>{to}</B></> };
      return { icon: UserIcon, text: from ? <>unassigned <B>{from}</B></> : "removed the assignee" };
    }
    case "priority":
      return {
        icon: FlagIcon,
        text: (
          <>
            changed the priority{priorityLabel(d.from) ? <> from <B>{priorityLabel(d.from)}</B></> : null} to{" "}
            <B>{priorityLabel(d.to) ?? "none"}</B>
          </>
        ),
      };
    case "due": {
      const to = formatDay(d.to);
      return {
        icon: CalendarIcon,
        text: to ? <>set the due date to <B>{to}</B></> : "removed the due date",
      };
    }
    case "title":
      return { icon: PencilIcon, text: str(d.to) ? <>renamed this to <Q>{str(d.to)}</Q></> : "renamed this task" };
    case "notes":
      return { icon: PencilIcon, text: "updated the notes" };
    case "size": {
      const to = typeof d.to === "string" ? SIZE_LABEL[d.to] ?? d.to.toUpperCase() : null;
      return { icon: TargetIcon, text: to ? <>set the size to <B>{to}</B></> : "cleared the size" };
    }
    case "type": {
      const to = typeof d.to === "string" ? TASK_TYPE_LABEL[d.to as TaskType] : null;
      return { icon: TargetIcon, text: to ? <>changed the type to <B>{to}</B></> : "changed the type" };
    }
    case "points":
      return {
        icon: TargetIcon,
        text: typeof d.to === "number" ? <>set the story points to <B>{d.to}</B></> : "cleared the story points",
      };
    case "estimate":
      return {
        icon: TargetIcon,
        text: typeof d.to === "number" ? <>set the estimate to <B>{formatMinutes(d.to)}</B></> : "cleared the estimate",
      };
    case "remaining":
      return {
        icon: TargetIcon,
        text: typeof d.to === "number" ? <>set the remaining effort to <B>{formatMinutes(d.to)}</B></> : "reset the remaining effort to estimate minus time logged",
      };
    case "parent": {
      const name = pick(d, "toKey", "toName");
      return { icon: TargetIcon, text: name ? <>moved this under <B>{name}</B></> : d.to === null ? "removed the parent" : "changed the parent" };
    }
    case "goal": {
      const name = pick(d, "toName", "name", "goalName");
      const cleared = d.to === null || d.goalId === null;
      return { icon: TargetIcon, text: name ? <>linked this to goal <B>{name}</B></> : cleared ? "removed the goal" : "changed the goal" };
    }
    case "cycle": {
      const name = pick(d, "toName", "name", "cycleName");
      const cleared = d.to === null || d.cycleId === null;
      return {
        icon: RepeatIcon,
        text: name ? <>moved this to sprint <B>{name}</B></> : cleared ? "moved this to the backlog" : "changed the sprint",
      };
    }
    case "field": {
      const field = pick(d, "field");
      const to = pick(d, "to");
      return {
        icon: PencilIcon,
        text: field ? (to ? <>set <B>{field}</B> to <B>{to === "true" ? "yes" : to}</B></> : <>changed <B>{field}</B></>) : "changed a field",
      };
    }
    case "release": {
      const name = pick(d, "toName");
      return {
        icon: PackageIcon,
        text: name ? <>put this in release <B>{name}</B></> : d.to === null ? "took this out of its release" : "changed the release",
      };
    }
    case "label_added":
    case "label_removed": {
      const name = pick(d, "name", "label", "labelName");
      const verb = item.kind === "label_added" ? "added" : "removed";
      return { icon: TagIcon, text: name ? <>{verb} the label <B>{name}</B></> : `${verb} a label` };
    }
    case "checklist_added": {
      const text = pick(d, "text", "item");
      return { icon: ListChecksIcon, text: text ? <>added <Q>{text}</Q> to the checklist</> : "added a checklist item" };
    }
    case "checklist_done": {
      const text = pick(d, "text", "item");
      const undone = d.done === false;
      return {
        icon: ListChecksIcon,
        text: text ? (
          <>
            {undone ? "unchecked" : "checked off"} <Q>{text}</Q>
          </>
        ) : undone ? (
          "unchecked a checklist item"
        ) : (
          "checked off a checklist item"
        ),
      };
    }
    case "dependency_added":
    case "dependency_removed": {
      const key = pick(d, "key", "dependsOnKey", "taskKey");
      const added = item.kind === "dependency_added";
      return {
        icon: LinkIcon,
        text: key ? (
          <>
            {added ? "marked this as waiting on" : "stopped waiting on"} <B>{key}</B>
          </>
        ) : added ? (
          "added a dependency"
        ) : (
          "removed a dependency"
        ),
      };
    }
    case "time_logged": {
      const mins = minutesLabel(d.minutes);
      return { icon: ClockIcon, text: mins ? <>logged <B>{mins}</B></> : "logged time" };
    }
    case "attachment_added":
    case "attachment_removed": {
      const name = pick(d, "filename");
      const added = item.kind === "attachment_added";
      return {
        icon: PaperclipIcon,
        text: name ? (
          <>
            {added ? "attached" : "removed"} <B>{name}</B>
          </>
        ) : added ? (
          "attached a file"
        ) : (
          "removed a file"
        ),
      };
    }
    case "checkin": {
      const undone = d.done === false;
      const period = str(d.period);
      return {
        icon: CheckIcon,
        text: undone ? (
          <>undid the check-in{period ? <> for <B>{period}</B></> : null}</>
        ) : (
          <>checked in{period ? <> for <B>{period}</B></> : null}</>
        ),
      };
    }
    case "imported": {
      const key = str(d.key);
      return { icon: ArrowRightIcon, text: key ? <>imported this from <B>{key}</B></> : "imported this task" };
    }
    default:
      return { icon: CircleDotIcon, text: "updated this task" };
  }
}

/* ─── Section ──────────────────────────────────────────────────────────── */

const PAGE = 15;

export function ActivitySection({ taskId }: TaskSectionProps) {
  const now = useNow();
  const [limit, setLimit] = useState(PAGE);
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; error: string } | { status: "ready"; items: ActivityItem[]; names: Record<string, string>; total: number }
  >({ status: "loading" });
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  useActivitySignal(taskId, refresh);

  useEffect(() => {
    let cancelled = false;
    listActivity(taskId, limit)
      .then((res) => {
        if (cancelled) return;
        setState(res.ok ? { status: "ready", items: res.items, names: res.names, total: res.total } : { status: "error", error: res.error });
      })
      .catch(() => !cancelled && setState({ status: "error", error: "Couldn't load the activity." }));
    return () => {
      cancelled = true;
    };
  }, [taskId, limit, tick]);

  return (
    <TaskSection title="Activity">
      {state.status === "loading" ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading activity">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2.5">
              <Skeleton className="size-5 rounded-full" />
              <Skeleton className="h-3.5 w-2/3" />
            </div>
          ))}
        </div>
      ) : state.status === "error" ? (
        <p className="text-sm text-muted-foreground">{state.error}</p>
      ) : state.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <>
          <ol className="relative space-y-0.5">
            {/* Thread line behind the avatars */}
            <span aria-hidden className="absolute top-3 bottom-3 left-[11px] w-px bg-border" />
            {state.items.map((item) => {
              const line = describe(item, state.names);
              const Icon = line.icon;
              return (
                <li key={item.id} className="relative flex items-start gap-2.5 py-1.5 text-sm">
                  <span className="relative flex size-6 shrink-0 items-center justify-center">
                    <PersonAvatar name={item.actorName} className="size-6 ring-2 ring-background" />
                    <span className="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-background text-muted-foreground ring-1 ring-border">
                      <Icon className="size-2.5" aria-hidden />
                    </span>
                  </span>
                  <p className="min-w-0 flex-1 pt-0.5 leading-snug text-muted-foreground">
                    <span className="font-medium text-foreground">{item.actorName}</span> {line.text}
                    <span aria-hidden className="mx-1.5 text-muted-foreground/60">
                      ·
                    </span>
                    <TimeAgo date={item.createdAt} now={now} className="text-xs whitespace-nowrap text-muted-foreground" />
                  </p>
                </li>
              );
            })}
          </ol>
          {state.total > state.items.length && (
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              onClick={() => setLimit((l) => l + 50)}
            >
              Show older activity ({state.total - state.items.length})
            </Button>
          )}
        </>
      )}
    </TaskSection>
  );
}
