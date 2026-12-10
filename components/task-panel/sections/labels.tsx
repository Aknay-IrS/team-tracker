"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LabelChip } from "@/components/labels/label-chip";
import { LabelPicker, type PickerLabel } from "@/components/labels/label-picker";
import {
  addLabelToTask,
  createLabel,
  getTaskLabels,
  removeLabelFromTask,
  type LabelView,
} from "@/app/actions/labels";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { announceTaskActivity } from "./activity";
import { TaskSection } from "../task-section";

export function LabelsSection({ taskId, canEdit }: TaskSectionProps) {
  const [labels, setLabels] = useState<LabelView[] | null>(null);
  const [assigned, setAssigned] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [pending, start] = useTransition();
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getTaskLabels(taskId);
      if (cancelled) return;
      if (res.ok) {
        setLabels(res.labels);
        setAssigned(res.assignedIds);
        setError(null);
      } else setError(res.error);
    })().catch(() => !cancelled && setError("Couldn't load labels."));
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);

  function run(call: () => Promise<{ ok: boolean; error?: string }>) {
    start(async () => {
      const res = await call();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else announceTaskActivity(taskId);
      reload();
    });
  }

  function toggle(label: PickerLabel, selected: boolean) {
    setAssigned((a) => (selected ? [...a, label.id] : a.filter((id) => id !== label.id)));
    run(() => (selected ? addLabelToTask(taskId, label.id) : removeLabelFromTask(taskId, label.id)));
  }

  const byId = new Map((labels ?? []).map((l) => [l.id, l]));
  const shown = assigned.map((id) => byId.get(id)).filter((l): l is LabelView => Boolean(l));

  return (
    <TaskSection title="Labels">
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!labels && !error && <div className="h-6 w-40 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading labels" />}
      {labels && (
        <div className={cn("flex flex-wrap items-center gap-1.5", pending && "cursor-progress")}>
          {shown.map((l) => (
            <LabelChip
              key={l.id}
              name={l.name}
              color={l.color}
              disabled={pending}
              onRemove={canEdit ? () => toggle(l, false) : undefined}
            />
          ))}
          {canEdit ? (
            <LabelPicker
              labels={labels}
              selectedIds={assigned}
              onToggle={toggle}
              onCreate={(name, color) => run(() => createLabel({ name, color, taskId }))}
            >
              <Button variant="ghost" size="xs" className={cn("text-muted-foreground", !shown.length && "-ml-2")} aria-label="Add label">
                <PlusIcon /> {shown.length ? "Add" : "Add label"}
              </Button>
            </LabelPicker>
          ) : (
            !shown.length && <p className="text-xs text-muted-foreground">No labels.</p>
          )}
        </div>
      )}
    </TaskSection>
  );
}
