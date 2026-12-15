"use client";

import { useActionState, useState, useSyncExternalStore } from "react";
import { AlertTriangleIcon, ArrowLeftIcon, ArrowRightIcon, GlobeIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormAlert, PasswordInput, SubmitButton } from "@/components/auth/form-bits";
import { AuthHeading } from "@/components/auth/auth-card";
import { createFirstAdmin, type SetupState } from "./actions";
import { SetupSteps } from "./steps";

const noopSubscribe = () => () => {};
const browserOrigin = () => window.location.origin;
function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function SetupWizard({ appUrl, needsCode }: { appUrl: string; needsCode: boolean }) {
  const [step, setStep] = useState(0);
  return step === 0 ? <SiteStep appUrl={appUrl} onNext={() => setStep(1)} /> : <AdminStep needsCode={needsCode} onBack={() => setStep(0)} />;
}

function SiteStep({ appUrl, onNext }: { appUrl: string; onNext: () => void }) {
  const origin = useSyncExternalStore(noopSubscribe, browserOrigin, () => "");
  const mismatch = origin !== "" && origin !== appUrl;
  return (
    <>
      <SetupSteps current={0} />
      <AuthHeading
        eyebrow="Welcome"
        title="Set up Team Tracker"
        description="This is a new install. In two short steps you'll confirm the site address and create the first admin account."
      />
      <div className="space-y-5">
        <div className="rounded-lg border bg-background p-4">
          <p className="flex items-center gap-2 text-sm font-medium">
            <GlobeIcon className="size-4 text-muted-foreground" aria-hidden />
            Site address
          </p>
          <p className="mt-2 font-mono text-sm break-all">{appUrl}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Links in emails and invites use this address. It comes from <code className="text-xs">APP_URL</code> in the server&apos;s
            settings file.
          </p>
        </div>
        {mismatch && (
          <Alert>
            <AlertTriangleIcon />
            <AlertDescription>
              <span>
                You opened this page at <strong className="break-all">{origin}</strong>, which is different. If people will use that address,
                set <code className="text-xs">APP_URL={origin}</code> in the <code className="text-xs">.env</code> file and restart the app
                (for example <code className="text-xs">docker compose up -d</code>), then reload this page.
              </span>
            </AlertDescription>
          </Alert>
        )}
        <Button size="lg" className="w-full" onClick={onNext}>
          {mismatch ? "Continue anyway" : "This is correct"} <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </div>
    </>
  );
}

function AdminStep({ needsCode, onBack }: { needsCode: boolean; onBack: () => void }) {
  const [state, action, pending] = useActionState<SetupState, FormData>(createFirstAdmin, undefined);
  const timezone = useSyncExternalStore(noopSubscribe, browserTimezone, () => "UTC");
  return (
    <>
      <SetupSteps current={1} />
      <AuthHeading
        eyebrow="Step 2 of 4"
        title="Create the admin account"
        description="This person manages the site: people, settings and integrations. You can add more admins later."
      />
      <form action={action} className="space-y-5">
        <input type="hidden" name="timezone" value={timezone} />
        <FormAlert state={state} />
        <FieldGroup className="gap-4">
          {needsCode && (
            <Field>
              <FieldLabel htmlFor="setupCode">Setup code</FieldLabel>
              <Input id="setupCode" name="setupCode" autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX" maxLength={64} required autoFocus />
              <FieldDescription>Printed in the server log when the app starts (look for “setup code”). It proves you run this server.</FieldDescription>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="name">Full name</FieldLabel>
            <Input id="name" name="name" autoComplete="name" defaultValue={state?.fields?.name} maxLength={80} required autoFocus={!needsCode} />
          </Field>
          <Field>
            <FieldLabel htmlFor="email">Work email</FieldLabel>
            <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com" defaultValue={state?.fields?.email} maxLength={254} required />
            <FieldDescription>Used to sign in. No code is sent now: email may not be set up yet.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <PasswordInput id="password" name="password" autoComplete="new-password" meter required />
          </Field>
          <Field>
            <FieldLabel htmlFor="confirm">Repeat password</FieldLabel>
            <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required />
          </Field>
        </FieldGroup>
        <SubmitButton pending={pending}>Create admin and continue</SubmitButton>
        <Button type="button" variant="ghost" className="w-full" onClick={onBack} disabled={pending}>
          <ArrowLeftIcon data-icon="inline-start" /> Back
        </Button>
      </form>
    </>
  );
}
