"use client";

import { useEffect, useRef, useState } from "react";
import {
  CompassIcon,
  CrownIcon,
  HeartHandshakeIcon,
  ShieldCheckIcon,
  UserRoundIcon,
  UsersRoundIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A tiny animated board: one card travels To do → Doing → Done and gets its tick, on a loop.
 * Pure SVG + CSS keyframes (globals.css: tt-guide-*), so it costs nothing to run and stops for reduced motion.
 */
export function BoardScene({ className }: { className?: string }) {
  const cols = [
    { x: 8, label: "To do" },
    { x: 112, label: "Doing" },
    { x: 216, label: "Done" },
  ];
  return (
    <svg viewBox="0 0 320 190" role="img" aria-label="A card moving across a board from To do to Done" className={cn("h-auto w-full", className)}>
      {cols.map((c) => (
        <g key={c.label}>
          <rect x={c.x} y="8" width="96" height="174" rx="12" className="fill-muted/70" />
          <text x={c.x + 12} y="30" className="fill-muted-foreground text-[11px] font-medium">
            {c.label}
          </text>
        </g>
      ))}
      {/* cards that stay put */}
      <rect x="18" y="42" width="76" height="30" rx="7" className="fill-card stroke-border" />
      <rect x="26" y="52" width="40" height="5" rx="2.5" className="fill-muted-foreground/30" />
      <rect x="26" y="61" width="26" height="4" rx="2" className="fill-muted-foreground/20" />
      <rect x="122" y="42" width="76" height="30" rx="7" className="fill-card stroke-border" />
      <rect x="130" y="52" width="48" height="5" rx="2.5" className="fill-muted-foreground/30" />
      <rect x="130" y="61" width="22" height="4" rx="2" className="fill-muted-foreground/20" />
      <rect x="226" y="42" width="76" height="30" rx="7" className="fill-card stroke-border" />
      <rect x="234" y="52" width="36" height="5" rx="2.5" className="fill-muted-foreground/30" />
      <path d="M284 55 l4 4 l7 -8" className="fill-none stroke-primary/60" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

      {/* the travelling card */}
      <g className="tt-guide-card">
        <rect x="18" y="84" width="76" height="40" rx="8" className="fill-primary" />
        <rect x="27" y="95" width="44" height="6" rx="3" className="fill-primary-foreground/80" />
        <rect x="27" y="106" width="28" height="5" rx="2.5" className="fill-primary-foreground/55" />
        <circle cx="82" cy="112" r="6" className="fill-primary-foreground/90" />
        <path d="M79 112 l2.2 2.2 l4 -4.4" className="tt-guide-tick fill-none stroke-primary" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* the pointer that drags it */}
      <g className="tt-guide-hand">
        <path d="M74 118 l0 16 l4 -4 l3 7 l3 -1.4 l-3 -7 l5.5 0 z" className="fill-foreground stroke-background" strokeWidth="1.2" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

const ROLE_ART: Record<string, { icon: LucideIcon; tint: string; ring: string }> = {
  user: { icon: UserRoundIcon, tint: "bg-sky-500/12 text-sky-600 dark:text-sky-400", ring: "bg-sky-500/40" },
  member: { icon: UsersRoundIcon, tint: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400", ring: "bg-emerald-500/40" },
  owner: { icon: CrownIcon, tint: "bg-amber-500/14 text-amber-600 dark:text-amber-400", ring: "bg-amber-500/45" },
  po: { icon: CompassIcon, tint: "bg-violet-500/12 text-violet-600 dark:text-violet-400", ring: "bg-violet-500/40" },
  sm: { icon: HeartHandshakeIcon, tint: "bg-rose-500/12 text-rose-600 dark:text-rose-400", ring: "bg-rose-500/40" },
  admin: { icon: ShieldCheckIcon, tint: "bg-slate-500/14 text-slate-600 dark:text-slate-300", ring: "bg-slate-500/45" },
};

/** A role's picture: its icon in a soft coloured badge, with two little orbiting dots. */
export function RoleArt({ id, size = "md", animate = false }: { id: string; size?: "sm" | "md" | "lg"; animate?: boolean }) {
  const art = ROLE_ART[id] ?? ROLE_ART.user;
  const Icon = art.icon;
  const box = size === "lg" ? "size-20" : size === "md" ? "size-14" : "size-10";
  const icon = size === "lg" ? "size-9" : size === "md" ? "size-6" : "size-5";
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center rounded-2xl", box, art.tint, animate && "tt-guide-float")} aria-hidden>
      <Icon className={icon} strokeWidth={1.8} />
      <span className={cn("absolute -top-1 -right-1 size-2.5 rounded-full", art.ring, animate && "tt-guide-twinkle")} />
      <span className={cn("absolute -bottom-0.5 -left-1 size-1.5 rounded-full", art.ring, animate && "tt-guide-twinkle [animation-delay:700ms]")} />
    </span>
  );
}

/** Fades and lifts its children in the first time they scroll into view. */
export function Reveal({
  children,
  className,
  delay = 0,
  as: Tag = "div",
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  as?: "div" | "li" | "section";
}) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      const t = setTimeout(() => setShown(true), 0);
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag
      ref={ref as never}
      data-shown={shown}
      style={{ transitionDelay: shown ? `${delay}ms` : undefined }}
      className={cn(
        "translate-y-3 opacity-0 transition-[opacity,translate] duration-500 ease-out data-[shown=true]:translate-y-0 data-[shown=true]:opacity-100 motion-reduce:translate-y-0 motion-reduce:opacity-100 motion-reduce:transition-none",
        className,
      )}
    >
      {children}
    </Tag>
  );
}
