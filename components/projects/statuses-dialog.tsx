"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowDownIcon, ArrowUpIcon, Columns3Icon, EyeIcon, EyeOffIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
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
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  addStatus,
  deleteStatus,
  listStatuses,
  renameStatus,
  reorderStatuses,
  setStatusCategory,
  setStatusOnTaskboard,
  startCustomStatuses,
  type ManagedStatus,
} from "@/app/actions/statuses";
import { STATUSES, STATUS_LABEL } from "@/lib/constants";
import type { TaskStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import { COLUMN_ACCENT } from "./project-board";

/** "Statuses" button; renders nothing for people who can't manage the project. */
export function StatusesButton({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  if (!canManage) return null;
  return (
    <StatusesDialog projectId={projectId}>
      <Button variant="outline" size="sm">
        <Columns3Icon /> Statuses
      </Button>
    </StatusesDialog>
  );
}

export function StatusesDialog({ projectId, children }: { projectId: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [statuses, setStatuses] = useState<ManagedStatus[] | null>(null);
  const [pending, start] = useTransition();
  const [deleting, setDeleting] = useState<ManagedStatus | null>(null);

  const reload = useCallback(async () => {
    const res = await listStatuses(projectId);
    if (res.ok) setStatuses(res.statuses);
    else toast.error(res.error);
  }, [projectId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listStatuses(projectId).then((res) => {
      if (cancelled) return;
      if (res.ok) setStatuses(res.statuses);
      else toast.error(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [open, projectId]);

  /** Runs an action, reports errors, then refreshes the list. */
  const run = (call: () => Promise<{ ok: boolean; error?: string }>, success?: string) =>
    start(async () => {
      const res = await call();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else if (success) toast.success(success);
      await reload();
    });

  const move = (index: number, dir: -1 | 1) => {
    if (!statuses) return;
    const next = [...statuses];
    const [item] = next.splice(index, 1);
    next.splice(index + dir, 0, item);
    setStatuses(next);
    run(() => reorderStatuses(projectId, next.map((s) => s.id)));
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Statuses</DialogTitle>
          <DialogDescription>
            The statuses a task can have, in order. Add as many of your own as you need, like QA, In review or Won&apos;t fix. Each
            status counts as To do, In progress, Blocked or Done, so progress and reports keep working. The eye chooses which
            statuses are columns on the sprint taskboard.
          </DialogDescription>
        </DialogHeader>

        {statuses === null ? (
          <div className="space-y-2" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 rounded-md" />
            ))}
          </div>
        ) : statuses.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-muted/30 px-4 py-5 text-sm">
            <p className="font-medium">This project uses the four standard statuses.</p>
            <p className="mt-1 text-muted-foreground">
              Add your own to rename them or add steps like “In review” or “QA”. Tasks keep their status.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5" aria-hidden>
              {STATUSES.map((s) => (
                <span key={s} className="inline-flex h-6 items-center gap-1.5 rounded-[4px] border bg-card px-2 text-xs">
                  <span className={cn("size-2 rounded-full", COLUMN_ACCENT[s])} />
                  {STATUS_LABEL[s]}
                </span>
              ))}
            </div>
            <Button
              className="mt-4"
              size="sm"
              disabled={pending}
              onClick={() => run(() => startCustomStatuses(projectId), "You can now add your own statuses")}
            >
              {pending ? <Loader2Icon className="animate-spin" /> : <PlusIcon />} Add your own statuses
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="hidden items-center gap-2 px-2 text-[11px] font-medium text-muted-foreground sm:flex" aria-hidden>
              <span className="ml-5 flex-1">Status</span>
              <span className="w-14 text-right">Tasks</span>
              <span className="w-[8.5rem]">Counts as</span>
              <span className="w-[7.5rem] text-center">On taskboard · order</span>
            </div>
            <ol className="divide-y overflow-hidden rounded-lg border" aria-label="Statuses, in order">
              {statuses.map((s, i) => (
                <StatusRow
                  key={s.id}
                  status={s}
                  first={i === 0}
                  last={i === statuses.length - 1}
                  disabled={pending}
                  onRename={(name) => run(() => renameStatus(s.id, name))}
                  onCategory={(c) =>
                    run(
                      () => setStatusCategory(s.id, c),
                      s.taskCount ? `${s.taskCount} task${s.taskCount === 1 ? "" : "s"} now ${STATUS_LABEL[c]}` : undefined,
                    )
                  }
                  onMove={(dir) => move(i, dir)}
                  onTaskboard={(on) => run(() => setStatusOnTaskboard(s.id, on), on ? `“${s.name}” shows on the taskboard` : `“${s.name}” hidden from the taskboard`)}
                  onDelete={() => setDeleting(s)}
                />
              ))}
            </ol>
            {statuses.length >= 12 && <p className="text-xs text-muted-foreground">A project can have up to 12 statuses.</p>}
            <AddStatus disabled={pending || statuses.length >= 12} onAdd={(name, category) => run(() => addStatus(projectId, { name, category }), `Added “${name}”`)} />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>

      {deleting && statuses && (
        <DeleteStatus
          status={deleting}
          others={statuses.filter((s) => s.id !== deleting.id)}
          onCancel={() => setDeleting(null)}
          onConfirm={(moveTo) => {
            const target = deleting;
            setDeleting(null);
            run(() => deleteStatus(target.id, moveTo), `Deleted “${target.name}”`);
          }}
        />
      )}
    </Dialog>
  );
}

function CategorySelect({
  value,
  onChange,
  disabled,
  label,
  id,
}: {
  value: TaskStatus;
  onChange: (v: TaskStatus) => void;
  disabled?: boolean;
  label: string;
  id?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as TaskStatus)} disabled={disabled}>
      <SelectTrigger size="sm" className="w-[8.5rem] shrink-0" aria-label={label} id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUSES.map((c) => (
          <SelectItem key={c} value={c}>
            <span className={cn("size-2 rounded-full", COLUMN_ACCENT[c])} aria-hidden />
            {STATUS_LABEL[c]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function StatusRow({
  status,
  first,
  last,
  disabled,
  onRename,
  onCategory,
  onMove,
  onTaskboard,
  onDelete,
}: {
  status: ManagedStatus;
  first: boolean;
  last: boolean;
  disabled: boolean;
  onRename: (name: string) => void;
  onCategory: (c: TaskStatus) => void;
  onMove: (dir: -1 | 1) => void;
  onTaskboard: (on: boolean) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(status.name);
  const [seen, setSeen] = useState(status.name);
  if (seen !== status.name) {
    setSeen(status.name);
    setName(status.name);
  }
  const commit = () => {
    const v = name.trim();
    if (!v) setName(status.name);
    else if (v !== status.name) onRename(v);
  };
  return (
    <li className="flex items-center gap-2 bg-card px-2 py-1.5">
      <span className={cn("ml-1 size-2 shrink-0 rounded-full", COLUMN_ACCENT[status.category])} aria-hidden />
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape" && name !== status.name) {
            e.preventDefault();
            e.stopPropagation();
            setName(status.name);
          }
        }}
        maxLength={40}
        aria-label="Status name"
        className="h-8 min-w-0 flex-1 border-transparent px-2 shadow-none hover:border-input focus-visible:border-ring"
      />
      <span className="hidden w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:block" title="Tasks with this status">
        {status.taskCount} task{status.taskCount === 1 ? "" : "s"}
      </span>
      <CategorySelect value={status.category} onChange={onCategory} disabled={disabled} label={`${status.name} counts as`} />
      <div className="flex shrink-0 items-center">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-pressed={status.onTaskboard}
          aria-label={status.onTaskboard ? `${status.name}: on the sprint taskboard. Hide it` : `${status.name}: hidden from the sprint taskboard. Show it`}
          title={status.onTaskboard ? "On the sprint taskboard (click to hide)" : "Hidden from the sprint taskboard (click to show)"}
          disabled={disabled}
          onClick={() => onTaskboard(!status.onTaskboard)}
          className={cn(!status.onTaskboard && "text-muted-foreground/60")}
        >
          {status.onTaskboard ? <EyeIcon /> : <EyeOffIcon />}
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Move ${status.name} up`} disabled={disabled || first} onClick={() => onMove(-1)}>
          <ArrowUpIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Move ${status.name} down`} disabled={disabled || last} onClick={() => onMove(1)}>
          <ArrowDownIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete ${status.name}`}
          disabled={disabled}
          onClick={onDelete}
          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2Icon />
        </Button>
      </div>
    </li>
  );
}

function AddStatus({ disabled, onAdd }: { disabled: boolean; onAdd: (name: string, category: TaskStatus) => void }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<TaskStatus>("in_progress");
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const v = name.trim();
        if (!v) return;
        onAdd(v, category);
        setName("");
      }}
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <Label htmlFor="new-status" className="text-xs text-muted-foreground">
          New status
        </Label>
        <Input
          id="new-status"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. QA, In review, Won't fix"
          maxLength={40}
          className="h-8"
        />
      </div>
      <div className="shrink-0 space-y-1.5">
        <Label className="text-xs text-muted-foreground">Counts as</Label>
        <CategorySelect value={category} onChange={setCategory} label="The new status counts as" />
      </div>
      <Button type="submit" size="sm" disabled={disabled || !name.trim()}>
        <PlusIcon /> Add status
      </Button>
    </form>
  );
}

function DeleteStatus({
  status,
  others,
  onCancel,
  onConfirm,
}: {
  status: ManagedStatus;
  others: ManagedStatus[];
  onCancel: () => void;
  onConfirm: (moveTo: string | null) => void;
}) {
  // Default: another column of the same category, else the column just before it (or after, for the first).
  const [target, setTarget] = useState(() => {
    const same = others.find((o) => o.category === status.category);
    if (same) return same.id;
    const before = others.filter((o) => o.position < status.position).at(-1);
    return (before ?? others[0])?.id ?? "";
  });
  const needsTarget = status.taskCount > 0 && others.length > 0;
  return (
    <AlertDialog open onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{status.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {others.length === 0
              ? "This is the last of your own statuses, so the project goes back to the four standard statuses. Tasks keep their status."
              : status.taskCount
                ? `Its ${status.taskCount} task${status.taskCount === 1 ? "" : "s"} will move to another status first.`
                : "No task has this status, nothing else changes."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {needsTarget && (
          <div className="space-y-1.5">
            <Label htmlFor="move-to" className="text-xs text-muted-foreground">
              Move tasks to
            </Label>
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger id="move-to" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {others.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    <span className={cn("size-2 rounded-full", COLUMN_ACCENT[o.category])} aria-hidden />
                    {o.name}
                    <span className="text-muted-foreground">· {STATUS_LABEL[o.category]}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={needsTarget && !target} onClick={() => onConfirm(needsTarget ? target : null)}>
            Delete status
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
