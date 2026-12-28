"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { deleteField, getWorkflowSetup, saveField, saveTransitions, type WorkflowSetup } from "@/app/actions/fields";
import type { FieldKind, TaskStatus } from "@/lib/db/schema";

const STATUSES: TaskStatus[] = ["todo", "in_progress", "blocked", "done"];
const NAME: Record<TaskStatus, string> = { todo: "To do", in_progress: "In progress", blocked: "Blocked", done: "Done" };
const KIND: Record<FieldKind, string> = { text: "Text", number: "Number", select: "Pick-list", date: "Date", checkbox: "Yes / no" };

/** The usual Scrum flow, as a starting point. */
const SUGGESTED: { from: TaskStatus; to: TaskStatus }[] = [
  { from: "todo", to: "in_progress" },
  { from: "in_progress", to: "blocked" },
  { from: "blocked", to: "in_progress" },
  { from: "in_progress", to: "done" },
  { from: "in_progress", to: "todo" },
  { from: "done", to: "in_progress" },
];

export function WorkflowDialog({ projectId, children }: { projectId: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<WorkflowSetup | null>(null);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getWorkflowSetup(projectId)
      .then((res) => {
        if (!cancelled && res.ok) setData(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [projectId, open, version]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
          <DialogTitle className="text-lg font-semibold tracking-tight">Fields and workflow</DialogTitle>
          <DialogDescription className="text-xs">Extra fields on every task in this project, and which status moves are allowed.</DialogDescription>
        </DialogHeader>
        <div className="px-6 py-5">
          {!data ? (
            <div className="h-40 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading" />
          ) : (
            <Tabs defaultValue="fields" className="gap-4">
              <TabsList>
                <TabsTrigger value="fields">Fields</TabsTrigger>
                <TabsTrigger value="workflow">Workflow</TabsTrigger>
              </TabsList>
              <TabsContent value="fields">
                <FieldsEditor projectId={projectId} data={data} onChanged={reload} />
              </TabsContent>
              <TabsContent value="workflow">
                <WorkflowEditor key={JSON.stringify(data.transitions)} projectId={projectId} transitions={data.transitions} onChanged={reload} />
              </TabsContent>
            </Tabs>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FieldsEditor({ projectId, data, onChanged }: { projectId: string; data: WorkflowSetup; onChanged: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FieldKind>("text");
  const [options, setOptions] = useState("");
  const [required, setRequired] = useState(false);
  const [pending, start] = useTransition();

  function add(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveField({
        projectId,
        name,
        kind,
        options: options
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean),
        requiredForDone: required,
      });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Field “${name.trim()}” added`);
      setName("");
      setOptions("");
      setRequired(false);
      onChanged();
    });
  }

  function toggleRequired(id: string, f: WorkflowSetup["fields"][number], value: boolean) {
    start(async () => {
      const res = await saveField({ id, projectId, name: f.name, kind: f.kind, options: f.options, requiredForDone: value });
      if (!res.ok) toast.error(res.error);
      onChanged();
    });
  }

  return (
    <div className="space-y-4">
      {data.fields.length ? (
        <ul className="divide-y rounded-lg border">
          {data.fields.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 font-medium break-words">{f.name}</span>
              <span className="text-xs text-muted-foreground">
                {KIND[f.kind]}
                {f.kind === "select" && `: ${f.options.join(", ")}`}
              </span>
              <label className="flex items-center gap-1.5 text-xs">
                <Checkbox checked={f.requiredForDone} disabled={pending} onCheckedChange={(v) => toggleRequired(f.id, f, v === true)} />
                Needed before Done
              </label>
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7 text-muted-foreground hover:text-destructive"
                aria-label={`Delete ${f.name}`}
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await deleteField(f.id);
                    if (!res.ok) toast.error(res.error);
                    else toast.success(`Field “${f.name}” deleted`);
                    onChanged();
                  })
                }
              >
                <Trash2Icon className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No custom fields yet. Add things like Customer, Component, Environment or Severity.</p>
      )}
      <form onSubmit={add} className="space-y-3 rounded-lg border bg-muted/30 p-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <div className="space-y-1.5">
            <Label htmlFor="wf-name">New field</Label>
            <Input id="wf-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Severity" maxLength={60} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wf-kind">Type</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as FieldKind)}>
              <SelectTrigger id="wf-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(KIND) as FieldKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {KIND[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {kind === "select" && (
          <div className="space-y-1.5">
            <Label htmlFor="wf-opts">Options</Label>
            <Input id="wf-opts" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Low, Medium, High, Critical" />
            <p className="text-xs text-muted-foreground">Separate with commas.</p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={required} onCheckedChange={(v) => setRequired(v === true)} />
            Needed before a task can be marked Done
          </label>
          <Button type="submit" size="sm" disabled={pending || !name.trim()}>
            {pending ? <Loader2Icon className="animate-spin" /> : <PlusIcon />} Add field
          </Button>
        </div>
      </form>
    </div>
  );
}

function WorkflowEditor({
  projectId,
  transitions,
  onChanged,
}: {
  projectId: string;
  transitions: WorkflowSetup["transitions"];
  onChanged: () => void;
}) {
  const [limited, setLimited] = useState(transitions !== null);
  const [pairs, setPairs] = useState(() => new Set((transitions ?? SUGGESTED).map((p) => `${p.from}>${p.to}`)));
  const [pending, start] = useTransition();

  function save() {
    const list = limited ? [...pairs].map((k) => ({ from: k.split(">")[0] as TaskStatus, to: k.split(">")[1] as TaskStatus })) : [];
    start(async () => {
      const res = await saveTransitions(projectId, list);
      if (!res.ok) return void toast.error(res.error);
      toast.success(limited ? "Workflow saved" : "Any move is allowed now");
      onChanged();
    });
  }

  return (
    <div className="space-y-4">
      <label className="flex items-start justify-between gap-4 rounded-lg border p-3">
        <span>
          <span className="block text-sm font-medium">Limit status moves</span>
          <span className="block text-xs text-muted-foreground">When off, a task can move from any status to any other.</span>
        </span>
        <Switch checked={limited} onCheckedChange={setLimited} aria-label="Limit status moves" />
      </label>
      {limited && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">Allowed moves: rows are the current status, columns the new status</caption>
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  From ↓ / To →
                </th>
                {STATUSES.map((s) => (
                  <th key={s} scope="col" className="px-3 py-2 text-center font-medium">
                    {NAME[s]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {STATUSES.map((from) => (
                <tr key={from}>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {NAME[from]}
                  </th>
                  {STATUSES.map((to) => {
                    const k = `${from}>${to}`;
                    return (
                      <td key={to} className="px-3 py-2 text-center">
                        {from === to ? (
                          <span className="text-muted-foreground/50" aria-label="Same status">
                            –
                          </span>
                        ) : (
                          <Checkbox
                            checked={pairs.has(k)}
                            aria-label={`Allow ${NAME[from]} to ${NAME[to]}`}
                            onCheckedChange={(v) =>
                              setPairs((p) => {
                                const n = new Set(p);
                                if (v === true) n.add(k);
                                else n.delete(k);
                                return n;
                              })
                            }
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Board columns keep working: each column counts as one of these four statuses. Moves that aren&apos;t allowed are refused with a message, on the board, in
        the task panel and through the API.
      </p>
      <div className="flex justify-end">
        <Button size="sm" onClick={save} disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />} Save workflow
        </Button>
      </div>
    </div>
  );
}
