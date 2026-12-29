"use client";

import { useEffect, useState, useTransition } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { CalendarDaysIcon, CalendarIcon, CircleDotIcon, PauseIcon, PlayIcon, PlusIcon, RepeatIcon, Trash2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { COLOR_CLASSES, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL } from "@/lib/constants";
import { deleteTasks, saveTask, setTaskPaused } from "@/app/actions/work";
import { createTaskIn, getCreateOptions, type CreateOptions } from "@/app/actions/items";
import type { Member, TaskView } from "@/lib/data";
import type { Cadence, Priority, TaskStatus, TaskType } from "@/lib/db/schema";
import { POINT_SCALE, SUBTASK_NEEDS_PARENT, TASK_TYPES, canBeParentOf } from "@/lib/effort";
import { CycleDialog } from "@/components/planning/cycle-dialog";
import { TaskTypeIcon } from "./type-icon";
import { PriorityIcon, STATUS_STYLE } from "./badges";

export type ProjectOption = { id: string; name: string; color: string; memberIds: string[] };

const TYPE_OPTIONS = [
  { value: "once", label: "One-off", icon: CircleDotIcon },
  { value: "daily", label: "Daily", icon: RepeatIcon },
  { value: "weekly", label: "Weekly", icon: CalendarDaysIcon },
] as const;

const PERSONAL = "__personal";
const DEFAULT_ASSIGNEE = "__me";
const UNASSIGNED = "__none";
const NO_POINTS = "__none_pts";
const NO_PARENT = "__no_parent";
const NO_RELEASE = "__no_release";
const BACKLOG = "__backlog";

const toDay = (d: Date) => format(d, "yyyy-MM-dd");
const fromDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

type FormState = {
  title: string;
  notes: string;
  projectId: string;
  cadence: Cadence;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string;
  dueDate: string;
  workType: TaskType;
  points: string;
  estimate: string;
  parentId: string;
  releaseId: string;
  cycleId: string;
};

function initialState(
  task?: TaskView,
  defaultProjectId?: string,
  defaultCadence?: Cadence,
  defaultWorkType?: TaskType,
  defaultParentId?: string,
): FormState {
  if (task) {
    return {
      title: task.title,
      notes: task.notes ?? "",
      projectId: task.projectId ?? PERSONAL,
      cadence: task.cadence,
      status: task.status,
      priority: task.priority,
      assigneeId: task.assigneeId ?? UNASSIGNED,
      dueDate: task.dueDate ?? "",
      workType: task.type,
      points: task.points === null ? NO_POINTS : String(task.points),
      estimate: "",
      parentId: NO_PARENT,
      releaseId: NO_RELEASE,
      cycleId: BACKLOG,
    };
  }
  return {
    title: "",
    notes: "",
    projectId: defaultProjectId ?? PERSONAL,
    cadence: defaultCadence ?? "once",
    status: "todo",
    priority: "medium",
    assigneeId: DEFAULT_ASSIGNEE,
    dueDate: "",
    workType: defaultWorkType ?? "task",
    points: NO_POINTS,
    estimate: "",
    parentId: defaultParentId ?? NO_PARENT,
    releaseId: NO_RELEASE,
    cycleId: BACKLOG,
  };
}

export function TaskDialog({
  projects,
  members,
  task,
  defaultProjectId,
  defaultCadence,
  defaultWorkType,
  defaultParentId,
  personal = false,
  onCreated,
  onDone,
  children,
}: {
  projects: ProjectOption[];
  members: Member[];
  task?: TaskView;
  defaultProjectId?: string;
  defaultCadence?: Cadence;
  /** Work type picked when the dialog opens for a new task. */
  defaultWorkType?: TaskType;
  /** Parent picked when the dialog opens for a new task (e.g. Add task on a story). */
  defaultParentId?: string;
  /** My tasks: a personal task only. No project, work type or story points. */
  personal?: boolean;
  /** Called with the new task's id after a create succeeds (before onDone). */
  onCreated?: (id: string) => void | Promise<void>;
  /** Called after a successful save / pause toggle ("saved") or delete ("deleted"). */
  onDone?: (result: "saved" | "deleted") => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => initialState(task, personal ? undefined : defaultProjectId, defaultCadence, defaultWorkType, defaultParentId));
  const [pending, startTransition] = useTransition();
  const editing = Boolean(task);
  const [opts, setOpts] = useState<{ projectId: string; data: CreateOptions } | null>(null);
  // Parent, release and sprint for a new one-off project task.
  const planning = !editing && form.cadence === "once" && form.projectId !== PERSONAL;
  useEffect(() => {
    if (!open || !planning || opts?.projectId === form.projectId) return;
    let live = true;
    getCreateOptions(form.projectId).then((res) => {
      if (live && res.ok) setOpts({ projectId: form.projectId, data: res.data });
    });
    return () => {
      live = false;
    };
  }, [open, planning, form.projectId, opts?.projectId]);
  const options = planning && opts?.projectId === form.projectId ? opts.data : null;
  const parentChoices = options ? options.parents.filter((p) => canBeParentOf(p.type, form.workType)) : [];
  const sprint = options?.sprints.find((c) => c.id === form.cycleId);
  const sprintRelease = sprint?.releaseId ? options?.releases.find((r) => r.id === sprint.releaseId) : undefined;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const project = projects.find((p) => p.id === form.projectId);
  // A task's project may be outside the passed list (e.g. archived); keep it selectable.
  const projectOptions =
    task?.projectId && !projects.some((p) => p.id === task.projectId)
      ? [...projects, { id: task.projectId, name: task.projectName ?? "Project", color: task.projectColor ?? "slate", memberIds: [] }]
      : projects;
  const assignable = project && project.memberIds.length ? members.filter((m) => project.memberIds.includes(m.id)) : members;

  function onOpenChange(next: boolean) {
    if (next) {
      setForm(initialState(task, personal ? undefined : defaultProjectId, defaultCadence, defaultWorkType, defaultParentId));
      setOpts(null); // fresh parents, releases and sprints each time
    }
    setOpen(next);
  }

  function onProjectChange(value: string) {
    setForm((f) => {
      const p = projects.find((x) => x.id === value);
      const keepAssignee =
        f.assigneeId === DEFAULT_ASSIGNEE ||
        f.assigneeId === UNASSIGNED ||
        !p ||
        !p.memberIds.length ||
        p.memberIds.includes(f.assigneeId);
      return {
        ...f,
        projectId: value,
        assigneeId: keepAssignee ? f.assigneeId : DEFAULT_ASSIGNEE,
        // Parents, releases and sprints belong to a project.
        parentId: NO_PARENT,
        releaseId: NO_RELEASE,
        cycleId: BACKLOG,
        workType: value === PERSONAL && f.workType === "subtask" ? "task" : f.workType,
      };
    });
  }

  function onWorkTypeChange(type: TaskType) {
    setForm((f) => {
      const parent = options?.parents.find((p) => p.id === f.parentId);
      return { ...f, workType: type, parentId: parent && canBeParentOf(parent.type, type) ? f.parentId : NO_PARENT };
    });
  }

  function onSprintChange(value: string) {
    setForm((f) => ({ ...f, cycleId: value }));
  }

  /** A sprint made from this dialog: reload the lists, then pick it. */
  async function onSprintCreated(cycleId: string) {
    const projectId = form.projectId;
    const res = await getCreateOptions(projectId);
    if (!res.ok) return;
    setOpts({ projectId, data: res.data });
    const made = res.data.sprints.find((c) => c.id === cycleId);
    setForm((f) => (f.projectId !== projectId ? f : { ...f, cycleId, releaseId: made?.releaseId ?? f.releaseId }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error("Give the task a title.");
      return;
    }
    if (!editing && form.cadence === "once" && form.workType === "subtask" && form.parentId === NO_PARENT) {
      toast.error(SUBTASK_NEEDS_PARENT);
      return;
    }
    startTransition(async () => {
      const assigneeId =
        form.assigneeId === DEFAULT_ASSIGNEE
          ? editing
            ? (task?.assigneeId ?? "")
            : ""
          : form.assigneeId === UNASSIGNED
            ? ""
            : form.assigneeId;
      const fields = {
        id: task?.id,
        title: form.title,
        notes: form.notes || undefined,
        projectId: form.projectId === PERSONAL ? "" : form.projectId,
        cadence: form.cadence,
        status: form.status,
        priority: form.priority,
        assigneeId,
        dueDate: form.cadence === "once" ? form.dueDate : "",
        ...(!editing && form.cadence === "once"
          ? {
              workType: form.projectId === PERSONAL ? "task" : form.workType,
              points: form.projectId === PERSONAL || form.points === NO_POINTS ? null : Number(form.points),
              estimate: form.estimate.trim() || undefined,
            }
          : {}),
      };
      const res = planning
        ? await createTaskIn({
            ...fields,
            parentId: form.parentId === NO_PARENT ? undefined : form.parentId,
            releaseId: form.releaseId === NO_RELEASE || sprintRelease ? null : form.releaseId,
            cycleId: form.cycleId === BACKLOG ? null : form.cycleId,
          })
        : await saveTask(fields);
      if (res.ok) {
        if (!editing && res.id && onCreated) await onCreated(res.id);
        toast.success(editing ? "Task updated" : "Task created");
        setOpen(false);
        onDone?.("saved");
      } else {
        toast.error(res.error);
      }
    });
  }

  function remove() {
    if (!task) return;
    startTransition(async () => {
      const res = await deleteTasks([task.id]);
      if (res.ok) {
        toast.success("Task deleted");
        setOpen(false);
        onDone?.("deleted");
      } else toast.error(res.error);
    });
  }

  function togglePause() {
    if (!task) return;
    startTransition(async () => {
      const res = await setTaskPaused(task.id, !task.paused);
      if (res.ok) {
        toast.success(task.paused ? "Task resumed" : "Task paused");
        setOpen(false);
        onDone?.("saved");
      } else toast.error(res.error);
    });
  }

  const idp = task?.id ?? "new";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <form onSubmit={submit} className="grid">
          <DialogHeader className="gap-1.5 border-b px-6 pt-5 pb-4">
            <DialogTitle className="font-display text-lg">{editing ? "Edit task" : "New task"}</DialogTitle>
            <DialogDescription className="text-[13px]">
              {editing ? "Update the details below." : "One-off tasks have a status and due date; daily and weekly tasks are checked off each period."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-5 px-6 py-5">
            <div className="grid gap-2">
              <Label htmlFor={`title-${idp}`}>Title</Label>
              <Input
                id={`title-${idp}`}
                value={form.title}
                onChange={(e) => set("title", e.target.value)}
                placeholder="What needs doing?"
                className="h-10 text-[15px] font-medium md:text-[15px]"
                maxLength={300}
                autoFocus
                required
              />
            </div>

            <div className="grid gap-2">
              <Label id={`type-${idp}`}>Schedule</Label>
              <ToggleGroup
                type="single"
                spacing={1}
                value={form.cadence}
                onValueChange={(v) => v && set("cadence", v as Cadence)}
                aria-labelledby={`type-${idp}`}
                className="w-full rounded-lg bg-muted p-[3px] ring-1 ring-border ring-inset"
              >
                {TYPE_OPTIONS.map((o) => (
                  <ToggleGroupItem
                    key={o.value}
                    value={o.value}
                    className="h-8 flex-1 gap-1.5 text-muted-foreground hover:bg-background/60 data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs data-[state=on]:ring-1 data-[state=on]:ring-border"
                  >
                    <o.icon className="size-3.5" aria-hidden />
                    {o.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
              {!personal && (
                <div className="grid gap-2">
                  <Label htmlFor={`project-${idp}`}>Project</Label>
                <Select value={form.projectId} onValueChange={onProjectChange}>
                  <SelectTrigger id={`project-${idp}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PERSONAL}>
                      <span className="size-2 rounded-[3px] border border-muted-foreground/50" aria-hidden />
                      Personal (no project)
                    </SelectItem>
                    {projectOptions.length > 0 && <SelectSeparator />}
                    {projectOptions.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        <span className={cn("size-2 rounded-[3px]", (COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate).dot)} aria-hidden />
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                </div>
              )}

              <div className="grid gap-2">
                <Label htmlFor={`assignee-${idp}`}>Assignee</Label>
                <Select value={form.assigneeId} onValueChange={(v) => set("assigneeId", v)}>
                  <SelectTrigger id={`assignee-${idp}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={DEFAULT_ASSIGNEE}>
                      {editing ? (task?.assigneeName ? `Keep: ${task.assigneeName}` : "Keep unassigned") : "Me"}
                    </SelectItem>
                    {editing && <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>}
                    <SelectSeparator />
                    {assignable.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor={`priority-${idp}`}>Priority</Label>
                <Select value={form.priority} onValueChange={(v) => set("priority", v as Priority)}>
                  <SelectTrigger id={`priority-${idp}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        <PriorityIcon priority={p} className="[&_svg]:size-3.5" />
                        {PRIORITY_LABEL[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {form.cadence === "once" && (
                <div className="grid gap-2">
                  <Label htmlFor={`status-${idp}`}>Status</Label>
                  <Select value={form.status} onValueChange={(v) => set("status", v as TaskStatus)}>
                    <SelectTrigger id={`status-${idp}`} className="w-full">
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
                </div>
              )}

              {form.cadence === "once" && (
                <div className="grid gap-2 sm:col-span-2">
                  <Label>Due date</Label>
                  <div className="flex gap-2">
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          className={cn("flex-1 justify-start font-normal", !form.dueDate && "text-muted-foreground")}
                        >
                          <CalendarIcon className="size-4" />
                          {form.dueDate ? format(fromDay(form.dueDate), "EEE, d MMM yyyy") : "No due date"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={form.dueDate ? fromDay(form.dueDate) : undefined}
                          onSelect={(d) => set("dueDate", d ? toDay(d) : "")}
                          autoFocus
                        />
                      </PopoverContent>
                    </Popover>
                    {form.dueDate && (
                      <Button type="button" variant="ghost" size="icon" aria-label="Clear due date" onClick={() => set("dueDate", "")}>
                        <XIcon className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {!editing && form.cadence === "once" && (
              <div className={cn("grid gap-x-4 gap-y-5", form.projectId === PERSONAL ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
                {/* A personal task is a plain task: no work type, no story points. */}
                {form.projectId !== PERSONAL && (
                  <>
                <div className="grid gap-2">
                  <Label htmlFor={`worktype-${idp}`}>Work type</Label>
                  <Select value={form.workType} onValueChange={(v) => onWorkTypeChange(v as TaskType)}>
                    <SelectTrigger id={`worktype-${idp}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TASK_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value} disabled={t.value === "subtask" && form.projectId === PERSONAL}>
                          <TaskTypeIcon type={t.value} showTask />
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`points-${idp}`}>Story points</Label>
                  <Select value={form.points} onValueChange={(v) => set("points", v)}>
                    <SelectTrigger id={`points-${idp}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_POINTS}>None</SelectItem>
                      {POINT_SCALE.map((p) => (
                        <SelectItem key={p} value={String(p)}>
                          {p} point{p === 1 ? "" : "s"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                  </>
                )}
                <div className="grid gap-2">
                  <Label htmlFor={`estimate-${idp}`}>
                    Estimate <span className="font-normal text-muted-foreground">(hours)</span>
                  </Label>
                  <Input
                    id={`estimate-${idp}`}
                    value={form.estimate}
                    onChange={(e) => set("estimate", e.target.value)}
                    placeholder="e.g. 6h or 2d"
                    maxLength={40}
                  />
                </div>
              </div>
            )}

            {planning && (
              <div className="grid gap-x-4 gap-y-4 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 [&>*]:min-w-0">
                {form.workType !== "epic" && (
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={`parent-${idp}`}>
                      Parent{" "}
                      <span className="font-normal text-muted-foreground">
                        {form.workType === "subtask" ? "(required)" : "(optional)"}
                      </span>
                    </Label>
                    <Select value={form.parentId} onValueChange={(v) => set("parentId", v)} disabled={!options}>
                      <SelectTrigger
                        id={`parent-${idp}`}
                        className="w-full min-w-0 *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate"
                        aria-invalid={form.workType === "subtask" && form.parentId === NO_PARENT ? true : undefined}
                      >
                        <SelectValue placeholder={options ? "None" : "Loading…"} />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        <SelectItem value={NO_PARENT} disabled={form.workType === "subtask"}>
                          {form.workType === "subtask" ? "Pick a story, task or bug" : "None (stands alone)"}
                        </SelectItem>
                        {parentChoices.length > 0 && <SelectSeparator />}
                        {parentChoices.map((p) => (
                          <SelectItem key={p.id} value={p.id} textValue={`${p.key} ${p.title}`}>
                            <TaskTypeIcon type={p.type} showTask />
                            <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
                            <span className="truncate">{p.title}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {options && form.workType === "subtask" && parentChoices.length === 0 && (
                      <p className="text-xs text-muted-foreground">No open story, task or bug yet. Create one first, then add sub-tasks under it.</p>
                    )}
                  </div>
                )}

                <div className="grid gap-2">
                  <Label htmlFor={`release-${idp}`}>Release</Label>
                  <Select
                    value={sprintRelease ? sprintRelease.id : form.releaseId}
                    onValueChange={(v) => set("releaseId", v)}
                    disabled={!options || Boolean(sprintRelease)}
                  >
                    <SelectTrigger id={`release-${idp}`} className="w-full min-w-0 *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate">
                      <SelectValue placeholder={options ? "None" : "Loading…"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_RELEASE}>No release</SelectItem>
                      {(options?.releases.length ?? 0) > 0 && <SelectSeparator />}
                      {options?.releases.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name || "Release"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {sprintRelease && <p className="text-xs text-muted-foreground">Set by the sprint you picked.</p>}
                </div>

                <div className="grid gap-2">
                  <Label htmlFor={`sprint-${idp}`}>Sprint</Label>
                  <Select value={form.cycleId} onValueChange={onSprintChange} disabled={!options}>
                    <SelectTrigger id={`sprint-${idp}`} className="w-full min-w-0 *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate">
                      <SelectValue placeholder={options ? "Backlog" : "Loading…"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={BACKLOG}>Backlog (no sprint)</SelectItem>
                      {(options?.sprints.length ?? 0) > 0 && <SelectSeparator />}
                      {options?.sprints
                        .filter((c) => form.releaseId === NO_RELEASE || !c.releaseId || c.releaseId === form.releaseId || c.id === form.cycleId)
                        .map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name || "Sprint"}
                            {c.status === "active" && <span className="text-xs text-muted-foreground">· running</span>}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {options && options.sprints.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      {options.newSprint ? "No sprints yet. Create one, or leave it in the backlog." : "No sprints yet. It goes to the backlog."}
                    </p>
                  )}
                  {options?.newSprint && (
                    <CycleDialog
                      projectId={form.projectId}
                      defaultStart={options.newSprint.defaultStart}
                      nextName={options.newSprint.nextName}
                      taken={options.newSprint.taken}
                      releases={options.releases.map((r) => ({ id: r.id, name: r.name || "Release" }))}
                      defaultReleaseId={form.releaseId === NO_RELEASE ? null : form.releaseId}
                      onSaved={onSprintCreated}
                    >
                      <Button type="button" variant="outline" size="sm" className="justify-self-start">
                        <PlusIcon /> New sprint
                      </Button>
                    </CycleDialog>
                  )}
                </div>
              </div>
            )}

            <div className="grid gap-2">
              <Label htmlFor={`notes-${idp}`}>
                Notes <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id={`notes-${idp}`}
                value={form.notes}
                onChange={(e) => set("notes", e.target.value)}
                placeholder="Context, links, acceptance criteria…"
                rows={4}
                className="min-h-24 resize-y"
                maxLength={10_000}
              />
            </div>
          </div>

          <DialogFooter className="gap-2 rounded-b-xl border-t bg-muted/40 px-6 py-3 sm:justify-between">
            <div className="flex gap-2">
              {editing && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={pending}>
                      <Trash2Icon className="size-4" /> Delete
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this task?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This permanently removes the task and its check-in history. It can&apos;t be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" onClick={remove}>
                        Delete task
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              {editing && task && task.cadence !== "once" && (
                <Button type="button" variant="ghost" onClick={togglePause} disabled={pending}>
                  {task.paused ? <PlayIcon className="size-4" /> : <PauseIcon className="size-4" />}
                  {task.paused ? "Resume" : "Pause"}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : editing ? "Save changes" : "Create task"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
