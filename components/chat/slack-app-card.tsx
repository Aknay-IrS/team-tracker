"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, MessageSquareIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SettingsFooter } from "@/components/settings/settings-section";
import { usePasswordConfirm } from "@/components/integrations/password-confirm";
import { removeSlackApp, saveSlackApp, testSlackApp } from "@/app/actions/chat";
import type { SlackView } from "@/lib/chat/slack";

const code = "rounded-[4px] bg-muted px-1 text-[11px]";

export function SlackAppCard({ view }: { view: SlackView }) {
  const id = useId();
  const { confirm, dialog } = usePasswordConfirm();
  const [token, setToken] = useState("");
  const [enabled, setEnabled] = useState(view.configured ? view.enabled : true);
  const [apiBase, setApiBase] = useState(view.apiBase ?? "");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, startTest] = useTransition();
  const dirty = token !== "" || enabled !== view.enabled || (view.devOverride && apiBase !== (view.apiBase ?? ""));

  function save(e: React.FormEvent) {
    e.preventDefault();
    confirm({
      title: "Save Slack app",
      description: enabled
        ? "Team Tracker will message people on Slack (found by their email address) when they turn on chat messages."
        : "The token is saved but no personal messages are sent until you switch the app on.",
      confirmLabel: "Save",
      run: async (password) => {
        const r = await saveSlackApp({ token: token || undefined, enabled, apiBase: view.devOverride ? apiBase : undefined, password });
        if (!r.ok) return { ok: false, error: r.error };
        setToken("");
        toast.success(`Slack connected to ${r.teamName}`);
        return { ok: true };
      },
    });
  }

  function test() {
    setResult(null);
    startTest(async () => {
      const r = await testSlackApp();
      setResult(r.ok ? { ok: true, text: `Connected to ${r.teamName} as ${r.botName}. ${r.dm}` } : { ok: false, text: r.error });
    });
  }

  function remove() {
    confirm({
      title: "Remove Slack app",
      description: "Personal Slack messages stop and the saved token and Slack user links are deleted. Channel posts are not affected.",
      confirmLabel: "Remove",
      destructive: true,
      run: async (password) => {
        const r = await removeSlackApp({ password });
        if (!r.ok) return { ok: false, error: r.error };
        setResult(null);
        toast.success("Slack app removed");
        return { ok: true };
      },
    });
  }

  return (
    <Card className="gap-0 py-0">
      <form onSubmit={save} aria-label="Slack app" className="contents">
        <CardHeader className="pt-6">
          <CardTitle className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
            <MessageSquareIcon className="size-4 text-primary" aria-hidden />
            Slack personal messages
            {view.configured && (view.enabled ? <Badge variant="secondary">On · {view.teamName}</Badge> : <Badge variant="outline">Off</Badge>)}
          </CardTitle>
          <CardDescription>Send mentions, assignments and reminders to people as Slack direct messages from your own Slack app.</CardDescription>
        </CardHeader>
        <CardContent className="py-6">
          <FieldGroup className="gap-6">
            <Alert>
              <InfoIcon aria-hidden />
              <AlertTitle>Create the Slack app (about 5 minutes)</AlertTitle>
              <AlertDescription>
                <ol className="list-decimal space-y-1.5 pl-4">
                  <li>
                    Go to <strong>api.slack.com/apps</strong> → <strong>Create New App</strong> → <strong>From scratch</strong>. Name it (e.g.
                    &ldquo;Team Tracker&rdquo;) and pick your workspace.
                  </li>
                  <li>
                    <strong>OAuth &amp; Permissions → Bot Token Scopes</strong>: add <code className={code}>chat:write</code>,{" "}
                    <code className={code}>users:read</code>, <code className={code}>users:read.email</code> and{" "}
                    <code className={code}>im:write</code>.
                  </li>
                  <li>
                    <strong>Install to Workspace</strong> and allow it.
                  </li>
                  <li>
                    Copy the <strong>Bot User OAuth Token</strong> (starts with <code className={code}>xoxb-</code>) and paste it below.
                  </li>
                </ol>
                <p className="mt-2">People are matched by email address, so their Slack email must be the same as their Team Tracker email.</p>
              </AlertDescription>
            </Alert>
            <Field>
              <FieldLabel htmlFor={`${id}-token`}>Bot User OAuth Token</FieldLabel>
              <Input
                id={`${id}-token`}
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={view.configured ? `•••• ${view.tokenHint ?? ""} (saved, leave blank to keep)` : "xoxb-…"}
                autoComplete="new-password"
                spellCheck={false}
                maxLength={300}
                className="font-mono text-xs"
              />
            </Field>
            <Field orientation="horizontal" className="items-center justify-between">
              <div>
                <FieldLabel htmlFor={`${id}-on`}>Send personal messages</FieldLabel>
                <FieldDescription className="text-xs">Each person can still turn chat messages off in their own settings.</FieldDescription>
              </div>
              <Switch id={`${id}-on`} checked={enabled} onCheckedChange={setEnabled} />
            </Field>
            {view.devOverride && (
              <Field>
                <FieldLabel htmlFor={`${id}-base`}>Slack API override (development only)</FieldLabel>
                <Input
                  id={`${id}-base`}
                  value={apiBase}
                  onChange={(e) => setApiBase(e.target.value)}
                  placeholder="http://localhost:4010/api"
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono text-xs"
                />
                <FieldDescription className="text-xs">For a local mock server. Ignored and hidden in production.</FieldDescription>
              </Field>
            )}
            {view.status.lastError && (
              <p className="flex items-start gap-1.5 text-xs text-destructive">
                <CircleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
                Last problem{view.status.lastErrorAt ? ` (${new Date(view.status.lastErrorAt).toLocaleString()})` : ""}: {view.status.lastError}
              </p>
            )}
            {result && (
              <p className={result.ok ? "flex items-start gap-1.5 text-sm text-emerald-700 dark:text-emerald-300" : "flex items-start gap-1.5 text-sm text-destructive"} role="status">
                {result.ok ? <CircleCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />}
                {result.text}
              </p>
            )}
          </FieldGroup>
        </CardContent>
        <SettingsFooter hint="Saving checks the token with Slack and asks for your password.">
          {view.configured && (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={remove}>
                Remove
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={test} disabled={testing}>
                {testing ? "Testing…" : "Test"}
              </Button>
            </>
          )}
          <Button type="submit" size="sm" disabled={!dirty || (!view.configured && !token)}>
            Save
          </Button>
        </SettingsFooter>
      </form>
      {dialog}
    </Card>
  );
}
