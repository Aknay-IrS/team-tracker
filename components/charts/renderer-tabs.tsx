"use client";

import { BarChart3Icon, ListIcon } from "lucide-react";
import type { ChartContext, ChartDef } from "@/lib/chart-model";
import { cn } from "@/lib/utils";

/** What a tracker view needs for its Charts renderer. */
export type ChartsProps = {
  ctx: ChartContext;
  charts: ChartDef[];
  isAdmin: boolean;
  /** Chart ids already on the project dashboard. */
  onDashboard: string[];
  tz: string;
};

/** Tuleap's report renderers as tabs: the list, and the charts. */
export function RendererTabs({
  value,
  onChange,
  list,
  charts,
}: {
  value: "list" | "charts";
  onChange: (v: "list" | "charts") => void;
  list: string;
  charts: string;
}) {
  const tabs = [
    ["list", list, ListIcon],
    ["charts", charts, BarChart3Icon],
  ] as const;
  return (
    <div role="tablist" aria-label="View" className="flex gap-4 border-b">
      {tabs.map(([v, label, Icon]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={value === v}
          onClick={() => {
            onChange(v);
            // Keep the choice in the address, so a link or a refresh opens the same view.
            const url = new URL(window.location.href);
            if (v === "charts") url.searchParams.set("view", "charts");
            else url.searchParams.delete("view");
            window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
          }}
          className={cn(
            "-mb-px flex items-center gap-1.5 border-b-2 px-0.5 pb-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            value === v ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden /> {label}
        </button>
      ))}
    </div>
  );
}
