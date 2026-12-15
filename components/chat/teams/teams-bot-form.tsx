"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { DownloadIcon, SendIcon, UnplugIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SettingsFooter } from "@/components/settings/settings-section";
import { usePasswordConfirm } from "@/components/integrations/password-confirm";
import { disconnectTeamsBot, saveTeamsBot, sendTeamsTest, type TeamsBotInput } from "@/app/actions/chat-apps";
import type { TeamsBotView } from "@/lib/chat/teams/config";
import { CopyField, DeliveryStatus, ResultNote, SetupSteps, StatusBadge } from "./app-card-parts";

type Input = Required<TeamsBotInput>;

const initialInput = (v: TeamsBotView): Input => ({
  enabled: v.enabled,
  appId: v.appId,
  tenantId: v.tenantId,
  clientSecret: "",
  devBaseUrl: v.devBaseUrl,
});

const STEPS: React.ReactNode[] = [
  <>
    In the Azure portal, create an <strong>Azure Bot</strong>. Choose type of app <strong>Single Tenant</strong> and let it
    create a new Microsoft App ID (or use an existing app registration).
  </>,
  <>
    In the bot&apos;s <strong>Configuration</strong>, set <strong>Messaging endpoint</strong> to the URL above. Copy the{" "}
    <strong>Microsoft App ID</strong> and <strong>App Tenant ID</strong>.
  </>,
  <>
    Next to the App ID, choose <strong>Manage Password</strong> → <strong>New client secret</strong>, and copy the
    secret&apos;s <em>Value</em> (shown once). Note when it expires.
  </>,
  <>
    Under <strong>Channels</strong>, add <strong>Microsoft Teams</strong>.
  </>,
  <>Paste the three values below, switch it on and save.</>,
  <>
    Download the <strong>Teams app package</strong>. In the Teams admin center, go to <strong>Teams apps → Manage apps →
    Upload new app</strong>, then install it for people with a <strong>setup policy</strong> (or let them add it themselves).
  </>,
  <>Each person opens the app in Teams once (or sends it any message) to connect. Their Teams email must match their account here.</>,
];

export function TeamsBotForm({ view: initial }: { view: TeamsBotView }) {
  const [view, setView] = useState(initial);
  const [input, setInput] = useState<Input>(() => initialInput(initial));
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, startTest] = useTransition();
  const { confirm, dialog } = usePasswordConfirm();
  const set = (patch: Partial<Input>) => {
    setInput((i) => ({ ...i, ...patch }));
    setResult(null);
  };
  const dirty = JSON.stringify(input) !== JSON.stringify(initialInput(view));
  const f = (n: string) => `teams-bot-${n}`;
  const configured = !!view.appId || view.hasSecret;

  function onSaved(v: TeamsBotView) {
    setView(v);
    setInput(initialInput(v));
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    confirm({
      title: "Save Microsoft Teams bot",
      description: input.enabled
        ? "People who connect in Teams will get personal notifications there."
        : "Personal Teams messages will stop until you switch the bot back on.",
      confirmLabel: "Save",
      run: async (password) => {
        const r = await saveTeamsBot({ config: input, password });
        if (!r.ok) return { ok: false, error: r.error };
        toast.success("Teams bot saved");
        onSaved(r.view);
        return { ok: true };
      },
    });
  }

  function disconnect() {
    confirm({
      title: "Disconnect Microsoft Teams",
      description: (
        <p>
          This deletes the bot&apos;s settings and forgets everyone&apos;s Teams connection ({view.linkedUsers}{" "}
          {view.linkedUsers === 1 ? "person" : "people"}). Remove the app in the Teams admin center too.
        </p>
      ),
      confirmLabel: "Disconnect",
      destructive: true,
      run: async (password) => {
        const r = await disconnectTeamsBot({ password });
        if (!r.ok) return { ok: false, error: r.error };
        toast.success("Teams disconnected");
        onSaved(r.view);
        setResult(null);
        return { ok: true };
      },
    });
  }

  function test() {
    setResult(null);
    startTest(async () => {
      const r = await sendTeamsTest();
      setResult(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
    });
  }

  return (
    <>
    <form onSubmit={save} className="contents">
      <div className="grid gap-5 px-6 pb-6">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge active={view.active} />
          <label htmlFor={f("enabled")} className="ml-auto flex items-center gap-2 text-sm">
            Enabled
            <Switch id={f("enabled")} checked={input.enabled} onCheckedChange={(v) => set({ enabled: v })} />
          </label>
        </div>

        <Field>
          <FieldLabel htmlFor={f("endpoint")}>Messaging endpoint</FieldLabel>
          <CopyField id={f("endpoint")} value={view.endpoint} />
          <FieldDescription className="text-xs">Paste this into the Azure Bot&apos;s configuration.</FieldDescription>
        </Field>

        <SetupSteps steps={STEPS} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={f("app")}>Microsoft App ID</FieldLabel>
            <Input
              id={f("app")}
              value={input.appId}
              onChange={(e) => set({ appId: e.target.value })}
              placeholder="00000000-0000-0000-0000-000000000000"
              autoComplete="off"
              spellCheck={false}
              maxLength={100}
              className="font-mono text-xs"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={f("tenant")}>Tenant ID</FieldLabel>
            <Input
              id={f("tenant")}
              value={input.tenantId}
              onChange={(e) => set({ tenantId: e.target.value })}
              placeholder="00000000-0000-0000-0000-000000000000"
              autoComplete="off"
              spellCheck={false}
              maxLength={100}
              className="font-mono text-xs"
            />
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor={f("secret")}>Client secret</FieldLabel>
            <Input
              id={f("secret")}
              type="password"
              value={input.clientSecret}
              onChange={(e) => set({ clientSecret: e.target.value })}
              placeholder={view.hasSecret ? "•••••••• (saved, leave blank to keep)" : "Secret value"}
              autoComplete="new-password"
              maxLength={500}
            />
          </Field>
          {view.devOverrideAllowed && (
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={f("dev")}>Test server override (development only)</FieldLabel>
              <Input
                id={f("dev")}
                value={input.devBaseUrl}
                onChange={(e) => set({ devBaseUrl: e.target.value })}
                placeholder="Leave blank. For testing against a local mock of Microsoft's servers."
                autoComplete="off"
                spellCheck={false}
                maxLength={300}
                className="font-mono text-xs"
              />
            </Field>
          )}
        </div>

        {configured && (
          <DeliveryStatus
            linkedUsers={view.linkedUsers}
            lastSentAt={view.lastSentAt}
            lastError={view.lastError}
            lastErrorAt={view.lastErrorAt}
          />
        )}

        <div className="flex flex-wrap gap-2">
          {view.appId ? (
            <Button asChild variant="outline" size="sm">
              <a href="/api/chat/teams/manifest" download>
                <DownloadIcon data-icon="inline-start" />
                Download Teams app package
              </a>
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" disabled>
              <DownloadIcon data-icon="inline-start" />
              Download Teams app package
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={test} disabled={!view.active || testing || dirty}>
            <SendIcon data-icon="inline-start" />
            {testing ? "Sending…" : "Send me a test message"}
          </Button>
          {configured && (
            <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={disconnect}>
              <UnplugIcon data-icon="inline-start" />
              Disconnect
            </Button>
          )}
        </div>
        <ResultNote result={result} />
      </div>
      <SettingsFooter hint={dirty ? "You have unsaved changes." : "The client secret is stored encrypted and never shown again."}>
        <Button type="button" variant="ghost" size="sm" disabled={!dirty} onClick={() => set(initialInput(view))}>
          Reset
        </Button>
        <Button type="submit" size="sm" disabled={!dirty}>
          Save
        </Button>
      </SettingsFooter>
    </form>
    {dialog}
    </>
  );
}
