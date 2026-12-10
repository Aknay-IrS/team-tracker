"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { EyeIcon, EyeOffIcon, LogOutIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { changePassword, signOutOtherSessions } from "@/app/actions/account";
import { cn } from "@/lib/utils";
import { SettingsFooter } from "@/components/settings/settings-section";

/** Mirrors the server rule (10+ chars, 3 of 4 classes) and adds a rough strength estimate. */
function strength(pw: string) {
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const meetsRule = pw.length >= 10 && classes >= 3;
  let score = 0;
  if (pw.length >= 10) score++;
  if (pw.length >= 14) score++;
  if (classes >= 3) score++;
  if (pw.length >= 18 && classes === 4) score++;
  if (/(.)\1{2,}/.test(pw) || /^(password|qwerty|123456)/i.test(pw)) score = Math.max(0, score - 2);
  if (!meetsRule) score = Math.min(score, 1);
  const labels = ["Too weak", "Weak", "Fair", "Strong", "Excellent"];
  return { score, label: pw ? labels[score] : "", meetsRule };
}

function StrengthMeter({ value }: { value: string }) {
  const s = strength(value);
  const color = ["bg-destructive", "bg-destructive", "bg-warning", "bg-success", "bg-success"][s.score];
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cn("h-1.5 flex-1 rounded-full bg-muted transition-colors", value && i < Math.max(1, s.score) && color)} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {value ? s.label : "At least 10 characters, mixing three of: lowercase, uppercase, numbers, symbols."}
      </p>
    </div>
  );
}

function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required
        maxLength={256}
        className="pr-10"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground"
        aria-label={show ? "Hide password" : "Show password"}
      >
        {show ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
      </button>
    </div>
  );
}

export function SecurityCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [signingOut, startSignOut] = useTransition();

  const mismatch = confirm.length > 0 && confirm !== next;
  const canSubmit = current && strength(next).meetsRule && next === confirm && !pending;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await changePassword({ current, next, confirm });
      if (res.ok) {
        toast.success("Password changed", { description: "Your other sessions were signed out." });
        setCurrent("");
        setNext("");
        setConfirm("");
      } else setError(res.error);
    });
  }

  return (
    <>
      <Card className="gap-0 py-0">
        <form onSubmit={submit} aria-labelledby="pw-heading" className="contents">
          <CardContent className="py-6">
            <h3 id="pw-heading" className="mb-4 text-sm font-medium">
              Change password
            </h3>
            <FieldGroup className="gap-6">
              <Field className="gap-2">
                <FieldLabel htmlFor="pw-current">Current password</FieldLabel>
                <PasswordInput id="pw-current" value={current} onChange={setCurrent} autoComplete="current-password" />
              </Field>
              <Field className="gap-2">
                <FieldLabel htmlFor="pw-next">New password</FieldLabel>
                <PasswordInput id="pw-next" value={next} onChange={setNext} autoComplete="new-password" />
                <StrengthMeter value={next} />
              </Field>
              <Field data-invalid={mismatch || undefined} className="gap-2">
                <FieldLabel htmlFor="pw-confirm">Confirm new password</FieldLabel>
                <PasswordInput id="pw-confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" />
                {mismatch && <FieldDescription className="text-xs text-destructive">The passwords don&apos;t match.</FieldDescription>}
              </Field>
              {error && <FieldError>{error}</FieldError>}
            </FieldGroup>
          </CardContent>
          <SettingsFooter hint="Changing your password signs you out on every other device.">
            <Button type="submit" size="sm" disabled={!canSubmit}>
              {pending ? "Updating…" : "Change password"}
            </Button>
          </SettingsFooter>
        </form>
      </Card>

      <Card className="flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">Other sessions</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Signed in on a shared or lost device? End every session except this one.
          </p>
        </div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm" className="self-start sm:self-auto" disabled={signingOut}>
              <LogOutIcon data-icon="inline-start" />
              Sign out other sessions
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Sign out everywhere else?</AlertDialogTitle>
              <AlertDialogDescription>
                Every other browser and device will need to sign in again. This one stays signed in.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() =>
                  startSignOut(async () => {
                    const res = await signOutOtherSessions();
                    if (res.ok) toast.success("Other sessions signed out");
                    else toast.error(res.error);
                  })
                }
              >
                Sign out others
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Card>
    </>
  );
}
