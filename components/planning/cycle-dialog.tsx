"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DatePicker } from "@/components/projects/date-picker";
import { prettyDay } from "@/components/projects/dates";
import { saveCycle } from "@/app/actions/cycles";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NONE = "__none";
import { addDayKeys } from "./shared";

type Taken = { id: string; name: string; startDate: string; endDate: string };

export function CycleDialog({
  projectId,
  cycle,
  defaultStart,
  nextName,
  taken,
  releases = [],
  defaultReleaseId = null,
  children,
  open: openProp,
  onOpenChange,
  onSaved,
}: {
  projectId: string;
  /** Editing a planned cycle; omitted to create one. */
  cycle?: { id: string; name: string; startDate: string; weeks: 1 | 2 | 3 | 4; goal?: string | null; releaseId?: string | null };
  defaultStart: string;
  nextName: string;
  taken: Taken[];
  /** Releases the sprint can belong to (not shipped). */
  releases?: { id: string; name: string }[];
  /** Release picked for a new sprint (creating it inside a release's planning). */
  defaultReleaseId?: string | null;
  /** Trigger element; omit and pass `open`/`onOpenChange` to control it from outside (e.g. a menu item). */
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Called with the sprint's id after it is saved. */
  onSaved?: (id: string) => void;
}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (o: boolean) => {
    setOpenState(o);
    onOpenChange?.(o);
  };
  const [pending, start] = useTransition();
  const initial = () => ({
    name: cycle?.name ?? nextName,
    startDate: cycle?.startDate ?? defaultStart,
    weeks: cycle?.weeks ?? (2 as 1 | 2 | 3 | 4),
    goal: cycle?.goal ?? "",
    releaseId: (cycle ? (cycle.releaseId ?? null) : defaultReleaseId) as string | null,
  });
  const [form, setForm] = useState(initial);

  const endDate = form.startDate ? addDayKeys(form.startDate, form.weeks * 7 - 1) : "";
  const clash = endDate
    ? taken.find((c) => c.id !== cycle?.id && form.startDate <= c.endDate && c.startDate <= endDate)
    : undefined;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // Opened from inside another form (New task): don't submit that one too.
    e.stopPropagation();
    start(async () => {
      const res = await saveCycle({
        id: cycle?.id,
        projectId,
        name: form.name.trim() || undefined,
        startDate: form.startDate,
        weeks: form.weeks,
        goal: form.goal,
        releaseId: form.releaseId,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(cycle ? "Sprint updated" : "Sprint planned");
      setOpen(false);
      if (res.id) onSaved?.(res.id);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setForm(initial());
      }}
    >
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent className="gap-0 p-0 sm:max-w-md">
        <form onSubmit={submit}>
          <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
            <DialogTitle className="text-lg font-semibold tracking-tight">{cycle ? "Edit sprint" : "New sprint"}</DialogTitle>
            <DialogDescription className="text-xs">
              A short, fixed stretch of work. Unfinished tasks roll over when it ends.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 px-6 py-5">
            <div className="space-y-2">
              <Label htmlFor="cy-name">Name</Label>
              <Input
                id="cy-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder={nextName}
                maxLength={120}
                autoFocus
              />
            </div>
            {(releases.length > 0 || form.releaseId) && (
              <div className="space-y-2">
                <Label htmlFor="cy-release">Release</Label>
                <Select value={form.releaseId ?? NONE} onValueChange={(v) => setForm((f) => ({ ...f, releaseId: v === NONE ? null : v }))}>
                  <SelectTrigger id="cy-release" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {releases.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                    {form.releaseId && !releases.some((r) => r.id === form.releaseId) && (
                      <SelectItem value={form.releaseId}>Current release</SelectItem>
                    )}
                    <SelectItem value={NONE}>No release</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Work planned into this sprint is part of this release.</p>
              </div>
            )}
            <div className="space-y-2">
              <Label id="cy-len">Length</Label>
              <div role="radiogroup" aria-labelledby="cy-len" className="grid grid-cols-4 gap-2">
                {([1, 2, 3, 4] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="radio"
                    aria-checked={form.weeks === w}
                    onClick={() => setForm((f) => ({ ...f, weeks: w }))}
                    className={cn(
                      "h-9 rounded-md border text-sm font-medium transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      form.weeks === w && "border-primary bg-primary/5 text-primary hover:bg-primary/10",
                    )}
                  >
                    {w} week{w === 1 ? "" : "s"}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="cy-goal">
                Sprint goal <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id="cy-goal"
                value={form.goal}
                onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))}
                placeholder="Why this sprint matters, e.g. Customers can pay with UPI"
                maxLength={500}
                rows={2}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cy-start">Start date</Label>
              <DatePicker id="cy-start" value={form.startDate} onChange={(v) => setForm((f) => ({ ...f, startDate: v }))} />
              <p
                className={cn("text-xs", clash ? "text-destructive" : "text-muted-foreground")}
                role={clash ? "alert" : undefined}
              >
                {!endDate
                  ? "Pick a start date."
                  : clash
                    ? `Overlaps ${clash.name} (${prettyDay(clash.startDate)} – ${prettyDay(clash.endDate)}).`
                    : `Runs ${prettyDay(form.startDate)} – ${prettyDay(endDate)}.`}
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-3">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !form.startDate || Boolean(clash)}>
              {pending && <Loader2Icon className="animate-spin" />}
              {cycle ? "Save changes" : "Plan sprint"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
