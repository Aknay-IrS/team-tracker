"use client";

import { useEffect, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { splitBody } from "./format";

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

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
export function avatarTone(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

/** Small initials avatar, decorative unless `label` is given. */
export function PersonAvatar({ name, className, label }: { name: string; className?: string; label?: boolean }) {
  return (
    <Avatar
      className={cn("size-6", className)}
      {...(label ? { role: "img", "aria-label": name } : { "aria-hidden": true })}
    >
      <AvatarFallback className={cn("text-[10px] font-semibold", avatarTone(name))}>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

/* ─── Time ─────────────────────────────────────────────────────────────────── */

/** Re-renders every minute so relative times stay fresh while the panel is open. */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function relativeTime(date: Date | string, now: number) {
  const d = new Date(date).getTime();
  const s = Math.round((now - d) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return days === 1 ? "yesterday" : `${days}d ago`;
  const sameYear = new Date(d).getFullYear() === new Date(now).getFullYear();
  return new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

export const absoluteTime = (date: Date | string) =>
  new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** "2h ago" with the exact date and time on hover / focus. */
export function TimeAgo({ date, now, className }: { date: Date | string; now: number; className?: string }) {
  const iso = new Date(date).toISOString();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={iso} tabIndex={0} className={cn("rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50", className)}>
          {relativeTime(date, now)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{absoluteTime(date)}</TooltipContent>
    </Tooltip>
  );
}

/* ─── Rendering stored bodies ──────────────────────────────────────────────── */

const URL_RE = /(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])/g;

function Linkified({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(
      <a
        key={at}
        href={m[0]}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="text-primary underline-offset-2 [overflow-wrap:anywhere] hover:underline"
      >
        {m[0]}
      </a>,
    );
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** A mention chip; uses the person's current name when known. */
export function MentionChip({ name, isMe }: { name: string; isMe?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-baseline rounded-[4px] px-1 font-medium",
        isMe ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-primary/10 text-primary",
      )}
    >
      @{name}
    </span>
  );
}

/** Renders a stored comment body: text (linkified, pre-wrapped) with mention chips. */
export function RichBody({
  body,
  names,
  meId,
  className,
}: {
  body: string;
  /** Current names by user id (so renamed people show their new name). */
  names?: Record<string, string>;
  meId?: string;
  className?: string;
}) {
  return (
    <div className={cn("text-sm leading-relaxed break-words whitespace-pre-wrap", className)}>
      {splitBody(body).map((p, i) =>
        p.type === "text" ? (
          <Linkified key={i} text={p.text} />
        ) : (
          <MentionChip key={i} name={names?.[p.id] ?? p.name} isMe={p.id === meId} />
        ),
      )}
    </div>
  );
}
