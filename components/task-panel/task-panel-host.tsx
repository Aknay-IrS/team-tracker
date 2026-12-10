"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { getTaskDetail, type TaskDetailResult } from "@/app/actions/task-detail";
import { TaskDetail } from "./task-detail";
import { TASK_PARAM, useOpenTask } from "./use-open-task";

/** Mounted once in the app layout: shows the task side panel while the URL has `?task=<KEY>`. */
export function TaskPanelHost() {
  return (
    <Suspense fallback={null}>
      <TaskPanel />
    </Suspense>
  );
}

function TaskPanel() {
  const taskKey = useSearchParams().get(TASK_PARAM);
  const { close } = useOpenTask();
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; version: number; result: TaskDetailResult } | null>(null);

  // Last task shown per key: lets the panel follow a task whose key changed (moved to another project).
  const lastShown = useRef<{ key: string; id: string } | null>(null);

  useEffect(() => {
    if (!taskKey) return;
    let cancelled = false;
    (async () => {
      let result: TaskDetailResult = await getTaskDetail(taskKey);
      const prev = lastShown.current;
      if (!result.ok && prev?.key === taskKey) {
        const byId = await getTaskDetail(prev.id);
        if (byId.ok) result = byId;
      }
      if (cancelled) return;
      const key = result.ok ? result.detail.task.key : taskKey;
      if (result.ok) lastShown.current = { key, id: result.detail.task.id };
      if (key !== taskKey) {
        const url = new URL(window.location.href);
        url.searchParams.set(TASK_PARAM, key);
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
      setLoaded({ key, version, result });
    })().catch(() => {
      if (!cancelled) setLoaded({ key: taskKey, version, result: { ok: false, error: "Couldn't load the task." } });
    });
    return () => {
      cancelled = true;
    };
  }, [taskKey, version]);

  // Keep showing the previous data while re-fetching the same task.
  const current = loaded && loaded.key === taskKey ? loaded.result : null;

  return (
    <Sheet open={Boolean(taskKey)} onOpenChange={(o) => !o && close()}>
      <SheetContent
        side="right"
        className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        aria-describedby={undefined}
      >
        <SheetTitle className="sr-only">{current?.ok ? `${current.detail.task.key}: ${current.detail.task.title}` : "Task"}</SheetTitle>
        <div className="px-5 pt-4 pb-10 sm:px-6">
          {!current ? (
            <PanelSkeleton />
          ) : current.ok ? (
            <TaskDetail
              key={`${current.detail.task.id}:${String(current.detail.task.updatedAt)}`}
              detail={current.detail}
              onChanged={() => setVersion((v) => v + 1)}
              onDeleted={close}
            />
          ) : (
            <SheetDescription className="py-10 text-center">{current.error}</SheetDescription>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading task">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-7 w-3/4" />
      <div className="space-y-2.5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-64" />
        ))}
      </div>
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
