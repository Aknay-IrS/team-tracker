"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { shortDay, toDayKey } from "@/components/projects/dates";
import { getPlanningFields, setTaskCycle, setTaskGoal, setTaskSize, type PlanningData } from "@/app/actions/planning-fields";
import { COLOR_CLASSES } from "@/lib/constants";
import type { TaskSize } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { announceTaskActivity } from "./activity";
import { TaskSection } from "../task-section";

const NONE = "__none";
const SIZES: { value: TaskSize; label: string; hint: string }[] = [
  { value: "s", label: "S", hint: "Small (1 point)" },
  { value: "m", label: "M", hint: "Medium (2 points)" },
  { value: "l", label: "L", hint: "Large (3 points)" },
];
const CYCLE_STATUS = { planned: "Planned", active: "Active", completed: "Completed" } as const;

export function PlanningSection({ taskId, canEdit }: TaskSectionProps) {
  const [data, setData] = useState<PlanningData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [pending, start] = useTransition();
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getPlanningFields(taskId);
      if (cancelled) return;
      if (res.ok) {
        setData(res.data);
        setError(null);
      } else setError(res.error);
    })().catch(() => !cancelled && setError("Couldn't load planning fields."));
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);

  function update(patch: Partial<PlanningData>, call: () => Promise<{ ok: boolean; error?: string }>) {
    setData((d) => (d ? { ...d, ...patch } : d));
    start(async () => {
      const res = await call();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else announceTaskActivity(taskId);
      reload();
    });
  }

  const disabled = !canEdit || pending;

  return (
    <TaskSection title="Planning">
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!data && !error && <div className="h-8 w-64 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading planning fields" />}
      {data && (
        <dl className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3 gap-y-2.5 text-sm">
          <dt className="text-xs font-medium text-muted-foreground" id={`size-label-${taskId}`}>
            Size
          </dt>
          <dd>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={data.size ?? ""}
              disabled={disabled}
              aria-labelledby={`size-label-${taskId}`}
              onValueChange={(v) => {
                const size = (v || null) as TaskSize | null;
                update({ size }, () => setTaskSize(taskId, size));
              }}
            >
              {SIZES.map((s) => (
                <ToggleGroupItem key={s.value} value={s.value} aria-label={s.hint} title={s.hint} className="w-9 text-xs">
                  {s.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </dd>

          {data.projectId && (
            <>
              <dt className="text-xs font-medium text-muted-foreground">Goal</dt>
              <dd className="min-w-0">
                {data.goals.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No goals in this project yet. Add them on the project&apos;s Goals tab.</p>
                ) : (
                  <Select
                    value={data.goalId ?? NONE}
                    disabled={disabled}
                    onValueChange={(v) => {
                      const goalId = v === NONE ? null : v;
                      update({ goalId }, () => setTaskGoal(taskId, goalId));
                    }}
                  >
                    <SelectTrigger size="sm" aria-label="Goal" className="w-56 max-w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>No goal</SelectItem>
                      {data.goals.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          <span className={cn("size-2 shrink-0 rounded-full", (COLOR_CLASSES[g.color] ?? COLOR_CLASSES.slate).dot)} aria-hidden />
                          <span className="truncate">{g.name}</span>
                          {g.status === "done" && <span className="text-xs text-muted-foreground">(done)</span>}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </dd>

              {data.cadence === "once" && (
                <>
                  <dt className="text-xs font-medium text-muted-foreground">Cycle</dt>
                  <dd className="min-w-0">
                    {data.cycles.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No cycles planned. Create one on the project&apos;s Backlog tab.</p>
                    ) : (
                      <Select
                        value={data.cycleId ?? NONE}
                        disabled={disabled}
                        onValueChange={(v) => {
                          const cycleId = v === NONE ? null : v;
                          update({ cycleId }, () => setTaskCycle(taskId, cycleId));
                        }}
                      >
                        <SelectTrigger size="sm" aria-label="Cycle" className="w-56 max-w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Backlog (no cycle)</SelectItem>
                          {data.cycles.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              <span className="truncate">{c.name}</span>
                              <span className="text-xs text-muted-foreground">
                                {c.status !== "planned" ? CYCLE_STATUS[c.status] : `${shortDay(c.startDate, toDayKey(new Date()))} – ${shortDay(c.endDate, toDayKey(new Date()))}`}
                              </span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </dd>
                </>
              )}
            </>
          )}
        </dl>
      )}
    </TaskSection>
  );
}
