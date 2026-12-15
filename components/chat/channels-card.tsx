"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { CircleAlertIcon, HashIcon, InfoIcon, MoreHorizontalIcon, PlusIcon, SendIcon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  CHANNEL_EVENTS,
  CHANNEL_KIND_LABEL,
  CHANNEL_KINDS,
  DEFAULT_CHANNEL_EVENTS,
  type ChannelEvent,
  type ChannelKind,
  type ChannelView,
} from "@/lib/chat/constants";
import { addChannel, deleteChannel, editChannel, setChannelActive, testChannel } from "@/app/actions/chat";
import { WebhookSteps } from "./setup-steps";

type Project = { id: string; key: string; name: string };
const WORKSPACE = "__workspace";

const EVENT_LABEL = Object.fromEntries(CHANNEL_EVENTS.map((e) => [e.id, e.label])) as Record<ChannelEvent, string>;

function when(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function ChannelsCard({ channels, projects }: { channels: ChannelView[]; projects: Project[] }) {
  const [editing, setEditing] = useState<ChannelView | "new" | null>(null);
  const [deleting, setDeleting] = useState<ChannelView | null>(null);
  const [busy, start] = useTransition();

  function test(c: ChannelView) {
    start(async () => {
      const r = await testChannel({ id: c.id });
      if (r.ok) toast.success(`Test message sent to ${c.name}`);
      else toast.error(r.error);
    });
  }
  function toggle(c: ChannelView, active: boolean) {
    start(async () => {
      const r = await setChannelActive({ id: c.id, active });
      if (r.ok) toast.success(active ? `${c.name} is on` : `${c.name} is paused`);
      else toast.error(r.error);
    });
  }
  function remove() {
    const c = deleting;
    if (!c) return;
    start(async () => {
      const r = await deleteChannel({ id: c.id });
      setDeleting(null);
      if (r.ok) toast.success(`${c.name} removed`);
      else toast.error(r.error);
    });
  }

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pt-6">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
            <HashIcon className="size-4 text-primary" aria-hidden />
            Channel posts
          </CardTitle>
          <CardDescription>Post task updates and daily summaries to Slack, Microsoft Teams or Google Chat channels.</CardDescription>
        </div>
        <Button size="sm" onClick={() => setEditing("new")}>
          <PlusIcon aria-hidden />
          Add channel
        </Button>
      </CardHeader>
      <CardContent className="py-6">
        {channels.length === 0 ? (
          <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-8 text-center text-sm text-muted-foreground">
            No channels yet. Add one to post updates where your team already talks.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {channels.map((c) => (
              <li key={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{c.name}</span>
                    <Badge variant="secondary">{CHANNEL_KIND_LABEL[c.kind]}</Badge>
                    <Badge variant="outline">{c.projectId ? (c.projectName ?? "Project") : "Whole workspace"}</Badge>
                    {!c.active && <Badge variant="outline">Paused</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">{c.events.map((e) => EVENT_LABEL[e]).join(" · ")}</p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{c.urlHost}</span>
                    {c.lastSentAt && <> · last sent {when(c.lastSentAt)}</>}
                  </p>
                  {c.lastError && (
                    <p className="flex items-start gap-1.5 text-xs text-destructive">
                      <CircleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
                      <span className="break-words">Last attempt failed: {c.lastError}</span>
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Switch
                    checked={c.active}
                    disabled={busy}
                    onCheckedChange={(v) => toggle(c, v)}
                    aria-label={c.active ? `Pause ${c.name}` : `Turn on ${c.name}`}
                  />
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => test(c)}>
                    <SendIcon aria-hidden />
                    Test
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" className="size-8" aria-label={`More actions for ${c.name}`}>
                        <MoreHorizontalIcon aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setEditing(c)}>Edit</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(c)}>
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
          <InfoIcon className="mt-px size-3.5 shrink-0" aria-hidden />
          Messages contain only task keys, titles, project names, status, people&apos;s names and a link. Notes and comment text are never
          posted. Personal tasks are never posted.
        </p>
      </CardContent>

      {editing && (
        <ChannelDialog
          key={editing === "new" ? "new" : editing.id}
          channel={editing === "new" ? null : editing}
          projects={projects}
          onClose={() => setEditing(null)}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Team Tracker stops posting to this channel and forgets its webhook URL. You can also remove the webhook in{" "}
              {deleting ? CHANNEL_KIND_LABEL[deleting.kind] : "the chat tool"}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={(e) => (e.preventDefault(), remove())}>
              Delete channel
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function ChannelDialog({ channel, projects, onClose }: { channel: ChannelView | null; projects: Project[]; onClose: () => void }) {
  const id = useId();
  const isNew = !channel;
  const [kind, setKind] = useState<ChannelKind>(channel?.kind ?? "slack");
  const [name, setName] = useState(channel?.name ?? "");
  const [url, setUrl] = useState("");
  const [scope, setScope] = useState<string>(channel?.projectId ?? WORKSPACE);
  const [events, setEvents] = useState<ChannelEvent[]>(channel?.events ?? DEFAULT_CHANNEL_EVENTS);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const needsPassword = isNew || url.trim() !== "";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const projectId = scope === WORKSPACE ? null : scope;
    start(async () => {
      const r = isNew
        ? await addChannel({ kind, name, url, projectId, events, password })
        : await editChannel({ id: channel.id, name, projectId, events, url: url.trim() || undefined, password: password || undefined });
      setPassword("");
      if (!r.ok) {
        setError(r.error);
        return;
      }
      toast.success(isNew ? "Channel added. Send a test message to check it." : "Channel saved");
      onClose();
    });
  }

  const toggleEvent = (ev: ChannelEvent, on: boolean) => setEvents((cur) => (on ? [...new Set([...cur, ev])] : cur.filter((x) => x !== ev)));

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-6">
          <DialogHeader>
            <DialogTitle>{isNew ? "Add a channel" : `Edit ${channel.name}`}</DialogTitle>
            <DialogDescription>
              {isNew ? "Paste an incoming-webhook URL from your chat tool." : "The webhook URL is hidden. Paste a new one only to replace it."}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="gap-5">
            {isNew && (
              <FieldSet>
                <FieldLegend variant="label">Chat tool</FieldLegend>
                <div role="radiogroup" aria-label="Chat tool" className="grid grid-cols-3 gap-2">
                  {CHANNEL_KINDS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={kind === k}
                      onClick={() => setKind(k)}
                      className={cn(
                        "rounded-lg border bg-card px-3 py-2.5 text-left text-sm font-medium transition-colors outline-none",
                        "hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                        kind === k && "border-primary bg-primary/5 ring-1 ring-primary hover:border-primary hover:bg-primary/5",
                      )}
                    >
                      {CHANNEL_KIND_LABEL[k]}
                    </button>
                  ))}
                </div>
              </FieldSet>
            )}
            {isNew && (
              <Alert>
                <InfoIcon aria-hidden />
                <AlertTitle>Get a webhook URL from {CHANNEL_KIND_LABEL[kind]}</AlertTitle>
                <AlertDescription>
                  <WebhookSteps kind={kind} />
                </AlertDescription>
              </Alert>
            )}
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder="#team-updates" maxLength={80} required />
              <FieldDescription className="text-xs">Only shown here, to tell channels apart.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-url`}>{isNew ? "Webhook URL" : "Replace webhook URL (optional)"}</FieldLabel>
              <Input
                id={`${id}-url`}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={isNew ? "https://…" : `Saved (${channel.urlHost}). Leave blank to keep it.`}
                autoComplete="off"
                spellCheck={false}
                maxLength={2000}
                className="font-mono text-xs"
                required={isNew}
              />
              <FieldDescription className="text-xs">Anyone with this URL can post to the channel, so it&apos;s stored encrypted and never shown again.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-scope`}>Which tasks</FieldLabel>
              <Select value={scope} onValueChange={setScope}>
                <SelectTrigger id={`${id}-scope`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={WORKSPACE}>Every project (whole workspace)</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} ({p.key})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {scope === WORKSPACE && (
                <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                  <TriangleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
                  Everyone in this channel will see task titles from every project, including projects they aren&apos;t a member of.
                </p>
              )}
            </Field>
            <FieldSet>
              <FieldLegend variant="label">What to post</FieldLegend>
              <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
                {CHANNEL_EVENTS.map((ev) => (
                  <label key={ev.id} className="flex items-center gap-2.5 text-sm">
                    <Checkbox checked={events.includes(ev.id)} onCheckedChange={(v) => toggleEvent(ev.id, v === true)} />
                    {ev.label}
                  </label>
                ))}
              </div>
              <FieldDescription className="text-xs">Summaries are posted once a day (UTC); the Friday report on Fridays.</FieldDescription>
            </FieldSet>
            {needsPassword && (
              <Field>
                <FieldLabel htmlFor={`${id}-pw`}>Your password</FieldLabel>
                <Input id={`${id}-pw`} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                <FieldDescription className="text-xs">For your security, confirm it&apos;s you before saving a webhook URL.</FieldDescription>
              </Field>
            )}
            {error && <FieldError className="whitespace-pre-line">{error}</FieldError>}
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !name.trim() || !events.length || (isNew && !url.trim()) || (needsPassword && !password)}>
              {pending ? "Saving…" : isNew ? "Add channel" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
