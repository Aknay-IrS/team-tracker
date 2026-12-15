"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { SendIcon, UnplugIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SettingsFooter } from "@/components/settings/settings-section";
import { usePasswordConfirm } from "@/components/integrations/password-confirm";
import { disconnectGchatApp, saveGchatApp, sendGchatTest, type GchatAppInput } from "@/app/actions/chat-apps";
import type { GchatAppView, GchatAudienceMode } from "@/lib/chat/gchat/config";
import { CopyField, DeliveryStatus, ResultNote, SetupSteps, StatusBadge } from "../teams/app-card-parts";

type Input = Required<GchatAppInput>;

const initialInput = (v: GchatAppView): Input => ({
  enabled: v.enabled,
  serviceAccountJson: "",
  projectNumber: v.projectNumber,
  audienceMode: v.audienceMode,
  allowedDomains: v.allowedDomains,
  devBaseUrl: v.devBaseUrl,
});

const STEPS: React.ReactNode[] = [
  <>
    In the Google Cloud console, pick or create a project and enable the <strong>Google Chat API</strong>.
  </>,
  <>
    <strong>IAM &amp; Admin → Service accounts → Create service account</strong> (no roles needed). Open it, then{" "}
    <strong>Keys → Add key → JSON</strong>. Keep the downloaded file safe.
  </>,
  <>
    In <strong>Google Chat API → Configuration</strong>: enter an app name, avatar URL and description; under{" "}
    <strong>Functionality</strong> tick <strong>Receive 1:1 messages</strong>; under <strong>Connection settings</strong>{" "}
    choose <strong>HTTP endpoint URL</strong> and paste the URL above.
  </>,
  <>
    Under <strong>Visibility</strong>, make the app available to people (or groups) in your domain. Save.
  </>,
  <>
    Paste the key file and the <strong>project number</strong> (Cloud console → project settings) below, switch it on and
    save.
  </>,
  <>Each person finds the app in Google Chat (New chat → Apps) and sends it any message to connect.</>,
];

export function GchatAppForm({ view: initial }: { view: GchatAppView }) {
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
  const f = (n: string) => `gchat-app-${n}`;
  const configured = view.hasKey || !!view.projectNumber;

  function onSaved(v: GchatAppView) {
    setView(v);
    setInput(initialInput(v));
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    confirm({
      title: "Save Google Chat app",
      description: input.enabled
        ? "People who message the app in Google Chat will get personal notifications there."
        : "Personal Google Chat messages will stop until you switch the app back on.",
      confirmLabel: "Save",
      run: async (password) => {
        const r = await saveGchatApp({ config: input, password });
        if (!r.ok) return { ok: false, error: r.error };
        toast.success("Google Chat app saved");
        onSaved(r.view);
        return { ok: true };
      },
    });
  }

  function disconnect() {
    confirm({
      title: "Disconnect Google Chat",
      description: (
        <p>
          This deletes the app&apos;s settings and key, and forgets everyone&apos;s Google Chat connection ({view.linkedUsers}{" "}
          {view.linkedUsers === 1 ? "person" : "people"}). Delete the key in Google Cloud too.
        </p>
      ),
      confirmLabel: "Disconnect",
      destructive: true,
      run: async (password) => {
        const r = await disconnectGchatApp({ password });
        if (!r.ok) return { ok: false, error: r.error };
        toast.success("Google Chat disconnected");
        onSaved(r.view);
        setResult(null);
        return { ok: true };
      },
    });
  }

  function test() {
    setResult(null);
    startTest(async () => {
      const r = await sendGchatTest();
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
            <FieldLabel htmlFor={f("endpoint")}>HTTP endpoint URL</FieldLabel>
            <CopyField id={f("endpoint")} value={view.endpoint} />
            <FieldDescription className="text-xs">Paste this into the Google Chat API configuration.</FieldDescription>
          </Field>

          <SetupSteps steps={STEPS} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={f("key")}>Service-account key (JSON)</FieldLabel>
              <Textarea
                id={f("key")}
                value={input.serviceAccountJson}
                onChange={(e) => set({ serviceAccountJson: e.target.value })}
                placeholder={
                  view.hasKey
                    ? `Saved for ${view.serviceAccountEmail}. Leave blank to keep it, or paste a new key file.`
                    : '{ "type": "service_account", … }'
                }
                autoComplete="off"
                spellCheck={false}
                maxLength={20000}
                rows={4}
                className="font-mono text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={f("audience")}>Authentication audience</FieldLabel>
              <Select value={input.audienceMode} onValueChange={(v) => set({ audienceMode: v as GchatAudienceMode })}>
                <SelectTrigger id={f("audience")} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="project">Project number</SelectItem>
                  <SelectItem value="url">HTTP endpoint URL</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription className="text-xs">Match the setting in the Chat API connection settings.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={f("project")}>Project number</FieldLabel>
              <Input
                id={f("project")}
                value={input.projectNumber}
                onChange={(e) => set({ projectNumber: e.target.value })}
                placeholder="123456789012"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                maxLength={30}
                className="font-mono text-xs"
              />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={f("domains")}>Allowed email domains (optional)</FieldLabel>
              <Input
                id={f("domains")}
                value={input.allowedDomains}
                onChange={(e) => set({ allowedDomains: e.target.value })}
                placeholder="yourcompany.com"
                autoComplete="off"
                spellCheck={false}
                maxLength={2000}
              />
              <FieldDescription className="text-xs">
                Recommended. Only people with these email domains are connected, even if someone outside your organisation
                finds the app.
              </FieldDescription>
            </Field>
            {view.devOverrideAllowed && (
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor={f("dev")}>Test server override (development only)</FieldLabel>
                <Input
                  id={f("dev")}
                  value={input.devBaseUrl}
                  onChange={(e) => set({ devBaseUrl: e.target.value })}
                  placeholder="Leave blank. For testing against a local mock of Google's servers."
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
        <SettingsFooter hint={dirty ? "You have unsaved changes." : "The key is stored encrypted and never shown again."}>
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
