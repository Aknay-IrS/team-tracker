"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { HourglassIcon, PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { LOZENGE, StatusBadge } from "@/components/tasks/badges";
import {
  addDependency,
  getDependencies,
  removeDependency,
  searchDependencyCandidates,
  type DependenciesData,
  type DependencyTask,
} from "@/app/actions/dependencies";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { announceTaskActivity } from "./activity";
import { TaskSection } from "../task-section";
import { useOpenTask } from "../use-open-task";

export function DependenciesSection({ taskId, canEdit }: TaskSectionProps) {
  const { open } = useOpenTask();
  const [data, setData] = useState<DependenciesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [pending, start] = useTransition();
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getDependencies(taskId);
      if (cancelled) return;
      if (res.ok) {
        setData(res.data);
        setError(null);
      } else setError(res.error);
    })().catch(() => !cancelled && setError("Couldn't load dependencies."));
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

  const openCount = data ? data.waitingOn.filter((t) => t.status !== "done").length : 0;

  return (
    <TaskSection
      title="Dependencies"
      actions={
        openCount > 0 ? (
          <span className={cn(LOZENGE, "bg-amber-500/10 text-amber-700 dark:text-amber-300")}>
            <HourglassIcon className="size-3" aria-hidden />
            Waiting on {openCount}
          </span>
        ) : undefined
      }
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!data && !error && <div className="h-8 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading dependencies" />}
      {data && (
        <div className={cn("space-y-3", pending && "cursor-progress")}>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <h4 className="text-xs font-medium text-muted-foreground">Waiting on</h4>
              {canEdit && <AddDependency taskId={taskId} disabled={pending} onPick={(t) => run(() => addDependency(taskId, t.id))} />}
            </div>
            {data.waitingOn.length === 0 && data.hiddenWaitingOn === 0 ? (
              <p className="text-xs text-muted-foreground">Not waiting on anything.</p>
            ) : (
              <TaskList
                tasks={data.waitingOn}
                hidden={data.hiddenWaitingOn}
                onOpen={open}
                onRemove={canEdit ? (t) => run(() => removeDependency(taskId, t.id)) : undefined}
                disabled={pending}
              />
            )}
          </div>
          {(data.blocking.length > 0 || data.hiddenBlocking > 0) && (
            <div>
              <h4 className="mb-1 text-xs font-medium text-muted-foreground">Blocking</h4>
              <TaskList tasks={data.blocking} hidden={data.hiddenBlocking} onOpen={open} disabled={pending} />
            </div>
          )}
        </div>
      )}
    </TaskSection>
  );
}

function TaskList({
  tasks,
  hidden,
  onOpen,
  onRemove,
  disabled,
}: {
  tasks: DependencyTask[];
  hidden: number;
  onOpen: (key: string) => void;
  onRemove?: (t: DependencyTask) => void;
  disabled: boolean;
}) {
  return (
    <ul className="-mx-1.5">
      {tasks.map((t) => (
        <li key={t.id} className="group/dep flex items-center gap-1 rounded-md pr-1 hover:bg-muted/60">
          <button
            type="button"
            onClick={() => onOpen(t.key)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <span className="shrink-0 font-mono text-xs text-muted-foreground">{t.key}</span>
            <span className={cn("min-w-0 flex-1 truncate", t.status === "done" && "text-muted-foreground line-through")}>
              {t.title}
            </span>
            <StatusBadge status={t.status} />
          </button>
          {onRemove && (
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={disabled}
              onClick={() => onRemove(t)}
              aria-label={`Stop waiting on ${t.key}`}
              className="text-muted-foreground opacity-0 group-hover/dep:opacity-100 focus-visible:opacity-100"
            >
              <XIcon />
            </Button>
          )}
        </li>
      ))}
      {hidden > 0 && (
        <li className="px-1.5 py-1 text-xs text-muted-foreground">
          {hidden === 1 ? "1 task you can't see" : `${hidden} tasks you can't see`}
        </li>
      )}
    </ul>
  );
}

function AddDependency({
  taskId,
  disabled,
  onPick,
}: {
  taskId: string;
  disabled: boolean;
  onPick: (t: DependencyTask) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ query: string; tasks: DependencyTask[] } | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await searchDependencyCandidates(taskId, query).catch(() => null);
      if (!cancelled) setResults({ query, tasks: res?.ok ? res.tasks : [] });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, query, taskId]);

  const loading = !results || results.query !== query;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setQuery("");
          setResults(null);
        }
      }}
    >
      <PopoverTrigger asChild disabled={disabled}>
        <Button variant="ghost" size="xs" className="text-muted-foreground" aria-label="Add a task this one waits on">
          <PlusIcon /> Add
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <Command shouldFilter={false} label="Find a task to wait on">
          <CommandInput placeholder="Search by key or title…" value={query} onValueChange={setQuery} />
          <CommandList aria-busy={loading}>
            {!loading && <CommandEmpty className="py-3 text-xs text-muted-foreground">No matching tasks.</CommandEmpty>}
            {loading && !results && <p className="py-3 text-center text-xs text-muted-foreground">Searching…</p>}
            {results && results.tasks.length > 0 && (
              <CommandGroup heading="Waits on…">
                {results.tasks.map((t) => (
                  <CommandItem
                    key={t.id}
                    value={t.id}
                    onSelect={() => {
                      setOpen(false);
                      setQuery("");
                      setResults(null);
                      onPick(t);
                    }}
                  >
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{t.key}</span>
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    <StatusBadge status={t.status} />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
