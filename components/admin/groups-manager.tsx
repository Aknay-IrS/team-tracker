"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon, UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
import { deleteGroup, saveGroup, type GroupView } from "@/app/actions/access";
import type { Person } from "@/components/access/rule-editor";

export function GroupsManager({
  groups,
  people,
  projects,
}: {
  groups: GroupView[];
  people: Person[];
  projects: { id: string; name: string }[];
}) {
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "Former user";
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? "Project";
  return (
    <div className="space-y-4">
      <GroupDialog people={people}>
        <Button>
          <PlusIcon /> New group
        </Button>
      </GroupDialog>
      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <UsersIcon className="mx-auto size-6 text-muted-foreground" aria-hidden />
          <p className="mt-2 text-sm font-medium">No groups yet</p>
          <p className="text-xs text-muted-foreground">Make one, like &quot;Developers&quot; or &quot;QA&quot;, then add it to projects.</p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {groups.map((g) => (
            <li key={g.id} className="flex flex-wrap items-start gap-3 px-4 py-3.5" data-testid="group-row">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-medium">{g.name}</p>
                {g.description && <p className="text-xs text-muted-foreground">{g.description}</p>}
                <p className="text-xs text-muted-foreground">
                  {g.memberIds.length} {g.memberIds.length === 1 ? "person" : "people"}
                  {g.memberIds.length > 0 && `: ${g.memberIds.slice(0, 6).map(nameOf).join(", ")}${g.memberIds.length > 6 ? "…" : ""}`}
                </p>
                <p className="text-xs text-muted-foreground">
                  {g.projectIds.length ? `On ${g.projectIds.map(projectName).join(", ")}` : "Not on any project yet. Add it from a project's Members tab."}
                </p>
              </div>
              <div className="flex gap-1">
                <GroupDialog people={people} group={g}>
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit ${g.name}`}>
                    <PencilIcon />
                  </Button>
                </GroupDialog>
                <DeleteGroup group={g} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GroupDialog({ people, group, children }: { people: Person[]; group?: GroupView; children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [ids, setIds] = useState<Set<string>>(new Set(group?.memberIds ?? []));
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const shown = people.filter((p) => !q || `${p.name} ${p.email}`.toLowerCase().includes(q.toLowerCase()));

  function onOpenChange(next: boolean) {
    if (next) {
      setName(group?.name ?? "");
      setDescription(group?.description ?? "");
      setIds(new Set(group?.memberIds ?? []));
      setQ("");
    }
    setOpen(next);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveGroup({ id: group?.id, name, description, memberIds: [...ids] });
      if (res.ok) {
        toast.success(group ? "Group saved" : "Group created");
        setOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{group ? `Edit ${group.name}` : "New group"}</DialogTitle>
            <DialogDescription>Everyone in the group joins each project the group is on.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="group-name">Name</Label>
            <Input id="group-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="group-desc">Description (optional)</Label>
            <Textarea id="group-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} />
          </div>
          <fieldset className="space-y-2">
            <legend className="flex w-full items-center justify-between text-sm font-medium">
              People <span className="text-xs font-normal text-muted-foreground tabular-nums">{ids.size} selected</span>
            </legend>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people…" aria-label="Search people" className="h-8" />
            <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
              {shown.map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                    <Checkbox
                      checked={ids.has(p.id)}
                      onCheckedChange={(v) => {
                        const next = new Set(ids);
                        if (v) next.add(p.id);
                        else next.delete(p.id);
                        setIds(next);
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{p.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{p.email}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />}
              {group ? "Save group" : "Create group"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteGroup({ group }: { group: GroupView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Delete ${group.name}`}>
          <Trash2Icon />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {group.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            People who are on a project only through this group will leave that project. Menu rules that name the group are removed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await deleteGroup(group.id);
                if (res.ok) {
                  toast.success("Group deleted");
                  router.refresh();
                } else toast.error(res.error);
              })
            }
          >
            Delete group
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
