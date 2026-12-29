"use client";

import { useCallback, useEffect, useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PointsChip, TaskTypeIcon } from "@/components/tasks/type-icon";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import {
  getEffortFields,
  setTaskEstimate,
  setTaskParent,
  setTaskPoints,
  setTaskRemaining,
  setTaskType,
  type EffortData,
} from "@/app/actions/effort";
import type { TaskType } from "@/lib/db/schema";
import { CHILD_TYPES, POINT_SCALE, TASK_TYPES, TASK_TYPE_LABEL, formatMinutes, parseEstimate, percent, remainingOf, variance } from "@/lib/effort";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { announceTaskActivity, useActivitySignal } from "./activity";
import { TaskSection } from "../task-section";
import { QuickAdd } from "@/components/planning/plan-task-row";

const NONE = "__none";
const CUSTOM = "__custom";

export function EffortSection({ taskId, canEdit }: TaskSectionProps) {
  const [data, setData] = useState<EffortData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [pending, start] = useTransition();
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useActivitySignal(taskId, reload);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getEffortFields(taskId);
      if (cancelled) return;
      if (res.ok) {
        setData(res.data);
        setError(null);
      } else setError(res.error);
    })().catch(() => !cancelled && setError("Couldn't load effort."));
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);

  function run(patch: Partial<EffortData>, call: () => Promise<{ ok: boolean; error?: string }>) {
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
    <TaskSection title="Type and effort">
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!data && !error && <div className="h-24 w-full max-w-sm animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading effort" />}
      {data && (
        // Re-mount the inputs when the saved values change, so their text follows the server.
        <EffortFields key={`${data.points}|${data.estimateMinutes}|${data.remainingMinutes}`} data={data} taskId={taskId} disabled={disabled} run={run} />
      )}
      {data?.projectId && canEdit && CHILD_TYPES[data.type].length > 0 && (
        <div className="mt-3 rounded-lg border border-dashed" data-testid="add-child">
          <p className="px-3 pt-2 text-xs font-medium text-muted-foreground">Add under this {TASK_TYPE_LABEL[data.type].toLowerCase()}</p>
          <QuickAdd
            projectId={data.projectId}
            parentId={taskId}
            types={CHILD_TYPES[data.type]}
            label={`this ${TASK_TYPE_LABEL[data.type].toLowerCase()}`}
            onAdded={() => {
              announceTaskActivity(taskId);
              reload();
            }}
          />
        </div>
      )}
    </TaskSection>
  );
}

function EffortFields({
  data,
  taskId,
  disabled,
  run,
}: {
  data: EffortData;
  taskId: string;
  disabled: boolean;
  run: (patch: Partial<EffortData>, call: () => Promise<{ ok: boolean; error?: string }>) => void;
}) {
  const ids = { type: useId(), parent: useId(), points: useId(), estimate: useId(), remaining: useId() };
  const { open } = useOpenTask();
  const onScale = data.points === null || (POINT_SCALE as readonly number[]).includes(data.points);
  const [customPoints, setCustomPoints] = useState(!onScale);
  const [pointsText, setPointsText] = useState(data.points === null ? "" : String(data.points));
  const [estimateText, setEstimateText] = useState(data.estimateMinutes === null ? "" : formatMinutes(data.estimateMinutes));
  const [remainingText, setRemainingText] = useState(data.remainingMinutes === null ? "" : formatMinutes(data.remainingMinutes));

  const left = remainingOf(data, data.logged);
  const v = variance(data.estimateMinutes, data.logged);
  const est = data.estimateMinutes ?? 0;
  const usedPct = est ? Math.min(100, (data.logged / est) * 100) : 0;
  const over = est > 0 && data.logged > est;

  function commitPoints(text: string) {
    const t = text.trim();
    const n = t === "" ? null : Number(t);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 100)) return toast.error("Story points must be a whole number from 0 to 100.");
    if (n === data.points) return;
    run({ points: n }, () => setTaskPoints(taskId, n));
  }

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3 gap-y-2.5 text-sm">
        {data.projectId && (
          <>
        <dt className="text-xs font-medium text-muted-foreground" id={ids.type}>
          Type
        </dt>
        <dd>
          <Select
            value={data.type}
            disabled={disabled}
            onValueChange={(v) => run({ type: v as TaskType }, () => setTaskType(taskId, v as TaskType))}
          >
            <SelectTrigger size="sm" aria-labelledby={ids.type} className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TASK_TYPES.map((t) => (
                <SelectItem
                  key={t.value}
                  value={t.value}
                  disabled={t.value === "subtask" && !data.parent && data.type !== "subtask"}
                  textValue={t.label}
                >
                  <TaskTypeIcon type={t.value} showTask />
                  {t.label}
                  {t.value === "subtask" && !data.parent && data.type !== "subtask" && (
                    <span className="text-xs text-muted-foreground">· needs a parent</span>
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </dd>
          </>
        )}

        {data.projectId && data.type !== "epic" && (
          <>
            <dt className="text-xs font-medium text-muted-foreground" id={ids.parent}>
              Parent
            </dt>
            <dd className="min-w-0">
              {data.parentOptions.length === 0 && !data.parent ? (
                <p className="text-xs text-muted-foreground">
                  {data.type === "story"
                    ? "No open epics in this project."
                    : data.type === "subtask"
                      ? "No open stories, tasks or bugs to put this under."
                      : "No open epics or stories in this project."}
                </p>
              ) : (
                <Select
                  value={data.parent?.id ?? NONE}
                  disabled={disabled}
                  onValueChange={(v) => {
                    const parentId = v === NONE ? null : v;
                    const parent = parentId ? data.parentOptions.find((o) => o.id === parentId) ?? null : null;
                    run({ parent }, () => setTaskParent(taskId, parentId));
                  }}
                >
                  <SelectTrigger size="sm" aria-labelledby={ids.parent} className="w-64 max-w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE} disabled={data.type === "subtask"}>
                      {data.type === "subtask" ? "No parent (a sub-task needs one)" : "No parent"}
                    </SelectItem>
                    {data.parent && !data.parentOptions.some((o) => o.id === data.parent!.id) && (
                      <SelectItem value={data.parent.id}>
                        <TaskTypeIcon type={data.parent.type} showTask />
                        <span className="font-mono text-xs text-muted-foreground">{data.parent.key}</span>
                        <span className="truncate">{data.parent.title}</span>
                      </SelectItem>
                    )}
                    {data.parentOptions.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        <TaskTypeIcon type={o.type} showTask />
                        <span className="font-mono text-xs text-muted-foreground">{o.key}</span>
                        <span className="truncate">{o.title}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </dd>
          </>
        )}

        {/* Personal tasks have no story points. */}
        {data.projectId && (
          <>
        <dt className="text-xs font-medium text-muted-foreground" id={ids.points}>
          Story points
        </dt>
        <dd className="flex flex-wrap items-center gap-2">
          {customPoints ? (
            <Input
              inputMode="numeric"
              aria-labelledby={ids.points}
              className="h-8 w-20"
              value={pointsText}
              disabled={disabled}
              placeholder="0–100"
              onChange={(e) => setPointsText(e.target.value)}
              onBlur={(e) => commitPoints(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && commitPoints(e.currentTarget.value)}
            />
          ) : (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={data.points === null ? "" : String(data.points)}
              disabled={disabled}
              aria-labelledby={ids.points}
              onValueChange={(v) => {
                if (v === CUSTOM) return setCustomPoints(true);
                const n = v === "" ? null : Number(v);
                run({ points: n }, () => setTaskPoints(taskId, n));
              }}
              className="flex-wrap"
            >
              {POINT_SCALE.map((p) => (
                <ToggleGroupItem key={p} value={String(p)} aria-label={`${p} points`} className="w-8 text-xs tabular-nums">
                  {p}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          <button
            type="button"
            disabled={disabled}
            className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
            onClick={() => setCustomPoints((c) => !c)}
          >
            {customPoints ? "Use the scale" : "Other"}
          </button>
        </dd>
          </>
        )}

        <dt className="text-xs font-medium text-muted-foreground">
          <label htmlFor={ids.estimate}>Estimate</label>
        </dt>
        <dd>
          <Input
            id={ids.estimate}
            className="h-8 w-28"
            value={estimateText}
            disabled={disabled}
            placeholder="e.g. 6h"
            aria-describedby={`${ids.estimate}-hint`}
            onChange={(e) => setEstimateText(e.target.value)}
            onBlur={(e) => {
              const t = e.target.value.trim();
              const same = t ? parseEstimate(t) === data.estimateMinutes : data.estimateMinutes === null;
              if (same) setEstimateText(data.estimateMinutes === null ? "" : formatMinutes(data.estimateMinutes));
              else run({}, () => setTaskEstimate(taskId, t || null));
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
          <span id={`${ids.estimate}-hint`} className="sr-only">
            Hours, for example 6, 6h, 1h 30m or 2d. A day is 8 hours.
          </span>
        </dd>

        <dt className="text-xs font-medium text-muted-foreground">Time logged</dt>
        <dd className="text-sm tabular-nums">
          {formatMinutes(data.logged)}
          {v !== null && (
            <span className={cn("ml-2 text-xs", over ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
              {percent(v)} {over ? "over" : "of"} estimate
            </span>
          )}
        </dd>

        <dt className="text-xs font-medium text-muted-foreground">
          <label htmlFor={ids.remaining}>Remaining</label>
        </dt>
        <dd className="flex flex-wrap items-center gap-2">
          <Input
            id={ids.remaining}
            className="h-8 w-28"
            value={remainingText}
            disabled={disabled || data.status === "done"}
            placeholder={left === null ? "—" : formatMinutes(left)}
            onChange={(e) => setRemainingText(e.target.value)}
            onBlur={(e) => {
              const t = e.target.value.trim();
              const same = t ? parseEstimate(t) === data.remainingMinutes : data.remainingMinutes === null;
              if (same) setRemainingText(data.remainingMinutes === null ? "" : formatMinutes(data.remainingMinutes));
              else run({}, () => setTaskRemaining(taskId, t || null));
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
          <span className="text-xs text-muted-foreground">
            {data.status === "done" ? "Done: nothing left." : data.remainingMinutes === null ? "Estimate minus time logged." : "Set by hand. Clear it to calculate."}
          </span>
        </dd>
      </dl>

      {est > 0 && (
        <div className="max-w-sm space-y-1">
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="meter"
            aria-label="Time logged against the estimate"
            aria-valuemin={0}
            aria-valuemax={est}
            aria-valuenow={Math.min(data.logged, est)}
            aria-valuetext={`${formatMinutes(data.logged)} of ${formatMinutes(est)}`}
          >
            <div className={cn("h-full rounded-full", over ? "bg-amber-500" : "bg-primary")} style={{ width: `${usedPct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatMinutes(data.logged)} logged of {formatMinutes(est)} estimated
          </p>
        </div>
      )}

      {data.rollup && (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs font-medium">
            Including everything under this {TASK_TYPE_LABEL[data.type].toLowerCase()}
          </p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs tabular-nums sm:grid-cols-4">
            <Stat label="Done" value={`${data.rollup.done} of ${data.rollup.tasks}`} />
            <Stat label="Points" value={`${data.rollup.donePoints} of ${data.rollup.points}`} />
            <Stat label="Estimate" value={formatMinutes(data.rollup.estimate)} />
            <Stat label="Logged" value={formatMinutes(data.rollup.logged)} />
            <Stat label="Remaining" value={formatMinutes(data.rollup.remaining)} />
            {data.rollup.unestimated > 0 && <Stat label="No estimate" value={String(data.rollup.unestimated)} />}
          </dl>
          <ul className="divide-y text-sm">
            {data.children.map((c) => (
              <li key={c.id} className="flex min-w-0 items-center gap-2 py-1.5">
                <TaskTypeIcon type={c.type} showTask />
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left hover:underline"
                  onClick={() => open(c.key)}
                >
                  <span className="mr-1.5 font-mono text-xs text-muted-foreground">{c.key}</span>
                  <span className={cn(c.status === "done" && "text-muted-foreground line-through")}>{c.title}</span>
                </button>
                <PointsChip points={c.points} />
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {formatMinutes(c.logged)}
                  {c.estimateMinutes !== null && ` / ${formatMinutes(c.estimateMinutes)}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
