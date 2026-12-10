"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CircleAlertIcon, InfoIcon, MailIcon, SendIcon, ServerIcon, SettingsIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsFooter } from "@/components/settings/settings-section";
import { cn } from "@/lib/utils";
import { saveMailSettings, sendTestEmail } from "@/app/actions/integrations";
import type { MailConfigInput, MailConfigView, MailProvider, SmtpSecurity } from "@/lib/mail/types";
import { usePasswordConfirm } from "./password-confirm";

const PROVIDERS: { id: MailProvider; title: string; description: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "default", title: "Default", description: "Built-in delivery configured by the server.", icon: SettingsIcon },
  { id: "graph", title: "Microsoft 365", description: "Outlook / Exchange Online via Microsoft Graph.", icon: MailIcon },
  { id: "smtp", title: "SMTP", description: "In-house Exchange, Gmail, Zoho or any SMTP server.", icon: ServerIcon },
];

function initialInput(v: MailConfigView): MailConfigInput {
  return {
    provider: v.provider,
    graph: { tenantId: v.graph.tenantId, clientId: v.graph.clientId, sender: v.graph.sender, clientSecret: "" },
    smtp: {
      host: v.smtp.host,
      port: v.smtp.port,
      security: v.smtp.security,
      username: v.smtp.username,
      from: v.smtp.from,
      password: "",
    },
  };
}

export function EmailCard({ view, adminEmail }: { view: MailConfigView; adminEmail: string }) {
  const { confirm, dialog } = usePasswordConfirm();
  const [input, setInput] = useState<MailConfigInput>(() => initialInput(view));
  const [testing, startTest] = useTransition();
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const setGraph = (patch: Partial<MailConfigInput["graph"]>) => setInput((i) => ({ ...i, graph: { ...i.graph, ...patch } }));
  const setSmtp = (patch: Partial<MailConfigInput["smtp"]>) => setInput((i) => ({ ...i, smtp: { ...i.smtp, ...patch } }));
  const dirty = JSON.stringify(input) !== JSON.stringify(initialInput(view));

  function test() {
    setTestResult(null);
    startTest(async () => {
      const r = await sendTestEmail({ config: input });
      setTestResult(
        r.ok
          ? { ok: true, text: `Sent to ${r.to} via ${r.provider === "console" ? "the server log (development)" : r.provider}. Check the inbox (and spam folder).` }
          : { ok: false, text: r.error },
      );
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    confirm({
      title: "Save email settings",
      description:
        input.provider === "default"
          ? "All email (sign-in codes, invites, notifications) will use the server's default delivery."
          : "All email (sign-in codes, invites, notifications) will be sent through this provider. Send a test email first.",
      confirmLabel: "Save settings",
      run: async (password) => {
        const r = await saveMailSettings({ config: input, password });
        if (!r.ok) return { ok: false, error: r.error };
        setGraph({ clientSecret: "" });
        setSmtp({ password: "" });
        toast.success("Email settings saved");
        return { ok: true };
      },
    });
  }

  const fallback = view.envFallback === "resend" ? "Resend (RESEND_API_KEY)" : "the server log (no RESEND_API_KEY; development only)";

  return (
    <Card className="gap-0 py-0">
      <form onSubmit={save} aria-label="Email provider" className="contents">
        <CardHeader className="pt-6">
          <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
            <MailIcon className="size-4 text-primary" aria-hidden />
            Email
          </CardTitle>
          <CardDescription>Send sign-in codes, invites and notifications from your own mail system.</CardDescription>
        </CardHeader>
        <CardContent className="py-6">
          <FieldGroup className="gap-6">
            <FieldSet>
              <FieldLegend variant="label">Provider</FieldLegend>
              <div role="radiogroup" aria-label="Email provider" className="grid gap-2.5 sm:grid-cols-3">
                {PROVIDERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={input.provider === p.id}
                    onClick={() => {
                      setInput((i) => ({ ...i, provider: p.id }));
                      setTestResult(null);
                    }}
                    className={cn(
                      "flex flex-col items-start gap-1.5 rounded-lg border bg-card p-3.5 text-left transition-colors outline-none",
                      "hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                      input.provider === p.id && "border-primary bg-primary/5 ring-1 ring-primary hover:border-primary hover:bg-primary/5",
                    )}
                  >
                    <p.icon className={cn("mb-1 size-4 text-muted-foreground", input.provider === p.id && "text-primary")} aria-hidden />
                    <span className="text-sm font-medium">{p.title}</span>
                    <span className="text-xs leading-snug text-muted-foreground">{p.description}</span>
                  </button>
                ))}
              </div>
            </FieldSet>

            {input.provider === "default" && (
              <p className="text-sm text-muted-foreground">
                Email currently goes through {fallback}.
              </p>
            )}

            {input.provider === "graph" && (
              <>
                <Alert>
                  <InfoIcon aria-hidden />
                  <AlertTitle>Set up Microsoft 365 (about 5 minutes)</AlertTitle>
                  <AlertDescription>
                    <ol className="list-decimal space-y-1.5 pl-4">
                      <li>
                        In the Microsoft Entra admin center, open <strong>App registrations → New registration</strong>. Name it
                        (e.g. &ldquo;Team Tracker mail&rdquo;), single tenant, no redirect URI.
                      </li>
                      <li>
                        Copy the <strong>Directory (tenant) ID</strong> and <strong>Application (client) ID</strong> from the
                        overview page.
                      </li>
                      <li>
                        <strong>Certificates &amp; secrets → New client secret</strong>. Copy the secret&apos;s <em>Value</em> (shown
                        once). Note its expiry date and renew it before then.
                      </li>
                      <li>
                        <strong>API permissions → Add a permission → Microsoft Graph → Application permissions → Mail.Send</strong>,
                        then <strong>Grant admin consent</strong>.
                      </li>
                      <li>
                        Optional but recommended: limit the app to the sender mailbox with an{" "}
                        <strong>application access policy</strong> (Exchange Online PowerShell:{" "}
                        <code className="rounded-[4px] bg-muted px-1 text-[11px]">New-ApplicationAccessPolicy -AccessRight RestrictAccess</code>
                        ), so it can&apos;t send as anyone else.
                      </li>
                      <li>Use a licensed or shared mailbox as the sender, e.g. noreply@yourcompany.com.</li>
                    </ol>
                  </AlertDescription>
                </Alert>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="graph-tenant">Directory (tenant) ID</FieldLabel>
                    <Input
                      id="graph-tenant"
                      value={input.graph.tenantId}
                      onChange={(e) => setGraph({ tenantId: e.target.value })}
                      placeholder="00000000-0000-0000-0000-000000000000"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={120}
                      className="font-mono text-xs"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="graph-client">Application (client) ID</FieldLabel>
                    <Input
                      id="graph-client"
                      value={input.graph.clientId}
                      onChange={(e) => setGraph({ clientId: e.target.value })}
                      placeholder="00000000-0000-0000-0000-000000000000"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={36}
                      className="font-mono text-xs"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="graph-secret">Client secret</FieldLabel>
                    <Input
                      id="graph-secret"
                      type="password"
                      value={input.graph.clientSecret}
                      onChange={(e) => setGraph({ clientSecret: e.target.value })}
                      placeholder={view.graph.hasSecret ? "•••••••• (saved, leave blank to keep)" : "Secret value"}
                      autoComplete="new-password"
                      maxLength={500}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="graph-sender">Sender mailbox</FieldLabel>
                    <Input
                      id="graph-sender"
                      type="email"
                      value={input.graph.sender}
                      onChange={(e) => setGraph({ sender: e.target.value })}
                      placeholder="noreply@yourcompany.com"
                      autoComplete="off"
                      maxLength={254}
                    />
                  </Field>
                </div>
              </>
            )}

            {input.provider === "smtp" && (
              <>
                <Alert>
                  <CircleAlertIcon aria-hidden />
                  <AlertTitle>Using Microsoft 365?</AlertTitle>
                  <AlertDescription>
                    Microsoft has been retiring SMTP basic authentication for Exchange Online, so SMTP with a password may stop
                    working. Choose the Microsoft 365 option instead. SMTP is a good fit for in-house Exchange, Gmail (with an
                    app password), Zoho and other providers.
                  </AlertDescription>
                </Alert>
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem_minmax(0,14rem)]">
                  <Field>
                    <FieldLabel htmlFor="smtp-host">Host</FieldLabel>
                    <Input
                      id="smtp-host"
                      value={input.smtp.host}
                      onChange={(e) => setSmtp({ host: e.target.value })}
                      placeholder="smtp.yourcompany.com"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={253}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="smtp-port">Port</FieldLabel>
                    <Input
                      id="smtp-port"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={65535}
                      value={input.smtp.port}
                      onChange={(e) => setSmtp({ port: Number(e.target.value) })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="smtp-security">Security</FieldLabel>
                    <Select
                      value={input.smtp.security}
                      onValueChange={(v) => {
                        const security = v as SmtpSecurity;
                        setSmtp({
                          security,
                          port:
                            security === "tls" && input.smtp.port === 587 ? 465 : security === "starttls" && input.smtp.port === 465 ? 587 : input.smtp.port,
                        });
                      }}
                    >
                      <SelectTrigger id="smtp-security" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="starttls">STARTTLS (587)</SelectItem>
                        <SelectItem value="tls">TLS (465)</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field>
                    <FieldLabel htmlFor="smtp-user">Username</FieldLabel>
                    <Input
                      id="smtp-user"
                      value={input.smtp.username}
                      onChange={(e) => setSmtp({ username: e.target.value })}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={254}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="smtp-password">Password</FieldLabel>
                    <Input
                      id="smtp-password"
                      type="password"
                      value={input.smtp.password}
                      onChange={(e) => setSmtp({ password: e.target.value })}
                      placeholder={view.smtp.hasPassword ? "•••••••• (saved)" : ""}
                      autoComplete="new-password"
                      maxLength={500}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="smtp-from">From address</FieldLabel>
                    <Input
                      id="smtp-from"
                      type="email"
                      value={input.smtp.from}
                      onChange={(e) => setSmtp({ from: e.target.value })}
                      placeholder="noreply@yourcompany.com"
                      autoComplete="off"
                      maxLength={254}
                    />
                  </Field>
                </div>
                <FieldDescription className="text-xs">
                  The connection always uses TLS (certificate verified). Leave the password blank to keep the saved one; changing
                  the host or username requires entering it again.
                </FieldDescription>
              </>
            )}

            <div className="space-y-2">
              <Button type="button" variant="outline" size="sm" onClick={test} disabled={testing}>
                <SendIcon data-icon="inline-start" />
                {testing ? "Sending…" : "Send test email"}
              </Button>
              <p className="text-xs text-muted-foreground">Uses the values above (saved or not) and sends to {adminEmail}.</p>
              {testResult && (
                <p
                  role={testResult.ok ? "status" : "alert"}
                  className={cn(
                    "rounded-md border px-3 py-2 text-sm break-words",
                    testResult.ok ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5 text-destructive",
                  )}
                >
                  {testResult.text}
                </p>
              )}
            </div>
          </FieldGroup>
        </CardContent>
        <SettingsFooter
          hint={
            dirty
              ? "You have unsaved changes."
              : view.updatedAt
                ? `Last saved ${new Date(view.updatedAt).toLocaleString()}.`
                : "Secrets are stored encrypted and never shown again."
          }
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!dirty}
            onClick={() => {
              setInput(initialInput(view));
              setTestResult(null);
            }}
          >
            Reset
          </Button>
          <Button type="submit" size="sm" disabled={!dirty}>
            Save settings
          </Button>
        </SettingsFooter>
      </form>
      {dialog}
    </Card>
  );
}
