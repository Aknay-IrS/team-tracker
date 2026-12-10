"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { COLOR_CLASSES } from "@/lib/constants";
import { cn } from "@/lib/utils";

export type ProjectOption = { id: string; key: string; name: string; color: string };

export function ProjectSelect({
  projects,
  value,
  onChange,
  allLabel,
  className,
}: {
  projects: ProjectOption[];
  value: string;
  onChange: (id: string) => void;
  /** When set, offers an "all projects" option with value "all". */
  allLabel?: string;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Project" className={cn("w-full sm:w-56", className)}>
        <SelectValue placeholder="Choose a project" />
      </SelectTrigger>
      <SelectContent>
        {allLabel && <SelectItem value="all">{allLabel}</SelectItem>}
        {projects.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            <span className={cn("size-2 shrink-0 rounded-[3px]", (COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate).dot)} aria-hidden />
            <span className="truncate">{p.name}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{p.key}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
