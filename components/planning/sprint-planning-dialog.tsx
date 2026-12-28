"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertTriangleIcon, GaugeIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getSprintPlan, saveCapacity } from "@/app/actions/scrum";
import type { SprintPlan } from "@/lib/scrum";
import { cn } from "@/lib/utils";
import { pts } from "./shared";

/** Sprint planning: who is available, how much the team usually finishes, and how much is in the sprint. */
export function SprintPlanningDialog({
  cycleId,
  name,
  canEdit,
  open,
  onOpenChange,
}: {
  cycleId: string;
  name: string;
  canEdit: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [plan, setPlan] = useState<SprintPlan | null>(null);
  const [rows, setRows] = useState<{ userId: string; name: string; daysOff: string; hoursPerDay: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getSprintPlan(cycleId)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) return setError(res.error);
        setPlan(res.data);
        setRows(res.data.rows.map((r) => ({ userId: r.userId, name: r.name, daysOff: String(r.daysOff), hoursPerDay: String(r.hoursPerDay) })));
      })
      .catch(() => !cancelled && setError("Couldn't load the sprint plan."));
    return () => {
      cancelled = true;
    };
  }, [cycleId, open]);

  const days = plan?.workingDays ?? 0;
  const live = rows.map((r) => {
    const off = Math.min(days, Math.max(0, Number(r.daysOff) || 0));
    const hpd = Math.min(12, Math.max(0, Number(r.hoursPerDay) || 0));
    return { ...r, available: days - off, hours: Math.round((days - off) * hpd * 10) / 10 };
  });
  const capacityHours = Math.round(live.reduce((s, r) => s + r.hours, 0) * 10) / 10;
  const fullDays = live.length * days;
  const availDays = live.reduce((s, r) => s + r.available, 0);
  const suggested = plan?.avgVelocity == null ? null : Math.round(plan.avgVelocity * (fullDays ? availDays / fullDays : 1));
  const overPoints = suggested !== null && plan ? plan.committedPoints > suggested : false;
  const overHours = plan ? plan.committedHours > capacityHours && capacityHours > 0 : false;

  function save() {
    start(async () => {
      const res = await saveCapacity(
        cycleId,
        rows.map((r) => ({ userId: r.userId, daysOff: Math.max(0, Math.round(Number(r.daysOff) || 0)), hoursPerDay: Math.max(0, Number(r.hoursPerDay) || 0) })),
      );
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Capacity saved");
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
          <DialogTitle className="text-lg font-semibold tracking-tight">Plan {name}</DialogTitle>
          <DialogDescription className="text-xs">
            Set days off and focus hours. The suggestion scales the team&apos;s recent velocity by who is available.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5 px-6 py-5">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {!plan && !error && <div className="h-40 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading" />}
          {plan && (
            <>
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4">
                <Tile label="Velocity" value={plan.avgVelocity === null ? "–" : pts(plan.avgVelocity)} hint={plan.avgVelocity === null ? "No finished sprints yet" : "Average, last 3 sprints"} />
                <Tile label="Suggested" value={suggested === null ? "–" : pts(suggested)} hint="For this team this sprint" />
                <Tile
                  label="In the sprint"
                  value={pts(plan.committedPoints)}
                  hint={plan.unpointed ? `${plan.unpointed} without points` : "All pointed"}
                  warn={overPoints}
                />
                <Tile label="Hours" value={`${plan.committedHours} / ${capacityHours} h`} hint="Estimated / available" warn={overHours} />
              </dl>
              {(overPoints || overHours) && (
                <p className="flex items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm text-amber-800 dark:text-warning">
                  <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {overPoints
                    ? `This sprint holds ${pts(plan.committedPoints)}, more than the ${pts(suggested ?? 0)} the team usually finishes with this availability. Consider moving something back to the backlog.`
                    : `The estimates add up to ${plan.committedHours} h, more than the ${capacityHours} h the team has.`}
                </p>
              )}
              {plan.velocities.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <GaugeIcon className="size-3.5" aria-hidden /> Recent sprints:
                  {plan.velocities.map((v, i) => (
                    <span key={i} className="rounded-full border px-2 py-0.5 tabular-nums">
                      {v.name} · {pts(v.points)}
                    </span>
                  ))}
                </div>
              )}
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <caption className="sr-only">Team capacity for {name}</caption>
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left font-medium">Person</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Days off</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Hours / day</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Available</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {live.map((r, i) => (
                      <tr key={r.userId}>
                        <th scope="row" className="px-3 py-1.5 text-left font-medium">{r.name}</th>
                        <td className="px-3 py-1.5 text-right">
                          <Input
                            type="number"
                            min={0}
                            max={days}
                            inputMode="numeric"
                            value={r.daysOff}
                            disabled={!canEdit}
                            aria-label={`${r.name} days off`}
                            onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, daysOff: e.target.value } : x)))}
                            className="ml-auto h-8 w-20 text-right"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <Input
                            type="number"
                            min={0}
                            max={12}
                            step={0.5}
                            inputMode="decimal"
                            value={r.hoursPerDay}
                            disabled={!canEdit}
                            aria-label={`${r.name} focus hours per day`}
                            onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, hoursPerDay: e.target.value } : x)))}
                            className="ml-auto h-8 w-20 text-right"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-right text-muted-foreground tabular-nums">
                          {r.available} d · {r.hours} h
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t bg-muted/30 text-xs">
                    <tr>
                      <th scope="row" className="px-3 py-2 text-left font-medium">Team · {days} working days</th>
                      <td />
                      <td />
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{capacityHours} h</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {!live.length && <p className="text-xs text-muted-foreground">Add members to the project to plan capacity.</p>}
            </>
          )}
        </div>
        <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {canEdit ? "Cancel" : "Close"}
          </Button>
          {canEdit && (
            <Button type="button" onClick={save} disabled={pending || !plan || !rows.length}>
              {pending && <Loader2Icon className="animate-spin" />}
              Save capacity
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Tile({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div className="flex flex-col bg-card px-3 py-2.5">
      <dt className="text-[11px] font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("text-lg font-semibold tracking-tight tabular-nums", warn && "text-amber-700 dark:text-warning")}>{value}</dd>
      {hint && <dd className="text-[11px] text-muted-foreground">{hint}</dd>}
    </div>
  );
}
