"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/projects/date-picker";
import { shortDay } from "@/components/projects/dates";
import { deleteTimeEntry, getTimeEntries, logTime, type TimeData } from "@/app/actions/time";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { announceTaskActivity } from "./activity";
import { TaskSection } from "../task-section";

/** 90 → "1h 30m", 45 → "45m", 120 → "2h". */
function formatMinutes(total: number) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function TimeSection({ taskId, canEdit }: TaskSectionProps) {
  const [data, setData] = useState<TimeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [pending, start] = useTransition();
  const [duration, setDuration] = useState("");
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getTimeEntries(taskId);
      if (cancelled) return;
      if (res.ok) {
        setData(res.data);
        setError(null);
      } else setError(res.error);
    })().catch(() => !cancelled && setError("Couldn't load time entries."));
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);

  const today = data?.today ?? "";
  const effectiveDay = day || today;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!duration.trim()) return toast.error('How long? For example "1h 30m" or "45m".');
    start(async () => {
      const res = await logTime({ taskId, duration, day: effectiveDay, note: note.trim() || undefined });
      if (!res.ok) toast.error(res.error);
      else {
        setDuration("");
        setNote("");
        setDay("");
        announceTaskActivity(taskId);
      }
      reload();
    });
  }

  function remove(id: string) {
    start(async () => {
      const res = await deleteTimeEntry(id);
      if (!res.ok) toast.error(res.error);
      else announceTaskActivity(taskId);
      reload();
    });
  }

  return (
    <TaskSection
      title="Time"
      actions={
        data && data.totalMinutes > 0 ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            Total <span className="font-medium text-foreground">{formatMinutes(data.totalMinutes)}</span>
          </span>
        ) : undefined
      }
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!data && !error && <div className="h-8 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading time entries" />}
      {data && (
        <div className={cn("space-y-2", pending && "cursor-progress")}>
          {canEdit && (
            <form onSubmit={submit} className="space-y-2" aria-label="Log time">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`time-duration-${taskId}`} className="sr-only">
                  Time spent
                </label>
                <Input
                  id={`time-duration-${taskId}`}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="1h 30m"
                  maxLength={40}
                  autoComplete="off"
                  className="h-8 w-24 text-sm"
                />
                <DatePicker
                  value={effectiveDay}
                  onChange={(v) => setDay(v)}
                  placeholder="Day"
                  className="w-40 [&_button]:h-8 [&_button]:text-sm"
                />
                <Button type="submit" size="sm" disabled={pending}>
                  Log time
                </Button>
              </div>
              <label htmlFor={`time-note-${taskId}`} className="sr-only">
                Note (optional)
              </label>
              <Input
                id={`time-note-${taskId}`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note (optional)"
                maxLength={500}
                className="h-8 text-sm"
              />
            </form>
          )}

          {data.entries.length === 0 ? (
            <p className="text-xs text-muted-foreground">No time logged yet.</p>
          ) : (
            <ul className="-mx-1.5" aria-label="Time entries">
              {data.entries.map((e) => (
                <li key={e.id} className="group/time flex items-start gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted/60">
                  <span className="w-14 shrink-0 font-medium tabular-nums">{formatMinutes(e.minutes)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="text-foreground/80">{e.userName}</span>
                    <span className="text-muted-foreground"> · {shortDay(e.day, today)}</span>
                    {e.note && <span className="block text-xs break-words text-muted-foreground">{e.note}</span>}
                  </span>
                  {e.mine && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      disabled={pending}
                      onClick={() => remove(e.id)}
                      aria-label={`Delete ${formatMinutes(e.minutes)} logged on ${shortDay(e.day, today)}`}
                      className="text-muted-foreground opacity-0 group-hover/time:opacity-100 focus-visible:opacity-100"
                    >
                      <Trash2Icon />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </TaskSection>
  );
}
