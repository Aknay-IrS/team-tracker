"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowDownIcon, ArrowUpIcon, Columns3Icon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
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
  startCustomStatuses,
  type ManagedStatus,
} from "@/app/actions/statuses";
import { STATUSES, STATUS_LABEL } from "@/lib/constants";
import type { TaskStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import { COLUMN_ACCENT } from "./project-board";

/** "Columns" button for the project header; renders nothing for people who can't manage the project. */
export function StatusesButton({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  if (!canManage) return null;
  return (
    <StatusesDialog projectId={projectId}>
      <Button variant="outline" size="sm">
        <Columns3Icon /> Columns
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
      <DialogContent className="gap-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Board columns</DialogTitle>
          <DialogDescription>
            Name the steps your team works through. Each column counts as To do, In progress, Blocked or Done in reports
            and filters.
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
            <p className="font-medium">This board uses the four standard columns.</p>
            <p className="mt-1 text-muted-foreground">
              Customise them to rename columns or add steps like “Review” or “QA”. Tasks stay where they are.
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
              onClick={() => run(() => startCustomStatuses(projectId), "Columns are now customisable")}
            >
              {pending ? <Loader2Icon className="animate-spin" /> : <Columns3Icon />} Customise columns
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <ol className="divide-y overflow-hidden rounded-lg border" aria-label="Columns, in board order">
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
                  onDelete={() => setDeleting(s)}
                />
              ))}
            </ol>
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
  onDelete,
}: {
  status: ManagedStatus;
  first: boolean;
  last: boolean;
  disabled: boolean;
  onRename: (name: string) => void;
  onCategory: (c: TaskStatus) => void;
  onMove: (dir: -1 | 1) => void;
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
        aria-label="Column name"
        className="h-8 min-w-0 flex-1 border-transparent px-2 shadow-none hover:border-input focus-visible:border-ring"
      />
      <span className="hidden w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:block" title="Tasks in this column">
        {status.taskCount} task{status.taskCount === 1 ? "" : "s"}
      </span>
      <CategorySelect value={status.category} onChange={onCategory} disabled={disabled} label={`Category for ${status.name}`} />
      <div className="flex shrink-0 items-center">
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
          New column
        </Label>
        <Input
          id="new-status"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. In review"
          maxLength={40}
          className="h-8"
        />
      </div>
      <CategorySelect value={category} onChange={setCategory} label="Category for the new column" />
      <Button type="submit" size="sm" variant="secondary" disabled={disabled || !name.trim()}>
        <PlusIcon /> Add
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
              ? "This is the last custom column, so the board goes back to the four standard columns. Tasks keep their status."
              : status.taskCount
                ? `Its ${status.taskCount} task${status.taskCount === 1 ? "" : "s"} will move to another column first.`
                : "The column is empty, nothing else changes."}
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
            Delete column
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
