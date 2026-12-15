"use client";

import { useActionState, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  forgotPassword,
  login,
  resetPassword,
  signup,
  verifyEmail,
  type FormState,
} from "@/app/actions/auth";
import { ssoStartPath, type SsoButton } from "@/lib/sso/types";
import { CodeInput, FormAlert, PasswordInput, ResendCodeButton, SubmitButton } from "./form-bits";
import { SsoLogo } from "./sso-logos";

/* ─── Login ──────────────────────────────────────────────────────────────── */

/** "Continue with Google / Microsoft / <custom>": plain links (a GET starts the flow), then an "or" divider. */
function SsoButtons({ providers, next }: { providers: SsoButton[]; next: string }) {
  if (!providers.length) return null;
  const query = next && next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <div className="space-y-5">
      <div className="grid gap-2.5">
        {providers.map(({ id, label }) => (
          <a
            key={id}
            href={`${ssoStartPath(id)}${query}`}
            className="inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-md border bg-background px-4 text-sm font-medium shadow-xs transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <SsoLogo id={id} className="size-4" />
            <span className="truncate">Continue with {label}</span>
          </a>
        ))}
      </div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}

export function LoginForm({ next, sso = [], ssoError }: { next: string; sso?: SsoButton[]; ssoError?: string | null }) {
  const [state, action, pending] = useActionState<FormState, FormData>(login, undefined);
  return (
    <form action={action} className="space-y-5" noValidate={false}>
      <input type="hidden" name="next" value={next} />
      <FormAlert state={state ?? (ssoError ? { error: ssoError } : undefined)} />
      <SsoButtons providers={sso} next={next} />
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            defaultValue={state?.fields?.email}
            required
            autoFocus
          />
        </Field>
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Link href="/forgot-password" className="text-xs font-medium text-primary underline-offset-4 hover:underline">
              Forgot password?
            </Link>
          </div>
          <PasswordInput id="password" name="password" autoComplete="current-password" required />
        </Field>
      </FieldGroup>
      <SubmitButton pending={pending}>Sign in</SubmitButton>
      <p className="text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}

const noopSubscribe = () => () => {};
function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/* ─── Sign up ────────────────────────────────────────────────────────────── */

export function SignupForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(signup, undefined);
  const timezone = useSyncExternalStore(noopSubscribe, browserTimezone, () => "UTC");

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="timezone" value={timezone} />
      <FormAlert state={state} />
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="name">Full name</FieldLabel>
          <Input id="name" name="name" autoComplete="name" placeholder="Ada Lovelace" defaultValue={state?.fields?.name} maxLength={80} required autoFocus />
        </Field>
        <Field>
          <FieldLabel htmlFor="email">Work email</FieldLabel>
          <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com" defaultValue={state?.fields?.email} maxLength={254} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <PasswordInput id="password" name="password" autoComplete="new-password" meter required />
        </Field>
      </FieldGroup>
      <SubmitButton pending={pending}>Create account</SubmitButton>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}

/* ─── Verify email ───────────────────────────────────────────────────────── */

export function VerifyForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(verifyEmail, undefined);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <div className="space-y-6">
      <form ref={formRef} action={action} className="space-y-5">
        <input type="hidden" name="email" value={email} />
        <FormAlert state={state} />
        <Field>
          <FieldLabel htmlFor="code" className="sr-only">
            Verification code
          </FieldLabel>
          <CodeInput
            disabled={pending || !email}
            invalid={Boolean(state?.error)}
            onComplete={() => formRef.current?.requestSubmit()}
          />
        </Field>
        <SubmitButton pending={pending}>Verify email</SubmitButton>
      </form>
      <ResendCodeButton email={email} purpose="verify_email" />
    </div>
  );
}

/* ─── Forgot password ────────────────────────────────────────────────────── */

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(forgotPassword, undefined);
  return (
    <form action={action} className="space-y-5">
      <FormAlert state={state} />
      <Field>
        <FieldLabel htmlFor="email">Email</FieldLabel>
        <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com" defaultValue={state?.fields?.email} required autoFocus />
        <FieldDescription>If an account exists for this address, we&apos;ll email it a 6-digit code.</FieldDescription>
      </Field>
      <SubmitButton pending={pending}>Send reset code</SubmitButton>
      <p className="text-center text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

/* ─── Reset / set password ───────────────────────────────────────────────── */

export function ResetPasswordForm({ email: initialEmail }: { email: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(resetPassword, undefined);
  const [email, setEmail] = useState(state?.fields?.email ?? initialEmail);
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const mismatch = confirm.length > 0 && confirm !== pw;

  return (
    <div className="space-y-6">
      <form action={action} className="space-y-5">
        <FormAlert state={state} />
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="code">6-digit code</FieldLabel>
            <CodeInput disabled={pending} invalid={Boolean(state?.error)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">New password</FieldLabel>
            <PasswordInput id="password" name="password" autoComplete="new-password" meter value={pw} onValueChange={setPw} required />
          </Field>
          <Field data-invalid={mismatch || undefined}>
            <FieldLabel htmlFor="confirm">Confirm new password</FieldLabel>
            <PasswordInput
              id="confirm"
              name="confirm"
              autoComplete="new-password"
              value={confirm}
              onValueChange={setConfirm}
              aria-invalid={mismatch || undefined}
              required
            />
            {mismatch && <p className="text-xs text-destructive">The passwords don&apos;t match yet.</p>}
          </Field>
        </FieldGroup>
        <SubmitButton pending={pending}>Save password &amp; sign in</SubmitButton>
      </form>
      <ResendCodeButton email={email} purpose="reset_password" initialCooldown={0} />
    </div>
  );
}
