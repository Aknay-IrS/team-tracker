"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DatePicker } from "@/components/projects/date-picker";
import { announceTaskActivity } from "@/components/task-panel/sections/activity";
import { getTimeEntries, logTime } from "@/app/actions/time";
import { formatMinutes } from "@/lib/effort";

/** Quick "Log time" on a task without opening its panel. Controlled: render it outside any menu. */
export function LogTimeDialog({
  taskId,
  taskKey,
  taskTitle,
  open,
  onOpenChange,
}: {
  taskId: string;
  taskKey: string;
  taskTitle: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // Remember what opened the dialog so focus can go back there. Opened from a menu item, that's
  // the menu's trigger (the item itself is gone by the time the dialog closes). Layout effect:
  // runs before the dialog moves focus inside.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement as HTMLElement | null;
    const menu = active?.closest<HTMLElement>("[role=menu]");
    opener.current = menu?.id ? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`) : active;
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-5 sm:max-w-sm"
        onCloseAutoFocus={(e) => {
          const el = opener.current;
          if (el?.isConnected) {
            e.preventDefault();
            el.focus();
          }
        }}
      >
        {/* Mounted only while open, so every opening starts with a fresh form. */}
        {open && <LogTimeForm taskId={taskId} taskKey={taskKey} taskTitle={taskTitle} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function LogTimeForm({
  taskId,
  taskKey,
  taskTitle,
  onDone,
}: {
  taskId: string;
  taskKey: string;
  taskTitle: string;
  onDone: () => void;
}) {
  const uid = useId();
  const [pending, start] = useTransition();
  const [duration, setDuration] = useState("");
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const [today, setToday] = useState("");
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    getTimeEntries(taskId)
      .then((res) => {
        if (cancelled || !res.ok) return;
        setToday(res.data.today);
        setTotal(res.data.totalMinutes);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  const effectiveDay = day || today;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const d = duration.trim();
    if (!d) return toast.error('How long? For example "1h 30m" or "45m".');
    if (!effectiveDay) return toast.error("Pick a day.");
    start(async () => {
      const res = await logTime({ taskId, duration: d, day: effectiveDay, note: note.trim() || undefined });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Logged ${d} on ${taskKey}`);
      announceTaskActivity(taskId);
      onDone();
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader className="pr-8">
        <DialogTitle>Log time</DialogTitle>
        <DialogDescription className="truncate" title={taskTitle}>
          <span className="font-mono text-xs">{taskKey}</span> · {taskTitle}
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor={`${uid}-duration`}>Duration</Label>
          <Input
            id={`${uid}-duration`}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            placeholder="e.g. 1h 30m"
            maxLength={40}
            autoComplete="off"
            autoFocus
            required
            aria-required="true"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${uid}-day`}>Day</Label>
          <DatePicker id={`${uid}-day`} value={effectiveDay} onChange={setDay} placeholder="Pick a day" className="w-full" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${uid}-note`}>
            Note <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id={`${uid}-note`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            autoComplete="off"
          />
        </div>
        <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
          {total === null ? "\u00a0" : total === 0 ? "Nothing logged yet." : (
            <>
              Logged so far: <span className="font-medium text-foreground">{formatMinutes(total)}</span>
            </>
          )}
        </p>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Log time
        </Button>
      </DialogFooter>
    </form>
  );
}
