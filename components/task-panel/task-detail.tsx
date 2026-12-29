"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { LinkIcon, PencilIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DatePicker } from "@/components/projects/date-picker";
import { CadenceBadge, PriorityIcon, ProjectPill, STATUS_STYLE } from "@/components/tasks/badges";
import { TaskDialog } from "@/components/tasks/task-dialog";
import { saveTask, setTaskStatus, type TaskInput } from "@/app/actions/work";
import { getTaskStatuses, moveTask, type BoardStatus } from "@/app/actions/board";
import type { TaskDetailData } from "@/app/actions/task-detail";
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL } from "@/lib/constants";
import type { TaskStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import { WatchButton } from "./watch-button";
import { PlanningSection } from "./sections/planning";
import { DodSection } from "./sections/dod";
import { FieldsSection } from "./sections/fields";
import { PokerSection } from "./sections/poker";
import { EffortSection } from "./sections/effort";
import { ChecklistSection } from "./sections/checklist";
import { LabelsSection } from "./sections/labels";
import { DependenciesSection } from "./sections/dependencies";
import { AttachmentsSection } from "./sections/attachments";
import { TimeSection } from "./sections/time";
import { CommentsSection } from "./sections/comments";
import { ActivitySection } from "./sections/activity";

const UNASSIGNED = "__none";

/**
 * Full task view: header (key, title, fields) + section slots. Used by the side
 * panel and the `/t/<KEY>` page. Remount with `key={task.id + updatedAt}` to
 * pick up fresh data.
 */
export function TaskDetail({
  detail,
  onChanged,
  onDeleted,
  className,
}: {
  detail: TaskDetailData;
  /** Called after a successful edit (the panel re-fetches; the page relies on revalidation). */
  onChanged?: () => void;
  /** Called after the task was deleted from the edit dialog. */
  onDeleted?: () => void;
  className?: string;
}) {
  const { task, project, assignees, canEdit } = detail;
  const [pending, start] = useTransition();
  // The project's own statuses (QA, Won't fix…), when it has them.
  const [own, setOwn] = useState<{ statuses: BoardStatus[]; current: string | null } | null>(null);
  useEffect(() => {
    if (!task.projectId || task.cadence !== "once") return;
    let live = true;
    getTaskStatuses(task.id)
      .then((r) => live && r.ok && setOwn({ statuses: r.statuses, current: r.current }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [task.id, task.projectId, task.cadence, task.status]);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? "");
  const section = { taskId: task.id, taskKey: task.key, canEdit };

  const base = (): TaskInput => ({
    id: task.id,
    title: task.title,
    notes: task.notes ?? "",
    projectId: task.projectId ?? "",
    cadence: task.cadence,
    status: task.status,
    priority: task.priority,
    assigneeId: task.assigneeId ?? "",
    dueDate: task.dueDate ?? "",
  });

  function run(call: () => Promise<{ ok: boolean; error?: string }>, onError?: () => void) {
    start(async () => {
      const res = await call();
      if (!res.ok) {
        toast.error(res.error ?? "Something went wrong.");
        onError?.();
      } else onChanged?.();
    });
  }
  const save = (patch: Partial<TaskInput>, onError?: () => void) => run(() => saveTask({ ...base(), ...patch }), onError);

  function commitTitle() {
    const next = title.trim();
    if (!next) return setTitle(task.title);
    if (next !== task.title) save({ title: next }, () => setTitle(task.title));
  }
  function commitNotes() {
    if (notes !== (task.notes ?? "")) save({ notes }, () => setNotes(task.notes ?? ""));
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/t/${task.key}`);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  }

  return (
    <div className={cn("flex flex-col gap-6", pending && "cursor-progress", className)}>
      <header className="space-y-4">
        <div className="flex items-center gap-1.5 pr-8">
          <span className="font-mono text-xs font-medium text-muted-foreground">{task.key}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="size-6 text-muted-foreground" onClick={copyLink} aria-label="Copy link to task">
                <LinkIcon className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Copy link</TooltipContent>
          </Tooltip>
          <WatchButton taskId={task.id} />
          {canEdit && (
            <TaskDialog
              task={task}
              projects={detail.projects}
              members={detail.members}
              onDone={(r) => (r === "deleted" ? onDeleted?.() : onChanged?.())}
            >
              <Button variant="ghost" size="sm" className="ml-auto h-7 px-2 text-xs text-muted-foreground">
                <PencilIcon className="size-3.5" /> Edit
              </Button>
            </TaskDialog>
          )}
        </div>

        <label className="sr-only" htmlFor={`title-${task.id}`}>
          Title
        </label>
        <Input
          id={`title-${task.id}`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setTitle(task.title);
          }}
          readOnly={!canEdit}
          maxLength={300}
          className="h-auto border-transparent px-2 py-1 -mx-2 text-lg font-semibold tracking-tight shadow-none hover:border-input focus-visible:border-ring md:text-lg"
        />

        <dl className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3 gap-y-2.5 text-sm">
          <Field label="Status">
            {task.cadence === "once" && own && own.statuses.length > 0 ? (
              <Select
                value={own.current ?? undefined}
                disabled={!canEdit || pending}
                onValueChange={(v) => {
                  const s = own.statuses.find((x) => x.id === v);
                  if (!s) return;
                  const before = own;
                  setOwn({ ...own, current: s.id });
                  run(() => moveTask(task.id, { status: s.category, customStatusId: s.id }), () => setOwn(before));
                }}
              >
                <SelectTrigger size="sm" aria-label="Status" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {own.statuses.map((s) => (
                    <SelectItem key={s.id} value={s.id} textValue={s.name}>
                      <span className={cn("size-2 rounded-[3px]", STATUS_STYLE[s.category].dot)} aria-hidden />
                      {s.name}
                      {s.name !== STATUS_LABEL[s.category] && <span className="text-xs text-muted-foreground">· {STATUS_LABEL[s.category]}</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : task.cadence === "once" ? (
              <Select
                value={task.status}
                disabled={!canEdit || pending}
                onValueChange={(v) => run(() => setTaskStatus(task.id, v as TaskStatus))}
              >
                <SelectTrigger size="sm" aria-label="Status" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      <span className={cn("size-2 rounded-[3px]", STATUS_STYLE[s].dot)} aria-hidden />
                      {STATUS_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <CadenceBadge cadence={task.cadence} />
            )}
          </Field>
          <Field label="Assignee">
            <Select
              value={task.assigneeId ?? UNASSIGNED}
              disabled={!canEdit || pending}
              onValueChange={(v) => save({ assigneeId: v === UNASSIGNED ? "" : v })}
            >
              <SelectTrigger size="sm" aria-label="Assignee" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                {task.assigneeId && !assignees.some((m) => m.id === task.assigneeId) && (
                  <SelectItem value={task.assigneeId}>{task.assigneeName ?? "Former member"}</SelectItem>
                )}
                {assignees.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Priority">
            <Select
              value={task.priority}
              disabled={!canEdit || pending}
              onValueChange={(v) => save({ priority: v as TaskInput["priority"] })}
            >
              <SelectTrigger size="sm" aria-label="Priority" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITIES.map((p) => (
                  <SelectItem key={p} value={p}>
                    <PriorityIcon priority={p} />
                    {PRIORITY_LABEL[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {task.cadence === "once" && (
            <Field label="Due">
              {canEdit ? (
                <DatePicker
                  value={task.dueDate ?? ""}
                  onChange={(v) => save({ dueDate: v })}
                  placeholder="No due date"
                  className="w-44 [&_button]:h-8"
                />
              ) : (
                <span>{task.dueDate ?? "No due date"}</span>
              )}
            </Field>
          )}
          <Field label="Project">
            <ProjectPill name={project?.name ?? null} color={project?.color ?? null} />
          </Field>
        </dl>

        <div className="space-y-1.5">
          <label htmlFor={`notes-${task.id}`} className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Notes
          </label>
          <Textarea
            id={`notes-${task.id}`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={commitNotes}
            readOnly={!canEdit}
            placeholder={canEdit ? "Add details…" : "No notes"}
            maxLength={10_000}
            rows={3}
            className="min-h-20 resize-y text-sm"
          />
        </div>
      </header>

      <EffortSection {...section} />
      <PokerSection {...section} />
      <FieldsSection {...section} />
      <PlanningSection {...section} />
      <DodSection {...section} />
      <ChecklistSection {...section} />
      <LabelsSection {...section} />
      <DependenciesSection {...section} />
      <AttachmentsSection {...section} />
      <TimeSection {...section} />
      <CommentsSection {...section} />
      <ActivitySection {...section} />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}
