"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  EllipsisIcon,
  KeyRoundIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SendIcon,
  Trash2Icon,
  WebhookIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePasswordConfirm } from "@/components/integrations/password-confirm";
import {
  createWebhook,
  deleteWebhook,
  listWebhookDeliveries,
  redeliver,
  rollWebhookSecret,
  sendTestEvent,
  setWebhookActive,
  updateWebhook,
  type ApiAdminData,
  type DeliveryView,
  type TestResult,
} from "@/app/actions/webhooks";
import { WEBHOOK_EVENTS, AUTO_DISABLE_AFTER } from "@/lib/webhooks/events";
import type { HookView } from "@/lib/webhooks/store";
import { SecretReveal } from "./secret-reveal";
import { When } from "./format";

type Project = ApiAdminData["projects"][number];

const isDev = process.env.NODE_ENV === "development";

function outcome(r: TestResult, what: string) {
  if (!r.ok) return toast.error(r.error);
  if (r.delivered) toast.success(`${what} delivered (HTTP ${r.status})`);
  else toast.error(`${what} failed: ${r.error ?? `HTTP ${r.status}`}`);
}

export function WebhooksManager({ initial }: { initial: ApiAdminData }) {
  const [hooks, setHooks] = useState(initial.hooks);
  const [deliveries, setDeliveries] = useState(initial.deliveries);
  const [filter, setFilter] = useState<string>("all");
  const [editing, setEditing] = useState<HookView | "new" | null>(null);
  const [secret, setSecret] = useState<{ title: string; value: string } | null>(null);
  const [busy, start] = useTransition();
  const { confirm, dialog } = usePasswordConfirm();

  const refresh = (hookId = filter) =>
    start(async () => {
      const res = await listWebhookDeliveries(hookId === "all" ? undefined : hookId);
      if (Array.isArray(res)) setDeliveries(res);
      else toast.error(res.error);
    });

  const patchHook = (h: HookView) => setHooks((list) => list.map((x) => (x.id === h.id ? h : x)));

  function toggle(h: HookView, active: boolean) {
    start(async () => {
      const res = await setWebhookActive(h.id, active);
      if (!res.ok) return void toast.error(res.error);
      patchHook({ ...h, active, failureCount: active ? 0 : h.failureCount });
      toast.success(active ? "Webhook turned on" : "Webhook turned off");
    });
  }

  function test(h: HookView) {
    start(async () => {
      outcome(await sendTestEvent(h.id), "Test event");
      refresh();
    });
  }

  function roll(h: HookView) {
    confirm({
      title: `New signing secret for “${h.name}”?`,
      description: "The current secret stops working immediately. Update your receiver with the new one.",
      confirmLabel: "Roll secret",
      run: async (password) => {
        const res = await rollWebhookSecret(password, h.id);
        if (!res.ok) return { ok: false, error: res.error };
        setSecret({ title: "New signing secret", value: res.secret });
        return { ok: true };
      },
    });
  }

  function remove(h: HookView) {
    confirm({
      title: `Delete “${h.name}”?`,
      description: "Events stop being sent and its delivery history is removed.",
      confirmLabel: "Delete webhook",
      destructive: true,
      run: async (password) => {
        const res = await deleteWebhook(password, h.id);
        if (!res.ok) return { ok: false, error: res.error };
        setHooks((list) => list.filter((x) => x.id !== h.id));
        setDeliveries((list) => list.filter((d) => d.webhookId !== h.id));
        toast.success("Webhook deleted");
        return { ok: true };
      },
    });
  }

  function save(values: FormValues, h: HookView | null) {
    setEditing(null);
    confirm({
      title: h ? "Save webhook changes" : "Create webhook",
      description: h ? `Changes to “${values.name}” apply to the next event.` : `Events will be sent to ${values.url}.`,
      confirmLabel: h ? "Save" : "Create webhook",
      run: async (password) => {
        if (h) {
          const res = await updateWebhook(password, h.id, values);
          if (!res.ok) return { ok: false, error: res.error, keepOpen: res.code === "password" };
          patchHook(res.hook);
          toast.success("Webhook saved");
          return { ok: true };
        }
        const res = await createWebhook(password, values);
        if (!res.ok) return { ok: false, error: res.error };
        setHooks((list) => [res.hook, ...list]);
        setSecret({ title: "Signing secret", value: res.secret });
        return { ok: true };
      },
    });
  }

  return (
    <div className="grid gap-6">
      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-5 sm:px-6">
          <div className="space-y-1">
            <CardTitle>Webhooks</CardTitle>
            <CardDescription>
              Send signed events to your own tools when tasks, comments and projects change.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setEditing("new")}>
            <PlusIcon /> Add webhook
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {hooks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <WebhookIcon className="size-5 text-muted-foreground" aria-hidden />
              <p className="text-sm font-medium">No webhooks yet</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                Add one to push events to a URL you control. Every request is signed so you can verify it came from here.
              </p>
            </div>
          ) : (
            <ul className="divide-y" aria-label="Webhooks">
              {hooks.map((h) => (
                <li key={h.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-4 sm:px-6">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium">{h.name}</span>
                      {h.active ? (
                        <Badge variant="secondary">On</Badge>
                      ) : h.failureCount >= AUTO_DISABLE_AFTER ? (
                        <Badge variant="destructive">Turned off after failures</Badge>
                      ) : (
                        <Badge variant="outline">Off</Badge>
                      )}
                      {h.includeContent && <Badge variant="outline">Includes content</Badge>}
                    </div>
                    <p className="truncate font-mono text-xs text-muted-foreground" title={h.urlDisplay}>
                      {h.urlDisplay}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {h.events.length === WEBHOOK_EVENTS.length ? "All events" : h.events.join(", ")} ·{" "}
                      {h.projectId ? (initial.projects.find((p) => p.id === h.projectId)?.name ?? "One project") : "All projects"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {h.lastDeliveryAt ? (
                        <>
                          Last delivery <When iso={h.lastDeliveryAt} time />
                          {h.lastStatus ? ` · HTTP ${h.lastStatus}` : " · no response"}
                        </>
                      ) : (
                        "No deliveries yet"
                      )}
                      {h.failureCount > 0 && (
                        <span className="text-destructive">
                          {" "}
                          · {h.failureCount} failed in a row
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={h.active}
                      onCheckedChange={(v) => toggle(h, v)}
                      disabled={busy}
                      aria-label={`${h.name}: ${h.active ? "turn off" : "turn on"}`}
                    />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${h.name}`}>
                          <EllipsisIcon />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => test(h)}>
                          <SendIcon /> Send test event
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setEditing(h)}>
                          <PencilIcon /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => roll(h)}>
                          <KeyRoundIcon /> Roll secret
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => remove(h)}>
                          <Trash2Icon /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-5 sm:px-6">
          <div className="space-y-1">
            <CardTitle>Recent deliveries</CardTitle>
            <CardDescription>
              Failed deliveries are retried after 1 min, 5 min, 30 min, 2 h and 12 h. Kept for 30 days.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={filter}
              onValueChange={(v) => {
                setFilter(v);
                refresh(v);
              }}
            >
              <SelectTrigger size="sm" className="w-44" aria-label="Show deliveries for">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All webhooks</SelectItem>
                {hooks.map((h) => (
                  <SelectItem key={h.id} value={h.id}>
                    {h.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" size="icon-sm" onClick={() => refresh()} disabled={busy} aria-label="Refresh deliveries">
              <RefreshCwIcon className={busy ? "animate-spin" : undefined} />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {deliveries.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-muted-foreground">No deliveries yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4 sm:pl-6">Event</TableHead>
                  <TableHead>Webhook</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Response</TableHead>
                  <TableHead>When</TableHead>
                  <TableHead className="pr-4 text-right sm:pr-6">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deliveries.map((d) => (
                  <DeliveryRow key={d.id} d={d} onDone={() => refresh()} />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <HookDialog
        hook={editing === "new" ? null : editing}
        open={editing !== null}
        projects={initial.projects}
        onClose={() => setEditing(null)}
        onSubmit={save}
      />

      <Dialog open={!!secret} onOpenChange={(o) => !o && setSecret(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{secret?.title}</DialogTitle>
            <DialogDescription>
              Use it to check the <span className="font-mono">X-TeamTracker-Signature</span> header of every request.
            </DialogDescription>
          </DialogHeader>
          {secret && <SecretReveal value={secret.value} label="Signing secret" />}
          <DialogFooter>
            <Button onClick={() => setSecret(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dialog}
    </div>
  );
}

function DeliveryRow({ d, onDone }: { d: DeliveryView; onDone: () => void }) {
  const [pending, start] = useTransition();
  return (
    <TableRow>
      <TableCell className="pl-4 font-mono text-xs sm:pl-6">{d.event}</TableCell>
      <TableCell className="max-w-40 truncate">{d.webhookName}</TableCell>
      <TableCell>
        {d.status === "delivered" ? (
          <Badge variant="secondary">Delivered</Badge>
        ) : d.status === "failed" ? (
          <Badge variant="destructive">Failed</Badge>
        ) : (
          <Badge variant="outline">{d.attempts ? "Retrying" : "Pending"}</Badge>
        )}
        {d.attempts > 1 && <span className="ml-1.5 text-xs text-muted-foreground">{d.attempts} tries</span>}
      </TableCell>
      <TableCell className="max-w-56 truncate text-xs text-muted-foreground" title={d.error ?? undefined}>
        {d.responseStatus ? `HTTP ${d.responseStatus}` : (d.error ?? "–")}
        {d.status === "pending" && d.nextAttemptAt && d.attempts > 0 && (
          <>
            {" "}
            · next <When iso={d.nextAttemptAt} time />
          </>
        )}
      </TableCell>
      <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
        <When iso={d.createdAt} time />
      </TableCell>
      <TableCell className="pr-4 text-right sm:pr-6">
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              outcome(await redeliver(d.id), "Redelivery");
              onDone();
            })
          }
        >
          {pending ? "Sending…" : "Redeliver"}
        </Button>
      </TableCell>
    </TableRow>
  );
}

type FormValues = { name: string; url: string; events: string[]; projectId: string | null; includeContent: boolean };

function HookDialog({
  hook,
  open,
  projects,
  onClose,
  onSubmit,
}: {
  hook: HookView | null;
  open: boolean;
  projects: Project[];
  onClose: () => void;
  onSubmit: (values: FormValues, hook: HookView | null) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        {open && <HookForm key={hook?.id ?? "new"} hook={hook} projects={projects} onClose={onClose} onSubmit={onSubmit} />}
      </DialogContent>
    </Dialog>
  );
}

function HookForm({
  hook,
  projects,
  onClose,
  onSubmit,
}: {
  hook: HookView | null;
  projects: Project[];
  onClose: () => void;
  onSubmit: (values: FormValues, hook: HookView | null) => void;
}) {
  const [name, setName] = useState(hook?.name ?? "");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(hook?.events ?? ["task.created", "task.updated"]);
  const [projectId, setProjectId] = useState<string>(hook?.projectId ?? "all");
  const [includeContent, setIncludeContent] = useState(hook?.includeContent ?? false);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Give the webhook a name.");
    if (!hook && !url.trim()) return setError("Enter the URL to send events to.");
    if (!events.length) return setError("Pick at least one event.");
    onSubmit({ name, url, events, projectId: projectId === "all" ? null : projectId, includeContent }, hook);
  }

  return (
    <form onSubmit={submit} className="grid gap-6">
      <DialogHeader>
        <DialogTitle>{hook ? "Edit webhook" : "Add webhook"}</DialogTitle>
        <DialogDescription>Team Tracker sends a signed POST request with a JSON body for each event you pick.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="hook-name">Name</FieldLabel>
          <Input id="hook-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus />
        </Field>
        <Field>
          <FieldLabel htmlFor="hook-url">Payload URL</FieldLabel>
          <Input
            id="hook-url"
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={hook ? hook.urlDisplay : "https://example.com/hooks/team-tracker"}
            maxLength={2000}
            required={!hook}
            spellCheck={false}
            autoComplete="off"
          />
          <FieldDescription className="text-xs">
            {hook ? "Leave empty to keep the current URL. " : ""}Must use https://
            {isDev ? " (http://localhost is allowed in development)" : ""}.
          </FieldDescription>
        </Field>
        <FieldSet>
          <FieldLegend variant="label">Events</FieldLegend>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {WEBHOOK_EVENTS.map((ev) => (
              <Field key={ev.id} orientation="horizontal">
                <Checkbox
                  id={`hook-ev-${ev.id}`}
                  checked={events.includes(ev.id)}
                  onCheckedChange={(v) =>
                    setEvents((list) => (v === true ? [...list, ev.id] : list.filter((x) => x !== ev.id)))
                  }
                />
                <FieldContent>
                  <FieldLabel htmlFor={`hook-ev-${ev.id}`} className="font-normal">
                    {ev.label}
                  </FieldLabel>
                  <FieldDescription className="font-mono text-[11px]">{ev.id}</FieldDescription>
                </FieldContent>
              </Field>
            ))}
          </div>
        </FieldSet>
        <Field>
          <FieldLabel htmlFor="hook-project">Projects</FieldLabel>
          <Select value={projectId} onValueChange={setProjectId}>
            <SelectTrigger id="hook-project" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All projects</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} ({p.key})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription className="text-xs">Personal tasks (without a project) are never sent.</FieldDescription>
        </Field>
        <Field orientation="horizontal">
          <Checkbox id="hook-content" checked={includeContent} onCheckedChange={(v) => setIncludeContent(v === true)} />
          <FieldContent>
            <FieldLabel htmlFor="hook-content">Include content</FieldLabel>
            <FieldDescription className="text-xs">
              Also send task notes and comment text. Off by default: events then carry only the key, title, status, people and dates.
            </FieldDescription>
          </FieldContent>
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">{hook ? "Save" : "Add webhook"}</Button>
      </DialogFooter>
    </form>
  );
}
