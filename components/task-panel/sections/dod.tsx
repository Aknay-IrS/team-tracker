"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangleIcon } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { getDodState, setDodCheck } from "@/app/actions/scrum";
import type { TaskSectionProps } from "../types";
import { TaskSection } from "../task-section";
import { useActivitySignal } from "./activity";

type State = { items: { key: string; text: string; checked: boolean }[]; status: string; applies: boolean };

/** The project's Definition of Done as a checklist on stories, tasks and bugs. */
export function DodSection({ taskId, canEdit }: TaskSectionProps) {
  const [data, setData] = useState<State | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useActivitySignal(taskId, reload);

  useEffect(() => {
    let cancelled = false;
    getDodState(taskId)
      .then((res) => {
        if (!cancelled && res.ok) setData(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);

  if (!data?.applies) return null;
  const open = data.items.filter((i) => !i.checked).length;

  function toggle(key: string, checked: boolean) {
    setData((d) => (d ? { ...d, items: d.items.map((i) => (i.key === key ? { ...i, checked } : i)) } : d));
    setDodCheck(taskId, key, checked).then((res) => {
      if (!res.ok) {
        toast.error(res.error);
        reload();
      }
    });
  }

  return (
    <TaskSection
      title="Definition of Done"
      actions={
        <span className="text-xs text-muted-foreground tabular-nums">
          {data.items.length - open}/{data.items.length}
        </span>
      }
    >
      {data.status === "done" && open > 0 && (
        <p className="flex items-start gap-1.5 rounded-md bg-warning/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-warning">
          <AlertTriangleIcon className="mt-px size-3.5 shrink-0" aria-hidden />
          Marked done, but {open} item{open === 1 ? " isn't" : "s aren't"} ticked yet.
        </p>
      )}
      <ul className="space-y-1.5">
        {data.items.map((i) => (
          <li key={i.key}>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <Checkbox checked={i.checked} disabled={!canEdit} onCheckedChange={(v) => toggle(i.key, v === true)} className="mt-0.5" />
              <span className={i.checked ? "text-muted-foreground line-through decoration-muted-foreground/50" : ""}>{i.text}</span>
            </label>
          </li>
        ))}
      </ul>
    </TaskSection>
  );
}
