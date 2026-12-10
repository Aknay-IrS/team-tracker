"use client";

import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/projects/date-picker";
import { CopyButton } from "./copy-button";
import { ProjectSelect, type ProjectOption } from "./project-select";
import { useQueryNav } from "./use-query-nav";

export function StandupControls({
  day,
  today,
  projectId,
  projects,
  text,
}: {
  day: string;
  today: string;
  projectId: string | null;
  projects: ProjectOption[];
  text: string;
}) {
  const { set, pending } = useQueryNav();
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="flex items-center gap-2">
        <DatePicker
          id="standup-day"
          className="w-full sm:w-48"
          value={day}
          onChange={(v) => set({ day: v && v !== today ? v : null })}
          placeholder="Today"
        />
        {day !== today && (
          <Button variant="ghost" size="sm" onClick={() => set({ day: null })}>
            Today
          </Button>
        )}
      </div>
      <ProjectSelect
        projects={projects}
        value={projectId ?? "all"}
        allLabel="All my projects"
        onChange={(v) => set({ project: v === "all" ? null : v })}
      />
      <div className="flex items-center gap-2 sm:ml-auto">
        {pending && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
        <CopyButton text={text} label="Copy for everyone" />
      </div>
    </div>
  );
}
