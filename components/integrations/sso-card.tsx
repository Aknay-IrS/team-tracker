"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckIcon, CopyIcon, KeyRoundIcon, ShieldCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SettingsFooter } from "@/components/settings/settings-section";
import { SsoLogo } from "@/components/auth/sso-logos";
import { cn } from "@/lib/utils";
import { checkSsoProvider, saveSsoSettings } from "@/app/actions/sso";
import { ssoLabel, type SsoProviderId, type SsoProviderInput, type SsoProviderView, type SsoView } from "@/lib/sso/types";
import { usePasswordConfirm } from "./password-confirm";

const initialInput = (v: SsoProviderView): SsoProviderInput => ({
  enabled: v.enabled,
  clientId: v.clientId,
  clientSecret: "",
  tenantId: v.tenantId,
  allowedDomains: v.allowedDomains,
  devIssuer: v.devIssuer,
});

const STEPS: Record<SsoProviderId, React.ReactNode[]> = {
  google: [
    <>
      In Google Cloud Console, open <strong>APIs &amp; Services → OAuth consent screen</strong>. If you use Google Workspace,
      choose <strong>Internal</strong> so only your organisation can use it.
    </>,
    <>
      Go to <strong>Credentials → Create credentials → OAuth client ID</strong> and pick <strong>Web application</strong>.
    </>,
    <>
      Under <strong>Authorised redirect URIs</strong>, add the redirect URI shown above.
    </>,
    <>Copy the <strong>Client ID</strong> and <strong>Client secret</strong> into the fields below.</>,
  ],
  microsoft: [
    <>
      In the Microsoft Entra admin center, open <strong>App registrations → New registration</strong>. Choose
      <strong> single tenant</strong>, and add a <strong>Web</strong> redirect URI: the one shown above.
    </>,
    <>
      From the overview page, copy the <strong>Application (client) ID</strong> and <strong>Directory (tenant) ID</strong>.
    </>,
    <>
      <strong>Certificates &amp; secrets → New client secret</strong>. Copy the secret&apos;s <em>Value</em> (shown once) and
      note when it expires.
    </>,
    <>List your company&apos;s email domains below. Only addresses in those domains can sign in.</>,
  ],
};

export function SsoCard({ view }: { view: SsoView }) {
  const [current, setCurrent] = useState(view);
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="pt-6">
        <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
          <KeyRoundIcon className="size-4 text-primary" aria-hidden />
          Single sign-on
        </CardTitle>
        <CardDescription>
          Let people who already have a verified account sign in with their company Google or Microsoft account. It never
          creates accounts, and disabled or unverified accounts still can&apos;t sign in.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 pt-6 pb-6">
        {(["google", "microsoft"] as const).map((id) => (
          <ProviderSection
            key={`${id}-${current.updatedAt ?? ""}`}
            view={current.providers[id]}
            devOverrideAllowed={current.devOverrideAllowed}
            onSaved={setCurrent}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function CopyField({ id, value }: { id: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2">
      <Input id={id} value={value} readOnly className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 shrink-0"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            toast.error("Couldn't copy. Select the text and copy it instead.");
          }
        }}
      >
        {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

function ProviderSection({
  view,
  devOverrideAllowed,
  onSaved,
}: {
  view: SsoProviderView;
  devOverrideAllowed: boolean;
  onSaved: (v: SsoView) => void;
}) {
  const id = view.id;
  const label = ssoLabel(id);
  const { confirm, dialog } = usePasswordConfirm();
  const [input, setInput] = useState<SsoProviderInput>(() => initialInput(view));
  const [checking, startCheck] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<SsoProviderInput>) => {
    setInput((i) => ({ ...i, ...patch }));
    setResult(null);
  };
  const dirty = JSON.stringify(input) !== JSON.stringify(initialInput(view));
  const f = (name: string) => `sso-${id}-${name}`;

  function check() {
    setResult(null);
    startCheck(async () => {
      const r = await checkSsoProvider({ provider: id, config: input });
      setResult(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    confirm({
      title: `Save ${label} sign-in`,
      description: input.enabled
        ? `People with a verified account can sign in with ${label}. Accounts are matched by email address.`
        : `“Continue with ${label}” will no longer be shown on the sign-in page.`,
      confirmLabel: "Save",
      run: async (password) => {
        const r = await saveSsoSettings({ provider: id, config: input, password });
        if (!r.ok) return { ok: false, error: r.error };
        toast.success(`${label} sign-in saved`);
        onSaved(r.view);
        return { ok: true };
      },
    });
  }

  const status = view.active
    ? { tone: "ok", text: view.source === "env" ? "On (from environment)" : "On" }
    : { tone: "muted", text: "Off" };

  return (
    <section aria-labelledby={f("title")} className="overflow-hidden rounded-lg border">
      <form onSubmit={save} className="contents">
        <div className="grid gap-5 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <SsoLogo id={id} className="size-5" />
            <h3 id={f("title")} className="text-sm font-semibold">
              {id === "google" ? "Google" : "Microsoft (Entra ID / Microsoft 365)"}
            </h3>
            <span
              className={cn(
                "rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium",
                status.tone === "ok" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
              )}
            >
              {status.text}
            </span>
            <label htmlFor={f("enabled")} className="ml-auto flex items-center gap-2 text-sm">
              Enabled
              <Switch id={f("enabled")} checked={input.enabled} onCheckedChange={(v) => set({ enabled: v })} />
            </label>
          </div>

          <Field>
            <FieldLabel htmlFor={f("redirect")}>Redirect URI</FieldLabel>
            <CopyField id={f("redirect")} value={view.redirectUri} />
            <FieldDescription className="text-xs">
              Paste this exactly into {id === "google" ? "Google Cloud Console" : "your Microsoft Entra app registration"}.
            </FieldDescription>
          </Field>

          <div className="rounded-md bg-muted/40 p-3.5 text-sm">
            <p className="mb-2 font-medium">Set up</p>
            <ol className="list-decimal space-y-1.5 pl-4 text-muted-foreground">
              {STEPS[id].map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {id === "microsoft" && (
              <Field>
                <FieldLabel htmlFor={f("tenant")}>Directory (tenant) ID</FieldLabel>
                <Input
                  id={f("tenant")}
                  value={input.tenantId}
                  onChange={(e) => set({ tenantId: e.target.value })}
                  placeholder="00000000-0000-0000-0000-000000000000"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={36}
                  className="font-mono text-xs"
                />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor={f("client")}>{id === "google" ? "Client ID" : "Application (client) ID"}</FieldLabel>
              <Input
                id={f("client")}
                value={input.clientId}
                onChange={(e) => set({ clientId: e.target.value })}
                placeholder={id === "google" ? "…apps.googleusercontent.com" : "00000000-0000-0000-0000-000000000000"}
                autoComplete="off"
                spellCheck={false}
                maxLength={200}
                className="font-mono text-xs"
              />
            </Field>
            <Field>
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
            <Field className={id === "google" ? "" : "sm:col-span-2"}>
              <FieldLabel htmlFor={f("domains")}>
                Allowed email domains{id === "google" ? " (optional)" : ""}
              </FieldLabel>
              <Input
                id={f("domains")}
                value={input.allowedDomains}
                onChange={(e) => set({ allowedDomains: e.target.value })}
                placeholder="yourcompany.com, yourcompany.co.uk"
                autoComplete="off"
                spellCheck={false}
                maxLength={2000}
              />
              <FieldDescription className="text-xs">
                {id === "google"
                  ? "Leave blank to allow any verified Google account. With domains set, only Google Workspace accounts in them can sign in."
                  : "Required. Use domains verified in your Microsoft tenant."}
              </FieldDescription>
            </Field>
            {devOverrideAllowed && (
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor={f("issuer")}>Issuer override (development only)</FieldLabel>
                <Input
                  id={f("issuer")}
                  value={input.devIssuer}
                  onChange={(e) => set({ devIssuer: e.target.value })}
                  placeholder="Leave blank. For testing against a local mock provider."
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={300}
                  className="font-mono text-xs"
                />
              </Field>
            )}
          </div>

          {view.source === "env" && (
            <p className="text-xs text-muted-foreground">
              This provider is configured with environment variables. Saving here overrides them.
            </p>
          )}

          <div className="space-y-2">
            <Button type="button" variant="outline" size="sm" onClick={check} disabled={checking}>
              <ShieldCheckIcon data-icon="inline-start" />
              {checking ? "Checking…" : "Check settings"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Checks the values above and that {label} can be reached. A real sign-in is the only full test.
            </p>
            {result && (
              <p
                role={result.ok ? "status" : "alert"}
                className={cn(
                  "rounded-md border px-3 py-2 text-sm break-words",
                  result.ok ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5 text-destructive",
                )}
              >
                {result.text}
              </p>
            )}
          </div>
        </div>
        <SettingsFooter hint={dirty ? "You have unsaved changes." : "The client secret is stored encrypted and never shown again."}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!dirty}
            onClick={() => {
              setInput(initialInput(view));
              setResult(null);
            }}
          >
            Reset
          </Button>
          <Button type="submit" size="sm" disabled={!dirty}>
            Save {label}
          </Button>
        </SettingsFooter>
      </form>
      {dialog}
    </section>
  );
}
