"use client";

import { useSearchParams } from "next/navigation";
import { Tabs } from "@/components/ui/tabs";

/** Tabs whose open tab lives in ?tab=, so sidebar links and shared links open the right one. */
export function UrlTabs({
  values,
  defaultValue,
  className,
  children,
}: {
  values: string[];
  defaultValue: string;
  className?: string;
  children: React.ReactNode;
}) {
  const params = useSearchParams();
  const asked = params.get("tab");
  const value = asked && values.includes(asked) ? asked : defaultValue;
  return (
    <Tabs
      value={value}
      onValueChange={(v) => {
        const url = new URL(window.location.href);
        url.searchParams.set("tab", v);
        window.history.replaceState(null, "", url);
      }}
      className={className}
    >
      {children}
    </Tabs>
  );
}
