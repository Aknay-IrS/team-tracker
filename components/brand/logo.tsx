"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { PRODUCT_MARK, useBrandMark } from "./brand-context";

/**
 * Team Tracker mark: a header bar over a check — "the plan, done".
 * Same drawing as app/icon.svg (the favicon); keep the two in sync.
 */
function ProductMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8 shrink-0", className)}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3B82F6" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${id})`} />
      <rect x="7" y="7.5" width="18" height="4" rx="2" fill="#fff" />
      <path
        d="M10 18.5l4.2 4.2L23 14"
        fill="none"
        stroke="#fff"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Square mark. Shows the workspace's app icon when one is set (Admin → Branding),
 * otherwise the Team Tracker mark. `product` always shows Team Tracker's own mark
 * (landing and "Why Team Tracker" pages are about the product).
 */
export function LogoMark({ className, product }: { className?: string; product?: boolean }) {
  const ctx = useBrandMark();
  const mark = product ? PRODUCT_MARK : ctx;
  if (!mark.iconUrl) return <ProductMark className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny same-origin PNG, already sized server-side
    <img
      src={mark.iconUrl}
      alt=""
      aria-hidden
      width={32}
      height={32}
      className={cn("size-8 shrink-0 rounded-lg object-contain", className)}
    />
  );
}

/**
 * Logo + name. With a workspace logo, the logo image alone (it usually contains
 * the name); otherwise mark + workspace name.
 */
export function Logo({ className, markClassName, product }: { className?: string; markClassName?: string; product?: boolean }) {
  const ctx = useBrandMark();
  const mark = product ? PRODUCT_MARK : ctx;
  if (mark.logoUrl) {
    return (
      <span className={cn("inline-flex items-center", className)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- same-origin PNG of unknown aspect ratio */}
        <img src={mark.logoUrl} alt={mark.name} className="h-8 w-auto max-w-[200px] object-contain" />
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} product={product} />
      <span className="text-[15px] font-semibold tracking-tight text-foreground">{mark.name}</span>
    </span>
  );
}
