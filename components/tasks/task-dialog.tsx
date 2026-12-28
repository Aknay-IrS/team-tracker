"use client";

import { useState, useTransition } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { CalendarDaysIcon, CalendarIcon, CircleDotIcon, PauseIcon, PlayIcon, RepeatIcon, Trash2Icon, XIcon } from "lucide-react";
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
import type { Member, TaskView } from "@/lib/data";
import type { Cadence, Priority, TaskStatus, TaskType } from "@/lib/db/schema";
import { POINT_SCALE, TASK_TYPES } from "@/lib/effort";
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
};

function initialState(task?: TaskView, defaultProjectId?: string, defaultCadence?: Cadence, defaultWorkType?: TaskType): FormState {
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
  };
}

export function TaskDialog({
  projects,
  members,
  task,
  defaultProjectId,
  defaultCadence,
  defaultWorkType,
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
  /** Called with the new task's id after a create succeeds (before onDone). */
  onCreated?: (id: string) => void | Promise<void>;
  /** Called after a successful save / pause toggle ("saved") or delete ("deleted"). */
  onDone?: (result: "saved" | "deleted") => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => initialState(task, defaultProjectId, defaultCadence, defaultWorkType));
  const [pending, startTransition] = useTransition();
  const editing = Boolean(task);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const project = projects.find((p) => p.id === form.projectId);
  // A task's project may be outside the passed list (e.g. archived); keep it selectable.
  const projectOptions =
    task?.projectId && !projects.some((p) => p.id === task.projectId)
      ? [...projects, { id: task.projectId, name: task.projectName ?? "Project", color: task.projectColor ?? "slate", memberIds: [] }]
      : projects;
  const assignable = project && project.memberIds.length ? members.filter((m) => project.memberIds.includes(m.id)) : members;

  function onOpenChange(next: boolean) {
    if (next) setForm(initialState(task, defaultProjectId, defaultCadence, defaultWorkType));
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
      return { ...f, projectId: value, assigneeId: keepAssignee ? f.assigneeId : DEFAULT_ASSIGNEE };
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error("Give the task a title.");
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
      const res = await saveTask({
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
              workType: form.workType,
              points: form.points === NO_POINTS ? null : Number(form.points),
              estimate: form.estimate.trim() || undefined,
            }
          : {}),
      });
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
              <div className="grid gap-x-4 gap-y-5 sm:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor={`worktype-${idp}`}>Work type</Label>
                  <Select value={form.workType} onValueChange={(v) => set("workType", v as TaskType)}>
                    <SelectTrigger id={`worktype-${idp}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TASK_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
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
