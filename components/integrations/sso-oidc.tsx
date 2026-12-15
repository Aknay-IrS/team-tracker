"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ShieldCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SettingsFooter } from "@/components/settings/settings-section";
import { SsoLogo } from "@/components/auth/sso-logos";
import { checkCustomOidc, saveCustomOidcSettings } from "@/app/actions/sso";
import type { CustomOidcInput, CustomOidcView, SsoView, TokenAuthMethod } from "@/lib/sso/types";
import { usePasswordConfirm } from "./password-confirm";
import { CheckResult, CopyField, SetupGuides, StatusBadge } from "./sso-shared";

const initialInput = (v: CustomOidcView): CustomOidcInput => ({
  enabled: v.enabled,
  displayName: v.displayName,
  issuer: v.issuer,
  clientId: v.clientId,
  clientSecret: "",
  scopes: v.scopes,
  allowedDomains: v.allowedDomains,
  requireEmailVerified: v.requireEmailVerified,
  tokenAuth: v.tokenAuth,
});

const R = <strong>redirect URI</strong>;

const GUIDES: { name: string; steps: React.ReactNode[] }[] = [
  {
    name: "Okta",
    steps: [
      <>Admin Console → <strong>Applications → Create App Integration</strong> → OIDC, <strong>Web Application</strong>.</>,
      <>Add the {R} above as a <strong>Sign-in redirect URI</strong>, and assign the people or groups who may use it.</>,
      <>
        Issuer: <code>https://your-org.okta.com</code> (or <code>…/oauth2/default</code> if you use a custom authorization
        server). Copy the client ID and secret. Authentication: <em>Client secret (Basic)</em>.
      </>,
    ],
  },
  {
    name: "Auth0",
    steps: [
      <><strong>Applications → Create Application → Regular Web Application</strong>.</>,
      <>Add the {R} to <strong>Allowed Callback URLs</strong>.</>,
      <>
        Issuer: <code>https://your-tenant.auth0.com/</code> (with the trailing slash). Copy the client ID and secret, and
        match the app&apos;s <em>Token Endpoint Authentication Method</em> below (Post or Basic).
      </>,
    ],
  },
  {
    name: "Keycloak",
    steps: [
      <>In your realm: <strong>Clients → Create client</strong>, type OpenID Connect, turn on <strong>Client authentication</strong> and the standard flow.</>,
      <>Add the {R} to <strong>Valid redirect URIs</strong>.</>,
      <>Issuer: <code>https://keycloak.example.com/realms/your-realm</code>. The secret is on the client&apos;s <strong>Credentials</strong> tab.</>,
    ],
  },
  {
    name: "OneLogin",
    steps: [
      <><strong>Applications → Add App → OpenID Connect (OIDC)</strong>. On <strong>Configuration</strong>, add the {R}.</>,
      <>On the <strong>SSO</strong> tab, copy the client ID and secret, and note the token endpoint authentication method.</>,
      <>Issuer: <code>https://your-subdomain.onelogin.com/oidc/2</code>.</>,
    ],
  },
  {
    name: "JumpCloud",
    steps: [
      <><strong>SSO Applications → Add New Application → Custom OIDC App</strong>. Add the {R}.</>,
      <>Client authentication type: <em>Client Secret Basic</em>. Map the <code>email</code> attribute and grant the email scope.</>,
      <>Issuer: <code>https://oauth.id.jumpcloud.com/</code>. JumpCloud may not send <code>email_verified</code>: if sign-in is refused, turn that requirement off below.</>,
    ],
  },
  {
    name: "PingOne / PingFederate",
    steps: [
      <>Add an <strong>OIDC Web App</strong>, add the {R}, and grant the <code>email</code> and <code>profile</code> scopes.</>,
      <>Issuer (PingOne): <code>https://auth.pingone.com/&lt;environment-id&gt;/as</code> (use your region&apos;s domain).</>,
    ],
  },
  {
    name: "Authentik",
    steps: [
      <><strong>Applications → Providers → Create → OAuth2/OpenID Provider</strong>, client type <em>Confidential</em>, and add the {R}.</>,
      <>Create an application that uses this provider. Issuer: <code>https://authentik.example.com/application/o/&lt;app-slug&gt;/</code>.</>,
    ],
  },
];

export function CustomOidcSection({ view, onSaved }: { view: CustomOidcView; onSaved: (v: SsoView) => void }) {
  const { confirm, dialog } = usePasswordConfirm();
  const [input, setInput] = useState<CustomOidcInput>(() => initialInput(view));
  const [checking, startCheck] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<CustomOidcInput>) => {
    setInput((i) => ({ ...i, ...patch }));
    setResult(null);
  };
  const dirty = JSON.stringify(input) !== JSON.stringify(initialInput(view));
  const f = (name: string) => `sso-oidc-${name}`;
  const name = input.displayName.trim() || "your provider";

  function check() {
    setResult(null);
    startCheck(async () => {
      const r = await checkCustomOidc({ config: input });
      setResult(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    confirm({
      title: "Save OpenID Connect sign-in",
      description: input.enabled
        ? `People with a verified account in the allowed domains can sign in with ${name}. Accounts are matched by email address.`
        : `“Continue with ${name}” will no longer be shown on the sign-in page.`,
      confirmLabel: "Save",
      run: async (password) => {
        const r = await saveCustomOidcSettings({ config: input, password });
        if (!r.ok) return { ok: false, error: r.error };
        toast.success("OpenID Connect sign-in saved");
        onSaved(r.view);
        return { ok: true };
      },
    });
  }

  return (
    <section aria-labelledby={f("title")} className="overflow-hidden rounded-lg border">
      <form onSubmit={save} className="contents">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <SsoLogo id="oidc" className="size-5" />
            <h3 id={f("title")} className="text-sm font-semibold">
              Other OpenID Connect provider
            </h3>
            <StatusBadge active={view.active} />
            <label htmlFor={f("enabled")} className="ml-auto flex items-center gap-2 text-sm">
              Enabled
              <Switch id={f("enabled")} checked={input.enabled} onCheckedChange={(v) => set({ enabled: v })} />
            </label>
          </div>
          <p className="-mt-2 text-sm text-muted-foreground">
            Okta, Auth0, Keycloak, OneLogin, JumpCloud, Ping, Authentik, or any provider that supports OpenID Connect discovery.
          </p>

          <Field>
            <FieldLabel htmlFor={f("redirect")}>Redirect URI</FieldLabel>
            <CopyField id={f("redirect")} value={view.redirectUri} label="redirect URI" />
            <FieldDescription className="text-xs">Register this exactly in your provider&apos;s app settings.</FieldDescription>
          </Field>

          <SetupGuides guides={GUIDES} />

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <Field>
              <FieldLabel htmlFor={f("name")}>Display name</FieldLabel>
              <Input
                id={f("name")}
                value={input.displayName}
                onChange={(e) => set({ displayName: e.target.value })}
                placeholder="Okta"
                autoComplete="off"
                maxLength={40}
              />
              <FieldDescription className="text-xs">The button says “Continue with {name}”.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={f("issuer")}>Issuer URL</FieldLabel>
              <Input
                id={f("issuer")}
                value={input.issuer}
                onChange={(e) => set({ issuer: e.target.value })}
                placeholder="https://your-org.okta.com"
                autoComplete="off"
                spellCheck={false}
                maxLength={500}
                className="font-mono text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={f("client")}>Client ID</FieldLabel>
              <Input
                id={f("client")}
                value={input.clientId}
                onChange={(e) => set({ clientId: e.target.value })}
                autoComplete="off"
                spellCheck={false}
                maxLength={300}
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
                maxLength={1000}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={f("scopes")}>Scopes</FieldLabel>
              <Input
                id={f("scopes")}
                value={input.scopes}
                onChange={(e) => set({ scopes: e.target.value })}
                placeholder="openid email profile"
                autoComplete="off"
                spellCheck={false}
                maxLength={600}
                className="font-mono text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={f("auth")}>Client authentication</FieldLabel>
              <Select value={input.tokenAuth} onValueChange={(v) => set({ tokenAuth: v as TokenAuthMethod })}>
                <SelectTrigger id={f("auth")} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="client_secret_basic">Client secret, Basic (most providers)</SelectItem>
                  <SelectItem value="client_secret_post">Client secret, Post</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={f("domains")}>Allowed email domains</FieldLabel>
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
                Required. Only addresses in these domains can sign in, so list only domains your provider controls.
              </FieldDescription>
            </Field>
            <div className="flex items-start justify-between gap-4 rounded-md border p-3 sm:col-span-2">
              <div className="space-y-0.5">
                <label htmlFor={f("verified")} className="text-sm font-medium">
                  Require a verified email
                </label>
                <p className="text-xs text-muted-foreground">
                  Refuse sign-in unless the provider says it verified the address (<code>email_verified</code>). Turn off only if
                  your provider doesn&apos;t send it and you manage every account in the allowed domains.
                </p>
              </div>
              <Switch
                id={f("verified")}
                checked={input.requireEmailVerified}
                onCheckedChange={(v) => set({ requireEmailVerified: v })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Button type="button" variant="outline" size="sm" onClick={check} disabled={checking}>
              <ShieldCheckIcon data-icon="inline-start" />
              {checking ? "Checking…" : "Check settings"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Checks the values above and fetches the provider&apos;s discovery document. A real sign-in is the only full test.
            </p>
            <CheckResult result={result} />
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
            Save OpenID Connect
          </Button>
        </SettingsFooter>
      </form>
      {dialog}
    </section>
  );
}
