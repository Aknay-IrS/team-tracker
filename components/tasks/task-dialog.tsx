"use client";

import { useState, useTransition } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { CalendarIcon, PauseIcon, PlayIcon, Trash2Icon, XIcon } from "lucide-react";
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
import type { Cadence, Priority, TaskStatus } from "@/lib/db/schema";

export type ProjectOption = { id: string; name: string; color: string; memberIds: string[] };

const PERSONAL = "__personal";
const DEFAULT_ASSIGNEE = "__me";
const UNASSIGNED = "__none";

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
};

function initialState(task?: TaskView, defaultProjectId?: string, defaultCadence?: Cadence): FormState {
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
  };
}

export function TaskDialog({
  projects,
  members,
  task,
  defaultProjectId,
  defaultCadence,
  children,
}: {
  projects: ProjectOption[];
  members: Member[];
  task?: TaskView;
  defaultProjectId?: string;
  defaultCadence?: Cadence;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => initialState(task, defaultProjectId, defaultCadence));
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
    if (next) setForm(initialState(task, defaultProjectId, defaultCadence));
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
      });
      if (res.ok) {
        toast.success(editing ? "Task updated" : "Task created");
        setOpen(false);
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
      } else toast.error(res.error);
    });
  }

  const idp = task?.id ?? "new";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-normal">{editing ? "Edit task" : "New task"}</DialogTitle>
            <DialogDescription>
              {editing ? "Update the details below." : "One-off tasks have a status and due date; daily and weekly tasks are checked off each period."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label htmlFor={`title-${idp}`}>Title</Label>
            <Input
              id={`title-${idp}`}
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="What needs doing?"
              maxLength={300}
              autoFocus
              required
            />
          </div>

          <div className="grid gap-2">
            <Label>Type</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              value={form.cadence}
              onValueChange={(v) => v && set("cadence", v as Cadence)}
              className="w-full"
            >
              <ToggleGroupItem value="once" className="flex-1">
                One-off
              </ToggleGroupItem>
              <ToggleGroupItem value="daily" className="flex-1">
                Daily
              </ToggleGroupItem>
              <ToggleGroupItem value="weekly" className="flex-1">
                Weekly
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor={`project-${idp}`}>Project</Label>
              <Select value={form.projectId} onValueChange={onProjectChange}>
                <SelectTrigger id={`project-${idp}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PERSONAL}>Personal (no project)</SelectItem>
                  {projectOptions.length > 0 && <SelectSeparator />}
                  {projectOptions.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <span className={cn("size-2 rounded-full", (COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate).dot)} />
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
              maxLength={10_000}
            />
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <div className="flex gap-2">
              {editing && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={pending}>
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
