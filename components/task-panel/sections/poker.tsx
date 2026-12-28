"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { CoffeeIcon, EyeIcon, Loader2Icon, RotateCcwIcon, SpadeIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { acceptPoker, castVote, closePoker, getPoker, revealPoker, startPoker } from "@/app/actions/poker";
import { POKER_DECK, type PokerState } from "@/lib/poker";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { TaskSection } from "../task-section";
import { announceTaskActivity } from "./activity";

/**
 * Planning poker on a task: everyone picks a card in secret, then the votes are
 * shown together and the team agrees on the points. Refreshes every few seconds
 * while a round is open, so votes from others appear.
 */
export function PokerSection({ taskId, canEdit }: TaskSectionProps) {
  const [state, setState] = useState<PokerState | null>(null);
  const [hidden, setHidden] = useState(false);
  const [pending, start] = useTransition();

  const load = useCallback(() => {
    getPoker(taskId)
      .then((res) => {
        if (!res.ok) return setHidden(true);
        setState(res.data);
      })
      .catch(() => {});
  }, [taskId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!state?.open) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 4000);
    return () => window.clearInterval(t);
  }, [state?.open, load]);

  if (hidden || !state) return null;

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok?: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else {
        if (ok) toast.success(ok);
        announceTaskActivity(taskId);
      }
      load();
    });

  if (!state.open) {
    return (
      <TaskSection title="Estimate together">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-muted-foreground">Planning poker: everyone votes in secret, then compare.</p>
          {canEdit && (
            <Button variant="outline" size="sm" className="h-7 text-xs" disabled={pending} onClick={() => run(() => startPoker(taskId))}>
              <SpadeIcon /> Start a round
            </Button>
          )}
        </div>
      </TaskSection>
    );
  }

  const s = state.summary;
  return (
    <TaskSection
      title={`Estimate together · round ${state.round}`}
      actions={
        <Button variant="ghost" size="icon-sm" className="size-6 text-muted-foreground" aria-label="Close the round" disabled={pending} onClick={() => run(() => closePoker(taskId))}>
          <XIcon className="size-3.5" />
        </Button>
      }
    >
      {!state.revealed && (
        <div role="radiogroup" aria-label="Your estimate" className="flex flex-wrap gap-1.5">
          {POKER_DECK.map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={state.myVote === v}
              aria-label={v === "coffee" ? "Need a break" : v === "?" ? "Not sure" : `${v} points`}
              disabled={pending || !canEdit}
              onClick={() => {
                setState((st) => (st ? { ...st, myVote: v } : st));
                run(() => castVote(taskId, v));
              }}
              className={cn(
                "grid h-10 w-8 place-items-center rounded-md border text-sm font-semibold tabular-nums shadow-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
                state.myVote === v ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
              )}
            >
              {v === "coffee" ? <CoffeeIcon className="size-3.5" aria-hidden /> : v}
            </button>
          ))}
        </div>
      )}
      <ul className="flex flex-wrap gap-1.5" aria-label="Votes">
        {state.votes.map((v) => (
          <li key={v.userId} className="flex items-center gap-1.5 rounded-full border bg-muted/40 py-0.5 pr-2 pl-0.5 text-xs">
            <span
              className={cn(
                "grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-semibold tabular-nums",
                state.revealed ? "bg-primary text-primary-foreground" : "bg-success/20 text-success",
              )}
            >
              {state.revealed ? (v.value === "coffee" ? "☕" : v.value) : "✓"}
            </span>
            {v.name}
          </li>
        ))}
        {!state.votes.length && <li className="text-xs text-muted-foreground">No votes yet.</li>}
      </ul>
      {state.revealed && s && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {s.average === null
            ? "No number cards were played."
            : s.agreed
              ? `Everyone agreed on ${s.suggested}.`
              : `From ${s.min} to ${s.max}, average ${s.average}. Talk about the highest and lowest, then vote again or accept.`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!state.revealed ? (
          <Button size="sm" className="h-7 text-xs" disabled={pending || !state.votes.length} onClick={() => run(() => revealPoker(taskId))}>
            {pending ? <Loader2Icon className="animate-spin" /> : <EyeIcon />} Show votes
          </Button>
        ) : (
          <>
            {s?.suggested != null && canEdit && (
              <Button size="sm" className="h-7 text-xs" disabled={pending} onClick={() => run(() => acceptPoker(taskId, s.suggested!), `Story points set to ${s.suggested}`)}>
                Accept {s.suggested} point{s.suggested === 1 ? "" : "s"}
              </Button>
            )}
            <Button variant="outline" size="sm" className="h-7 text-xs" disabled={pending} onClick={() => run(() => startPoker(taskId))}>
              <RotateCcwIcon /> Vote again
            </Button>
          </>
        )}
      </div>
    </TaskSection>
  );
}
