"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowUpIcon, ListPlusIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TaskTypeIcon } from "@/components/tasks/type-icon";
import { StatusBadge } from "@/components/tasks/badges";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { addRetroItem, deleteRetroItem, retroActionToTask, saveSprintReview, setSprintGoal, toggleRetroVote } from "@/app/actions/scrum";
import type { RetroCard, ReportItem, SprintReport } from "@/lib/scrum";
import { cn } from "@/lib/utils";
import { plural, pts } from "./shared";

/* ─── Goal ────────────────────────────────────────────────────────────────── */

export function SprintGoalEditor({ cycleId, goal, canEdit }: { cycleId: string; goal: string | null; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(goal ?? "");
  const [pending, start] = useTransition();
  if (!editing) {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span>
          <span className="font-medium">Sprint goal:</span>{" "}
          <span className={goal ? "" : "text-muted-foreground"}>{goal ?? "Not set"}</span>
        </span>
        {canEdit && (
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" onClick={() => setEditing(true)}>
            <PencilIcon /> {goal ? "Edit" : "Set goal"}
          </Button>
        )}
      </span>
    );
  }
  return (
    <form
      className="flex w-full max-w-2xl flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await setSprintGoal(cycleId, text);
          if (!res.ok) return void toast.error(res.error);
          toast.success("Sprint goal saved");
          setEditing(false);
        });
      }}
    >
      <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} aria-label="Sprint goal" autoFocus className="min-w-56 flex-1" />
      <Button type="submit" size="sm" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" />} Save
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </form>
  );
}

/* ─── Report ──────────────────────────────────────────────────────────────── */

export function SprintReportView({ report: r }: { report: SprintReport }) {
  const pct = r.committedPoints + r.addedPoints ? Math.round((r.completedPoints / (r.committedPoints + r.addedPoints)) * 100) : 0;
  const tiles = [
    { label: "Committed at start", value: pts(r.committedPoints), hint: plural(r.committed.length, "item") },
    { label: "Added after start", value: pts(r.addedPoints), hint: plural(r.added.length, "item"), warn: r.added.length > 0 },
    { label: "Completed", value: pts(r.completedPoints), hint: `${pct}% of all work in the sprint` },
    { label: "Not completed", value: String(r.notCompleted.length), hint: r.removed.length ? `${plural(r.removed.length, "item")} removed` : "items" },
  ];
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="flex flex-col bg-card px-4 py-3">
            <dt className="text-xs font-medium text-muted-foreground">{t.label}</dt>
            <dd className={cn("mt-0.5 text-xl font-semibold tracking-tight tabular-nums", t.warn && "text-amber-700 dark:text-warning")}>{t.value}</dd>
            <dd className="text-xs text-muted-foreground">{t.hint}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-3 lg:grid-cols-2">
        <ItemGroup title="Completed" items={r.completed} empty="Nothing completed." />
        <ItemGroup title="Not completed" items={r.notCompleted} empty="Everything was finished." />
        {r.added.length > 0 && <ItemGroup title="Added after the sprint started" items={r.added} empty="" />}
        {r.removed.length > 0 && <ItemGroup title="Removed during the sprint" items={r.removed} empty="" />}
      </div>
    </div>
  );
}

function ItemGroup({ title, items, empty }: { title: string; items: ReportItem[]; empty: string }) {
  const { open } = useOpenTask();
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <h3 className="border-b bg-muted/40 px-4 py-2 text-xs font-semibold">
        {title} <span className="font-normal text-muted-foreground tabular-nums">· {items.length}</span>
      </h3>
      {items.length ? (
        <ul className="max-h-72 divide-y overflow-y-auto">
          {items.map((t) => (
            <li key={t.id} className="flex min-h-9 items-center gap-2.5 px-4 py-1.5">
              <TaskTypeIcon type={t.type} showTask />
              <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{t.key}</span>
              <button
                type="button"
                onClick={() => open(t.key)}
                className="min-w-0 flex-1 truncate rounded-sm text-left text-sm hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                title={t.title}
              >
                {t.title}
              </button>
              <StatusBadge status={t.status} className="hidden sm:inline-flex" />
              <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{t.points ? pts(t.points) : ""}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-4 text-xs text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}

/* ─── Review ──────────────────────────────────────────────────────────────── */

export function SprintReviewForm({
  cycleId,
  goal,
  goalMet,
  notes,
  canEdit,
  demo,
}: {
  cycleId: string;
  goal: string | null;
  goalMet: boolean | null;
  notes: string | null;
  canEdit: boolean;
  demo: ReportItem[];
}) {
  const [met, setMet] = useState<boolean | null>(goalMet);
  const [text, setText] = useState(notes ?? "");
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <form
        className="space-y-4 rounded-lg border bg-card p-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const res = await saveSprintReview(cycleId, { goalMet: met, notes: text });
            if (!res.ok) return void toast.error(res.error);
            toast.success("Review saved");
          });
        }}
      >
        <fieldset className="space-y-2" disabled={!canEdit}>
          <legend className="text-sm font-medium">{goal ? "Did we meet the sprint goal?" : "Did the sprint deliver what was planned?"}</legend>
          <div role="radiogroup" className="flex flex-wrap gap-2">
            {(
              [
                [true, "Yes"],
                [false, "No"],
                [null, "Not decided"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={met === v}
                onClick={() => setMet(v)}
                className={cn(
                  "h-8 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
                  met === v ? "border-primary bg-primary/5 font-medium text-primary" : "hover:bg-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="space-y-2">
          <label htmlFor={`review-${cycleId}`} className="text-sm font-medium">
            Review notes
          </label>
          <Textarea
            id={`review-${cycleId}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            readOnly={!canEdit}
            rows={5}
            maxLength={10000}
            placeholder="What was shown, feedback from stakeholders, changes to the backlog…"
          />
        </div>
        {canEdit && (
          <Button type="submit" size="sm" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />} Save review
          </Button>
        )}
      </form>
      <div className="overflow-hidden rounded-lg border bg-card">
        <h3 className="border-b bg-muted/40 px-4 py-2 text-xs font-semibold">
          To demo <span className="font-normal text-muted-foreground">· finished in this sprint</span>
        </h3>
        {demo.length ? (
          <ul className="max-h-72 divide-y overflow-y-auto">
            {demo
              .filter((d) => d.type !== "subtask")
              .map((d) => (
                <li key={d.id} className="flex items-center gap-2 px-4 py-1.5 text-sm">
                  <TaskTypeIcon type={d.type} showTask />
                  <span className="min-w-0 flex-1 truncate">{d.title}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{d.key}</span>
                </li>
              ))}
          </ul>
        ) : (
          <p className="px-4 py-4 text-xs text-muted-foreground">Nothing finished yet.</p>
        )}
      </div>
    </div>
  );
}

/* ─── Retrospective ───────────────────────────────────────────────────────── */

const COLUMNS = [
  { kind: "went_well", title: "Went well", tone: "border-t-emerald-500", placeholder: "Something that helped" },
  { kind: "to_improve", title: "To improve", tone: "border-t-amber-500", placeholder: "Something that slowed us down" },
  { kind: "action", title: "Actions", tone: "border-t-primary", placeholder: "What we'll do differently" },
] as const;

export function RetroBoard({ cycleId, cards, userId, canModerate }: { cycleId: string; cards: RetroCard[]; userId: string; canModerate: boolean }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {COLUMNS.map((col) => (
        <RetroColumn
          key={col.kind}
          cycleId={cycleId}
          column={col}
          cards={cards.filter((c) => c.kind === col.kind)}
          userId={userId}
          canModerate={canModerate}
        />
      ))}
    </div>
  );
}

function RetroColumn({
  cycleId,
  column,
  cards,
  userId,
  canModerate,
}: {
  cycleId: string;
  column: (typeof COLUMNS)[number];
  cards: RetroCard[];
  userId: string;
  canModerate: boolean;
}) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok?: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else if (ok) toast.success(ok);
    });

  return (
    <section aria-label={column.title} className={cn("flex flex-col rounded-lg border border-t-4 bg-card", column.tone)}>
      <h3 className="px-3 pt-2.5 pb-1 text-sm font-semibold">
        {column.title} <span className="font-normal text-muted-foreground tabular-nums">· {cards.length}</span>
      </h3>
      <ul className="flex-1 space-y-2 px-3 py-2">
        {cards.map((c) => (
          <li key={c.id} className="rounded-md border bg-background p-2.5 text-sm shadow-xs">
            <p className="break-words whitespace-pre-wrap">{c.text}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="truncate">{c.authorName ?? "Someone"}</span>
              <Button
                variant={c.mine ? "secondary" : "ghost"}
                size="sm"
                className="ml-auto h-6 gap-1 px-1.5 text-[11px]"
                aria-pressed={c.mine}
                aria-label={`${c.mine ? "Remove your vote" : "Vote"} (${c.votes})`}
                onClick={() => run(() => toggleRetroVote(c.id))}
                disabled={pending}
              >
                <ArrowUpIcon className="size-3" /> {c.votes}
              </Button>
              {c.kind === "action" &&
                (c.taskKey ? (
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono">{c.taskKey}</span>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1.5 text-[11px]"
                    onClick={() => run(() => retroActionToTask(c.id, c.text), "Task created for the next sprint")}
                    disabled={pending}
                  >
                    <ListPlusIcon className="size-3" /> Make task
                  </Button>
                ))}
              {(c.authorId === userId || canModerate) && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-6 hover:text-destructive"
                  aria-label="Remove card"
                  onClick={() => run(() => deleteRetroItem(c.id))}
                  disabled={pending}
                >
                  <Trash2Icon className="size-3" />
                </Button>
              )}
            </div>
          </li>
        ))}
        {!cards.length && <li className="py-2 text-xs text-muted-foreground">No cards yet.</li>}
      </ul>
      <form
        className="flex gap-1.5 border-t p-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          start(async () => {
            const res = await addRetroItem(cycleId, column.kind, text);
            if (!res.ok) return void toast.error(res.error);
            setText("");
          });
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={column.placeholder} maxLength={500} aria-label={`Add to ${column.title}`} className="h-8 text-sm" />
        <Button type="submit" size="icon-sm" className="size-8 shrink-0" disabled={pending || !text.trim()} aria-label={`Add to ${column.title}`}>
          {pending ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
        </Button>
      </form>
    </section>
  );
}
