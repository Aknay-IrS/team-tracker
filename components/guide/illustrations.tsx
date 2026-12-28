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

const ROLE_ART: Record<string, { icon: LucideIcon; tint: string }> = {
  user: { icon: UserRoundIcon, tint: "bg-sky-500/12 text-sky-600 dark:text-sky-400" },
  member: { icon: UsersRoundIcon, tint: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400" },
  owner: { icon: CrownIcon, tint: "bg-amber-500/14 text-amber-600 dark:text-amber-400" },
  po: { icon: CompassIcon, tint: "bg-violet-500/12 text-violet-600 dark:text-violet-400" },
  sm: { icon: HeartHandshakeIcon, tint: "bg-rose-500/12 text-rose-600 dark:text-rose-400" },
  admin: { icon: ShieldCheckIcon, tint: "bg-slate-500/14 text-slate-600 dark:text-slate-300" },
};

/** A role's picture: its icon on a soft tint of the role's colour. */
export function RoleArt({ id, size = "md" }: { id: string; size?: "sm" | "md" | "lg" }) {
  const art = ROLE_ART[id] ?? ROLE_ART.user;
  const Icon = art.icon;
  const box = size === "lg" ? "size-14 rounded-2xl" : size === "md" ? "size-11 rounded-xl" : "size-8 rounded-lg";
  const icon = size === "lg" ? "size-7" : size === "md" ? "size-5" : "size-4";
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center", box, art.tint)} aria-hidden>
      <Icon className={icon} strokeWidth={1.75} />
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
