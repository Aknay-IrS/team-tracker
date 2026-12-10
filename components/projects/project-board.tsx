"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { CalendarIcon, MoreHorizontalIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TaskDialog } from "@/components/tasks/task-dialog";
import { PriorityBadge } from "@/components/tasks/badges";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { setTaskStatus } from "@/app/actions/work";
import { STATUSES, STATUS_LABEL } from "@/lib/constants";
import type { Member, TaskView } from "@/lib/data";
import type { TaskStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "./project-bits";
import { shortDay } from "./dates";

type ProjectChoice = { id: string; name: string; color: string; memberIds: string[] };

const COLUMN_ACCENT: Record<TaskStatus, string> = {
  todo: "bg-muted-foreground/40",
  in_progress: "bg-primary",
  blocked: "bg-destructive",
  done: "bg-success",
};

export function ProjectBoard({
  tasks,
  projects,
  members,
  projectId,
  today,
}: {
  tasks: TaskView[];
  projects: ProjectChoice[];
  members: Member[];
  projectId: string;
  today: string;
}) {
  const oneOff = tasks.filter((t) => t.cadence === "once");
  return (
    <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 lg:grid lg:snap-none lg:grid-cols-4 lg:overflow-visible">
      {STATUSES.map((status) => {
        const column = oneOff.filter((t) => t.status === status);
        return (
          <section
            key={status}
            aria-labelledby={`col-${status}`}
            className="flex w-[17.5rem] shrink-0 snap-start flex-col rounded-lg bg-muted/70 lg:w-auto lg:min-w-0"
          >
            <header className="flex h-10 items-center justify-between gap-2 pr-1.5 pl-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className={cn("size-2 shrink-0 rounded-full", COLUMN_ACCENT[status])} aria-hidden />
                <h3 id={`col-${status}`} className="truncate text-[13px] font-semibold">
                  {STATUS_LABEL[status]}
                </h3>
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  <span className="sr-only">(</span>
                  {column.length}
                  <span className="sr-only"> task{column.length === 1 ? "" : "s"})</span>
                </span>
              </div>
              {status !== "done" && (
                <TaskDialog projects={projects} members={members} defaultProjectId={projectId} defaultCadence="once">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:bg-background hover:text-foreground"
                    aria-label={`Add task to ${STATUS_LABEL[status]}`}
                  >
                    <PlusIcon className="size-4" />
                  </Button>
                </TaskDialog>
              )}
            </header>
            <ul className="flex min-h-28 flex-1 flex-col gap-2 px-2 pb-2">
              {column.length === 0 && (
                <li className="grid flex-1 place-items-center rounded-md border border-dashed border-foreground/10 px-3 py-6 text-center text-xs text-muted-foreground">
                  No tasks
                </li>
              )}
              {column.map((t) => (
                <li key={t.id}>
                  <BoardCard task={t} today={today} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function BoardCard({ task, today }: { task: TaskView; today: string }) {
  const [pending, start] = useTransition();
  const { open: openTask } = useOpenTask();
  const overdue = task.dueDate && task.status !== "done" && task.dueDate < today;

  function move(status: TaskStatus) {
    start(async () => {
      const res = await setTaskStatus(task.id, status);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Moved to ${STATUS_LABEL[status]}`);
    });
  }

  return (
    <article
      className={cn(
        "group rounded-md border bg-card p-3 shadow-xs transition-[border-color,box-shadow] hover:border-foreground/15 hover:shadow-sm",
        pending && "opacity-60",
      )}
    >
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          onClick={() => openTask(task.key)}
          className={cn(
            "min-w-0 flex-1 rounded-sm text-left text-sm leading-snug font-medium break-words",
            "hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card focus-visible:outline-none",
            task.status === "done" && "text-muted-foreground line-through decoration-muted-foreground/50",
          )}
        >
          <span className="mr-1.5 font-mono text-[11px] font-normal text-muted-foreground no-underline">{task.key}</span>
          {task.title}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="-mt-1 -mr-1.5 size-6 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
              aria-label={`Move “${task.title}”`}
              disabled={pending}
            >
              <MoreHorizontalIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Move to</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {STATUSES.filter((s) => s !== task.status).map((s) => (
              <DropdownMenuItem key={s} onSelect={() => move(s)}>
                <span className={cn("size-2 rounded-full", COLUMN_ACCENT[s])} />
                {STATUS_LABEL[s]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {task.notes && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{task.notes}</p>}
      <div className="mt-3 flex items-center gap-2 text-xs">
        <PriorityBadge priority={task.priority} />
        {task.dueDate && (
          <span
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap tabular-nums",
              overdue ? "font-medium text-destructive" : "text-muted-foreground",
            )}
          >
            <CalendarIcon className="size-3" aria-hidden />
            <span className="sr-only">{overdue ? "Overdue, due" : "Due"}</span>
            {shortDay(task.dueDate, today)}
          </span>
        )}
        <PersonAvatar name={task.assigneeName} className="ml-auto" />
      </div>
    </article>
  );
}
