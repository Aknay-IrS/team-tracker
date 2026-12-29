"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { shortDay, toDayKey } from "@/components/projects/dates";
import { getPlanningFields, setTaskCycle, setTaskGoal, type PlanningData } from "@/app/actions/planning-fields";
import { getReleaseOptions, setTaskRelease, type ReleaseOption } from "@/app/actions/releases";
import { COLOR_CLASSES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { announceTaskActivity } from "./activity";
import { TaskSection } from "../task-section";

const NONE = "__none";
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
  // Personal tasks have no goals or cycles: nothing to show.
  if (data && !data.projectId) return null;

  return (
    <TaskSection title="Planning">
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!data && !error && <div className="h-8 w-64 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading planning fields" />}
      {data && (
        <dl className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3 gap-y-2.5 text-sm">
          {data.projectId && (
            <>
              <dt className="text-xs font-medium text-muted-foreground">Goal</dt>
              <dd className="min-w-0">
                {data.goals.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No goals in this project yet. An admin adds them in the project&apos;s Administration.</p>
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
                  <dt className="text-xs font-medium text-muted-foreground">Release</dt>
                  <dd className="min-w-0">
                    <ReleaseField taskId={taskId} canEdit={canEdit} version={version} onChanged={reload} />
                  </dd>
                  <dt className="text-xs font-medium text-muted-foreground">Sprint</dt>
                  <dd className="min-w-0">
                    {data.cycles.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No sprints yet. Create one with New sprint on the project&apos;s Backlog.</p>
                    ) : (
                      <Select
                        value={data.cycleId ?? NONE}
                        disabled={disabled}
                        onValueChange={(v) => {
                          const cycleId = v === NONE ? null : v;
                          update({ cycleId }, () => setTaskCycle(taskId, cycleId));
                        }}
                      >
                        <SelectTrigger size="sm" aria-label="Sprint" className="w-56 max-w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Backlog (no sprint)</SelectItem>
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

const RELEASE_STATUS = { planned: "Planned", in_progress: "In progress", released: "Released" } as const;

/** Release picker; without its own release, a task ships with its parent's. */
function ReleaseField({ taskId, canEdit, version, onChanged }: { taskId: string; canEdit: boolean; version: number; onChanged: () => void }) {
  const [data, setData] = useState<{ releaseId: string | null; inherited: string | null; options: ReleaseOption[] } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let cancelled = false;
    getReleaseOptions(taskId)
      .then((res) => {
        if (!cancelled && res.ok) setData(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);

  if (!data) return <div className="h-8 w-56 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading releases" />;
  if (!data.options.length) {
    return <p className="text-xs text-muted-foreground">No releases yet. Add them on the project&apos;s Releases tab.</p>;
  }
  const current = data.options.find((o) => o.id === data.releaseId);
  const locked = current?.status === "released";
  return (
    <div className="space-y-1">
      <Select
        value={data.releaseId ?? NONE}
        disabled={!canEdit || pending || locked}
        onValueChange={(v) => {
          const releaseId = v === NONE ? null : v;
          setData((d) => (d ? { ...d, releaseId } : d));
          start(async () => {
            const res = await setTaskRelease(taskId, releaseId);
            if (!res.ok) toast.error(res.error);
            else announceTaskActivity(taskId);
            onChanged();
          });
        }}
      >
        <SelectTrigger size="sm" aria-label="Release" className="w-56 max-w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{data.inherited ? `With its parent (${data.inherited})` : "No release"}</SelectItem>
          {data.options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              <span className="truncate">{o.name}</span>
              <span className="text-xs text-muted-foreground">{RELEASE_STATUS[o.status]}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {locked && <p className="text-[11px] text-muted-foreground">Shipped. Reopen the release to move this.</p>}
    </div>
  );
}
