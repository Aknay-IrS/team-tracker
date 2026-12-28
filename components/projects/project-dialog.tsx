"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckIcon, Loader2Icon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Checkbox } from "@/components/ui/checkbox";
import { deleteProject, saveProject } from "@/app/actions/work";
import { COLOR_CLASSES, PROJECT_COLORS, PROJECT_STATUS_LABEL, type ProjectColor } from "@/lib/constants";
import type { Member, ProjectView } from "@/lib/data";
import type { ProjectStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import { PROJECT_KEY_RE, suggestProjectKey } from "@/lib/key-format";
import { DatePicker } from "./date-picker";
import { initialsOf } from "./project-bits";

type Props = {
  members: Member[];
  project?: ProjectView;
  /** Signed-in user's id: always a member of a new project. */
  currentUserId: string;
  children: React.ReactNode;
};

export function ProjectDialog({ members, project, currentUserId, children }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const editing = Boolean(project);
  const ownerId = project?.ownerId ?? currentUserId;

  const initial = () => ({
    name: project?.name ?? "",
    key: project?.key ?? "",
    /** New projects: the key follows the name until the person edits it. */
    keyTouched: Boolean(project),
    description: project?.description ?? "",
    color: (project?.color ?? "indigo") as ProjectColor,
    status: (project?.status ?? "active") as ProjectStatus,
    startDate: project?.startDate ?? "",
    targetDate: project?.targetDate ?? "",
    memberIds: new Set(project?.directMemberIds ?? project?.memberIds ?? [currentUserId]),
  });
  const [form, setForm] = useState(initial);
  const set = <K extends keyof ReturnType<typeof initial>>(k: K, v: ReturnType<typeof initial>[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const keyValid = PROJECT_KEY_RE.test(form.key) || (editing && form.key === project?.key);
  const keyError = form.key && !keyValid ? "Use 2–6 letters (A–Z)." : null;

  function toggleMember(id: string) {
    if (id === ownerId) return;
    setForm((f) => {
      const next = new Set(f.memberIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...f, memberIds: next };
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveProject({
        id: project?.id,
        name: form.name,
        key: form.key || undefined,
        description: form.description || undefined,
        color: form.color,
        status: form.status,
        startDate: form.startDate,
        targetDate: form.targetDate,
        memberIds: [...form.memberIds],
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(editing ? "Project updated" : "Project created");
      setOpen(false);
      if (!editing && res.id) router.push(`/projects/${res.id}`);
    });
  }

  function remove() {
    if (!project) return;
    start(async () => {
      const res = await deleteProject(project.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Project deleted");
      setOpen(false);
      router.push("/projects");
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setForm(initial());
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
            <DialogTitle className="text-lg font-semibold tracking-tight">
              {editing ? "Edit project" : "New project"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Names and descriptions are encrypted before they are stored.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid gap-4 sm:grid-cols-[1fr_7.5rem]">
              <div className="space-y-2">
                <Label htmlFor="p-name">Name</Label>
                <Input
                  id="p-name"
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    setForm((f) => ({ ...f, name, key: f.keyTouched ? f.key : name.trim() ? suggestProjectKey(name) : "" }));
                  }}
                  placeholder="Website relaunch"
                  maxLength={120}
                  required
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="p-key">Key</Label>
                <Input
                  id="p-key"
                  value={form.key}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, key: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6), keyTouched: true }))
                  }
                  placeholder="WEB"
                  maxLength={6}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(keyError)}
                  aria-describedby="p-key-hint"
                  className="font-mono uppercase"
                />
              </div>
              <p id="p-key-hint" className={cn("-mt-2 text-xs sm:col-span-2", keyError ? "text-destructive" : "text-muted-foreground")}>
                {keyError ?? (
                  <>
                    Prefix for task IDs, e.g. <span className="font-mono">{form.key || "WEB"}-12</span>.
                    {editing && " Changing it keeps task numbers; old links stop working."}
                  </>
                )}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="p-desc">Description</Label>
              <Textarea
                id="p-desc"
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="What is this project about?"
                maxLength={5000}
                rows={3}
              />
            </div>

            <div className="space-y-2">
              <Label>Colour</Label>
              <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Project colour">
                {PROJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={form.color === c}
                    aria-label={c}
                    title={c}
                    onClick={() => set("color", c)}
                    className={cn(
                      "grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-popover transition-shadow outline-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring",
                      COLOR_CLASSES[c].dot,
                      form.color === c && "ring-2 ring-foreground/60 hover:ring-foreground/60",
                    )}
                  >
                    {form.color === c && <CheckIcon className="size-3.5 text-white" strokeWidth={3} aria-hidden />}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Start date</Label>
                <DatePicker value={form.startDate} onChange={(v) => set("startDate", v)} placeholder="Not set" />
              </div>
              <div className="space-y-2">
                <Label>Target date</Label>
                <DatePicker value={form.targetDate} onChange={(v) => set("targetDate", v)} placeholder="Not set" />
              </div>
            </div>

            {editing && (
              <div className="space-y-2">
                <Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => set("status", v as ProjectStatus)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PROJECT_STATUS_LABEL).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <Label>Members</Label>
                <span className="text-xs text-muted-foreground tabular-nums">{form.memberIds.size} selected</span>
              </div>
              <Command className="rounded-md border">
                <CommandInput placeholder="Search people…" />
                <CommandList className="max-h-52">
                  <CommandEmpty>No one found.</CommandEmpty>
                  <CommandGroup>
                    {members.map((m) => {
                      const checked = form.memberIds.has(m.id) || m.id === ownerId;
                      return (
                        <CommandItem
                          key={m.id}
                          value={`${m.name} ${m.email}`}
                          onSelect={() => toggleMember(m.id)}
                          disabled={m.id === ownerId}
                          aria-checked={checked}
                          className="gap-3 py-1.5 data-[disabled=true]:opacity-100"
                        >
                          <Checkbox checked={checked} aria-hidden tabIndex={-1} className="pointer-events-none" />
                          <span
                            aria-hidden
                            className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[10px] font-semibold text-accent-foreground"
                          >
                            {initialsOf(m.name)}
                          </span>
                          <div className="min-w-0 flex-1 leading-tight">
                            <div className="truncate text-sm">{m.name}</div>
                            <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                          </div>
                          {m.id === ownerId && (
                            <span className="rounded-[4px] bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                              Owner
                            </span>
                          )}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          </div>

          <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-3 sm:justify-between">
            {editing && project?.canManage ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={pending}>
                    <Trash2Icon /> Delete
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this project?</AlertDialogTitle>
                    <AlertDialogDescription>
                      All of its tasks and check-in history will be permanently deleted. This can&apos;t be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={remove} className="bg-destructive text-white hover:bg-destructive/90">
                      Delete project
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !form.name.trim() || Boolean(keyError)}>
                {pending && <Loader2Icon className="animate-spin" />}
                {editing ? "Save changes" : "Create project"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
