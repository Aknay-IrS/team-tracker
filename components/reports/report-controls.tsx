"use client";

import { useState } from "react";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, DownloadIcon, Loader2Icon, PrinterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fromDayKey, toDayKey } from "@/components/projects/dates";
import { addDays, weekBounds } from "@/lib/periods";
import { CopyButton } from "./copy-button";
import { ProjectSelect, type ProjectOption } from "./project-select";
import { useQueryNav } from "./use-query-nav";

export function ReportControls({
  projects,
  projectId,
  week,
  weekLabel,
  currentWeek,
  text,
}: {
  projects: ProjectOption[];
  projectId: string;
  week: string;
  weekLabel: string;
  currentWeek: string;
  text: string;
}) {
  const { set, pending } = useQueryNav();
  const [open, setOpen] = useState(false);
  const goWeek = (monday: string) => set({ week: monday === currentWeek ? null : monday });
  return (
    <div className="flex flex-col gap-2 print:hidden lg:flex-row lg:items-center">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <ProjectSelect projects={projects} value={projectId} onChange={(v) => set({ project: v })} />
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Previous week" onClick={() => goWeek(addDays(week, -7))}>
            <ChevronLeftIcon />
          </Button>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" className="min-w-0 flex-1 justify-start font-normal sm:w-52 sm:flex-none" aria-label={`Week: ${weekLabel}. Choose a week`}>
                <CalendarIcon className="size-4 opacity-60" />
                <span className="truncate">{weekLabel}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                mode="single"
                weekStartsOn={1}
                selected={fromDayKey(week)}
                defaultMonth={fromDayKey(week)}
                onSelect={(d) => {
                  if (d) goWeek(weekBounds(toDayKey(d))[0]);
                  setOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next week"
            disabled={week >= currentWeek}
            onClick={() => goWeek(addDays(week, 7))}
          >
            <ChevronRightIcon />
          </Button>
          {week !== currentWeek && (
            <Button variant="ghost" size="sm" onClick={() => goWeek(currentWeek)}>
              This week
            </Button>
          )}
        </div>
        {pending && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
        <CopyButton text={text} label="Copy summary" />
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <PrinterIcon /> Print
        </Button>
        <Button size="sm" asChild>
          <a href={`/api/reports/${projectId}?week=${week}`} download>
            <DownloadIcon /> Download PDF
          </a>
        </Button>
      </div>
    </div>
  );
}
