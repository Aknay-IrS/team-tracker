"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getWatchState, setWatch } from "@/app/actions/notifications";
import { cn } from "@/lib/utils";

/** Watch / Watching toggle for the task panel header; the watcher count is in the tooltip. */
export function WatchButton({ taskId }: { taskId: string }) {
  const [state, setState] = useState<{ watching: boolean; count: number } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    getWatchState(taskId)
      .then((res) => alive && res.ok && setState({ watching: res.watching, count: res.count }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [taskId]);

  if (!state) return <span className="h-7 w-[5.5rem]" aria-hidden />;

  function toggle() {
    if (!state) return;
    const prev = state;
    const next = { watching: !prev.watching, count: Math.max(0, prev.count + (prev.watching ? -1 : 1)) };
    setState(next);
    start(async () => {
      const res = await setWatch(taskId, next.watching);
      if (!res.ok) {
        setState(prev);
        toast.error(res.error);
      }
    });
  }

  const others = state.count - (state.watching ? 1 : 0);
  const hint =
    state.count === 0
      ? "Nobody is watching this task"
      : state.watching
        ? others
          ? `You and ${others} other${others === 1 ? "" : "s"} are watching`
          : "You're watching this task"
        : `${state.count} ${state.count === 1 ? "person is" : "people are"} watching`;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          onClick={toggle}
          disabled={pending}
          aria-pressed={state.watching}
          className={cn("h-7 gap-1.5 px-2 text-xs", state.watching ? "text-primary" : "text-muted-foreground")}
        >
          {state.watching ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
          {state.watching ? "Watching" : "Watch"}
          {state.count > 0 && <span className="tabular-nums text-muted-foreground">{state.count}</span>}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
