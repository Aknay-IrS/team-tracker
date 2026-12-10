"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function AuditFilter({ value, options }: { value: string; options: { value: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Select
      value={value}
      onValueChange={(v) =>
        start(() => router.push(v === "all" ? "/admin/audit" : `/admin/audit?action=${encodeURIComponent(v)}`))
      }
    >
      <SelectTrigger className="w-52" aria-label="Filter events" data-pending={pending || undefined}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All events</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
