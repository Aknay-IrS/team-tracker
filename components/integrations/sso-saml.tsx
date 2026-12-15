"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { DownloadIcon, FileInputIcon, ShieldCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SettingsFooter } from "@/components/settings/settings-section";
import { SsoLogo } from "@/components/auth/sso-logos";
import { checkSamlSettings, importSamlMetadata, saveSamlSettings } from "@/app/actions/sso";
import type { SamlInput, SamlView, SsoView } from "@/lib/sso/types";
import { usePasswordConfirm } from "./password-confirm";
import { CheckResult, CopyField, SetupGuides, StatusBadge } from "./sso-shared";

const initialInput = (v: SamlView): SamlInput => ({
  enabled: v.enabled,
  displayName: v.displayName,
  idpSsoUrl: v.idpSsoUrl,
  idpEntityId: v.idpEntityId,
  idpCerts: v.idpCerts.join(""),
  emailAttribute: v.emailAttribute,
  allowedDomains: v.allowedDomains,
  signRequests: v.signRequests,
});

const E = <strong>Entity ID</strong>;
const A = <strong>ACS URL</strong>;

const GUIDES: { name: string; steps: React.ReactNode[] }[] = [
  {
    name: "Microsoft AD FS",
    steps: [
      <>AD FS Management → <strong>Relying Party Trusts → Add Relying Party Trust</strong> (claims aware), and import this app&apos;s metadata URL (or the downloaded file).</>,
      <>
        <strong>Edit Claim Issuance Policy</strong>: add “Send LDAP Attributes as Claims” (E-Mail-Addresses → E-Mail Address),
        then “Transform an Incoming Claim” (E-Mail Address → Name ID, format Email).
      </>,
      <>Keep the secure hash algorithm at SHA-256. Import <code>https://your-adfs/FederationMetadata/2007-06/FederationMetadata.xml</code> below.</>,
    ],
  },
  {
    name: "Okta",
    steps: [
      <><strong>Applications → Create App Integration → SAML 2.0</strong>.</>,
      <>Single sign-on URL: the {A}. Audience URI (SP Entity ID): the {E}. Name ID format: EmailAddress, application username: Email.</>,
      <>Leave assertion encryption off. Copy the <strong>Metadata URL</strong> from the Sign On tab and import it below.</>,
    ],
  },
  {
    name: "Microsoft Entra ID",
    steps: [
      <><strong>Enterprise applications → New application → Create your own application</strong> (non-gallery), then <strong>Single sign-on → SAML</strong>.</>,
      <>Basic SAML configuration: Identifier = the {E}, Reply URL = the {A}.</>,
      <>Attributes &amp; Claims: set the Unique User Identifier (Name ID) to <code>user.mail</code>, format Email address. Leave token encryption off.</>,
      <>Copy the <strong>App Federation Metadata Url</strong>, import it below, and assign users to the app.</>,
    ],
  },
  {
    name: "OneLogin",
    steps: [
      <><strong>Applications → Add App → SAML Custom Connector (Advanced)</strong>.</>,
      <>Audience = the {E}; Recipient and ACS URL = the {A}; ACS URL validator: the {A} too. SAML nameID format: Email; signature element: Assertion (or Both); algorithm SHA-256.</>,
      <>Copy the <strong>Issuer URL</strong> (metadata) from the SSO tab and import it below.</>,
    ],
  },
  {
    name: "Google Workspace",
    steps: [
      <>Admin console → <strong>Apps → Web and mobile apps → Add app → Add custom SAML app</strong>. Download the IdP metadata.</>,
      <>Service provider details: ACS URL = the {A}, Entity ID = the {E}, Name ID format EMAIL, Name ID = Primary email.</>,
      <>Turn the app on for your users, then paste the downloaded metadata below.</>,
    ],
  },
  {
    name: "Shibboleth, PingFederate and others",
    steps: [
      <>Register this app with its metadata URL, release the user&apos;s email (as the Name ID or an attribute), sign assertions with SHA-256 and don&apos;t encrypt them.</>,
    ],
  },
];

export function SamlSection({ view, onSaved }: { view: SamlView; onSaved: (v: SsoView) => void }) {
  const { confirm, dialog } = usePasswordConfirm();
  const [input, setInput] = useState<SamlInput>(() => initialInput(view));
  const [checking, startCheck] = useTransition();
  const [importing, startImport] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [importResult, setImportResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [metadata, setMetadata] = useState("");
  const set = (patch: Partial<SamlInput>) => {
    setInput((i) => ({ ...i, ...patch }));
    setResult(null);
  };
  const dirty = JSON.stringify(input) !== JSON.stringify(initialInput(view));
  const f = (name: string) => `sso-saml-${name}`;
  const name = input.displayName.trim() || "your provider";

  function runImport() {
    setImportResult(null);
    const value = metadata.trim();
    const isUrl = /^https?:\/\/\S+$/i.test(value);
    startImport(async () => {
      const r = await importSamlMetadata(isUrl ? { url: value } : { xml: value });
      if (!r.ok) return setImportResult({ ok: false, text: r.error });
      set({ idpEntityId: r.entityId, idpSsoUrl: r.ssoUrl, idpCerts: r.certs, ...(r.signRequests ? { signRequests: true } : {}) });
      setImportResult({
        ok: true,
        text: ["Filled in the sign-in URL, entity ID and certificate. Review them, then save.", r.signRequests ? "The provider asks for signed requests, so that's turned on." : "", ...r.notes]
          .filter(Boolean)
          .join(" "),
      });
    });
  }

  function check() {
    setResult(null);
    startCheck(async () => {
      const r = await checkSamlSettings({ config: input });
      setResult(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    confirm({
      title: "Save SAML sign-in",
      description: input.enabled
        ? `People with a verified account in the allowed domains can sign in with ${name}. Accounts are matched by email address.`
        : `“Continue with ${name}” will no longer be shown on the sign-in page.`,
      confirmLabel: "Save",
      run: async (password) => {
        const r = await saveSamlSettings({ config: input, password });
        if (!r.ok) return { ok: false, error: r.error };
        toast.success("SAML sign-in saved");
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
            <SsoLogo id="saml" className="size-5" />
            <h3 id={f("title")} className="text-sm font-semibold">
              SAML 2.0
            </h3>
            <StatusBadge active={view.active} />
            <label htmlFor={f("enabled")} className="ml-auto flex items-center gap-2 text-sm">
              Enabled
              <Switch id={f("enabled")} checked={input.enabled} onCheckedChange={(v) => set({ enabled: v })} />
            </label>
          </div>
          <p className="-mt-2 text-sm text-muted-foreground">
            AD FS, Okta, Microsoft Entra ID, OneLogin, Google Workspace, Shibboleth and other SAML identity providers. Sign-in
            starts here (identity-provider-initiated sign-in isn&apos;t accepted).
          </p>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <p className="text-sm font-medium">This app (give these to your identity provider)</p>
            <Field>
              <FieldLabel htmlFor={f("entity")}>Entity ID (audience)</FieldLabel>
              <CopyField id={f("entity")} value={view.spEntityId} label="entity ID" />
            </Field>
            <Field>
              <FieldLabel htmlFor={f("acs")}>ACS URL (reply URL)</FieldLabel>
              <CopyField id={f("acs")} value={view.acsUrl} label="ACS URL" />
            </Field>
            <Field>
              <FieldLabel htmlFor={f("metadata-url")}>Metadata URL</FieldLabel>
              <CopyField id={f("metadata-url")} value={view.metadataUrl} label="metadata URL" />
              <FieldDescription className="text-xs">
                <a className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline" href="/api/auth/saml/metadata?download=1">
                  <DownloadIcon className="size-3.5" aria-hidden />
                  Download metadata
                </a>{" "}
                · Name ID format: email address. Assertions must be signed (SHA-256); encrypted assertions aren&apos;t supported.
              </FieldDescription>
            </Field>
          </div>

          <SetupGuides guides={GUIDES} />

          <div className="grid gap-2 rounded-md border p-3.5">
            <label htmlFor={f("import")} className="text-sm font-medium">
              Import identity provider metadata
            </label>
            <Textarea
              id={f("import")}
              value={metadata}
              onChange={(e) => setMetadata(e.target.value)}
              placeholder="Paste the metadata URL (https://…) or the XML"
              rows={3}
              spellCheck={false}
              className="font-mono text-xs break-all"
            />
            <div>
              <Button type="button" variant="outline" size="sm" onClick={runImport} disabled={importing || !metadata.trim()}>
                <FileInputIcon data-icon="inline-start" />
                {importing ? "Reading…" : "Fill in from metadata"}
              </Button>
            </div>
            <CheckResult result={importResult} />
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <Field>
              <FieldLabel htmlFor={f("name")}>Display name</FieldLabel>
              <Input
                id={f("name")}
                value={input.displayName}
                onChange={(e) => set({ displayName: e.target.value })}
                placeholder="Company sign-in"
                autoComplete="off"
                maxLength={40}
              />
              <FieldDescription className="text-xs">The button says “Continue with {name}”.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={f("idp-entity")}>Identity provider entity ID (issuer)</FieldLabel>
              <Input
                id={f("idp-entity")}
                value={input.idpEntityId}
                onChange={(e) => set({ idpEntityId: e.target.value })}
                placeholder="http://adfs.example.com/adfs/services/trust"
                autoComplete="off"
                spellCheck={false}
                maxLength={500}
                className="font-mono text-xs"
              />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={f("sso-url")}>Sign-in (SSO) URL</FieldLabel>
              <Input
                id={f("sso-url")}
                value={input.idpSsoUrl}
                onChange={(e) => set({ idpSsoUrl: e.target.value })}
                placeholder="https://adfs.example.com/adfs/ls/"
                autoComplete="off"
                spellCheck={false}
                maxLength={2000}
                className="font-mono text-xs"
              />
              <FieldDescription className="text-xs">The HTTP-Redirect single sign-on endpoint.</FieldDescription>
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={f("certs")}>Signing certificate(s)</FieldLabel>
              <Textarea
                id={f("certs")}
                value={input.idpCerts}
                onChange={(e) => set({ idpCerts: e.target.value })}
                placeholder="-----BEGIN CERTIFICATE-----"
                rows={4}
                spellCheck={false}
                className="font-mono text-xs break-all"
              />
              <FieldDescription className="text-xs">
                PEM. Paste two when your provider is rolling over to a new certificate.
              </FieldDescription>
              {view.certInfo.length > 0 && (
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {view.certInfo.map((c) => (
                    <li key={c.fingerprint || c.subject} className="break-all">
                      Saved: <span className="font-medium text-foreground">{c.subject}</span>
                      {c.validTo && <>, {c.expired ? "expired" : "valid until"} {c.validTo.slice(0, 10)}</>}
                      {c.fingerprint && <> · SHA-256 {c.fingerprint}</>}
                    </li>
                  ))}
                </ul>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={f("attr")}>Email attribute (optional)</FieldLabel>
              <Input
                id={f("attr")}
                value={input.emailAttribute}
                onChange={(e) => set({ emailAttribute: e.target.value })}
                placeholder="Name ID"
                autoComplete="off"
                spellCheck={false}
                maxLength={200}
                className="font-mono text-xs"
              />
              <FieldDescription className="text-xs">
                Blank: the Name ID (email format), else an attribute such as <code>email</code> or the emailaddress claim.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={f("domains")}>Allowed email domains</FieldLabel>
              <Input
                id={f("domains")}
                value={input.allowedDomains}
                onChange={(e) => set({ allowedDomains: e.target.value })}
                placeholder="yourcompany.com"
                autoComplete="off"
                spellCheck={false}
                maxLength={2000}
              />
              <FieldDescription className="text-xs">Required. Only addresses in these domains can sign in.</FieldDescription>
            </Field>
            <div className="flex items-start justify-between gap-4 rounded-md border p-3 sm:col-span-2">
              <div className="space-y-0.5">
                <label htmlFor={f("sign")} className="text-sm font-medium">
                  Sign authentication requests
                </label>
                <p className="text-xs text-muted-foreground">
                  Only if your provider requires it. A signing key is created for this app when you save; download the metadata
                  again afterwards so your provider gets its certificate.
                </p>
              </div>
              <Switch id={f("sign")} checked={input.signRequests} onCheckedChange={(v) => set({ signRequests: v })} />
            </div>
            {view.spCert && view.signRequests && (
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor={f("sp-cert")}>This app&apos;s signing certificate</FieldLabel>
                <Textarea id={f("sp-cert")} value={view.spCert} readOnly rows={3} className="font-mono text-xs break-all" />
              </Field>
            )}
          </div>

          <div className="space-y-2">
            <Button type="button" variant="outline" size="sm" onClick={check} disabled={checking}>
              <ShieldCheckIcon data-icon="inline-start" />
              {checking ? "Checking…" : "Check settings"}
            </Button>
            <p className="text-xs text-muted-foreground">Checks the values and certificates above. A real sign-in is the only full test.</p>
            <CheckResult result={result} />
          </div>
        </div>
        <SettingsFooter hint={dirty ? "You have unsaved changes." : "This app's signing key is stored encrypted and never shown."}>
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
            Save SAML
          </Button>
        </SettingsFooter>
      </form>
      {dialog}
    </section>
  );
}
