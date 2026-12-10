"use client";

import { useEffect, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { AlertCircleIcon, CheckCircle2Icon, EyeIcon, EyeOffIcon, Loader2Icon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";
import { cn } from "@/lib/utils";
import { resendCode, type FormState } from "@/app/actions/auth";

export function FormAlert({ state }: { state: FormState }) {
  if (state?.error) {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertDescription>{state.error}</AlertDescription>
      </Alert>
    );
  }
  if (state?.message) {
    return (
      <Alert>
        <CheckCircle2Icon />
        <AlertDescription>{state.message}</AlertDescription>
      </Alert>
    );
  }
  return null;
}

export function SubmitButton({ children, pending, className }: { children: React.ReactNode; pending?: boolean; className?: string }) {
  const status = useFormStatus();
  const busy = pending ?? status.pending;
  return (
    <Button type="submit" size="lg" className={cn("w-full", className)} disabled={busy} aria-busy={busy}>
      {busy && <Loader2Icon className="animate-spin" />}
      {children}
    </Button>
  );
}

/* ─── Password with show/hide + strength meter ───────────────────────────── */

/** Mirrors lib/password.ts passwordProblems (UX only; the server re-checks). */
export function passwordScore(pw: string) {
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const lengthOk = pw.length >= 10;
  const valid = lengthOk && classes >= 3 && pw.length <= 256;
  let score = 0;
  if (pw.length >= 6) score++;
  if (lengthOk) score++;
  if (classes >= 3) score++;
  if (valid && (pw.length >= 14 || classes === 4)) score++;
  return { score, valid, lengthOk, classes };
}

const STRENGTH = ["Too short", "Weak", "Fair", "Good", "Strong"];

export function PasswordInput({
  id,
  name,
  autoComplete,
  meter = false,
  value,
  onValueChange,
  ...rest
}: {
  id: string;
  name: string;
  autoComplete: "current-password" | "new-password";
  meter?: boolean;
  value?: string;
  onValueChange?: (v: string) => void;
} & Omit<React.ComponentProps<"input">, "type" | "value" | "onChange">) {
  const [show, setShow] = useState(false);
  const [inner, setInner] = useState("");
  const pw = value ?? inner;
  const s = passwordScore(pw);

  return (
    <div className="space-y-2">
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          value={pw}
          onChange={(e) => (onValueChange ? onValueChange(e.target.value) : setInner(e.target.value))}
          className="pr-10"
          maxLength={256}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground transition hover:text-foreground"
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
        >
          {show ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
        </button>
      </div>
      {meter && (
        <div aria-live="polite">
          <div className="flex gap-1" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className={cn(
                  "h-1 flex-1 rounded-full bg-muted transition-colors",
                  pw && i < s.score && (s.score <= 1 ? "bg-destructive" : s.score === 2 ? "bg-warning" : "bg-success"),
                )}
              />
            ))}
          </div>
          <p className="mt-1.5 flex justify-between text-xs text-muted-foreground">
            <span>
              {!pw
                ? "10+ characters, mixing three of: lowercase, uppercase, numbers, symbols."
                : !s.lengthOk
                  ? `${10 - pw.length} more character${10 - pw.length === 1 ? "" : "s"} needed`
                  : s.classes < 3
                    ? "Add another kind of character (A–Z, 0–9 or a symbol)"
                    : "Looks good"}
            </span>
            {pw && <span className="font-medium">{STRENGTH[s.score]}</span>}
          </p>
        </div>
      )}
    </div>
  );
}

/* ─── 6-digit code ───────────────────────────────────────────────────────── */

export function CodeInput({
  name = "code",
  onComplete,
  disabled,
  invalid,
}: {
  name?: string;
  onComplete?: () => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <InputOTP
      id={name}
      name={name}
      maxLength={6}
      pattern="^[0-9]*$"
      inputMode="numeric"
      autoComplete="one-time-code"
      disabled={disabled}
      onComplete={onComplete}
      aria-invalid={invalid || undefined}
      containerClassName="justify-center"
      autoFocus
    >
      <InputOTPGroup>
        {[0, 1, 2].map((i) => (
          <InputOTPSlot key={i} index={i} className="size-12 text-lg" />
        ))}
      </InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup>
        {[3, 4, 5].map((i) => (
          <InputOTPSlot key={i} index={i} className="size-12 text-lg" />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}

/* ─── Resend with cooldown ───────────────────────────────────────────────── */

export function ResendCodeButton({
  email,
  purpose,
  initialCooldown = 60,
}: {
  email: string;
  purpose: "verify_email" | "reset_password";
  initialCooldown?: number;
}) {
  const [left, setLeft] = useState(initialCooldown);
  const [result, setResult] = useState<FormState>(undefined);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  const resend = () =>
    start(async () => {
      const fd = new FormData();
      fd.set("email", email);
      fd.set("purpose", purpose);
      const res = await resendCode(undefined, fd);
      setResult(res);
      setLeft(60);
    });

  return (
    <div className="space-y-3 text-center">
      <p className="text-sm text-muted-foreground">
        Didn&apos;t get it?{" "}
        <Button
          type="button"
          variant="link"
          className="h-auto p-0"
          disabled={pending || left > 0 || !email}
          onClick={resend}
        >
          {pending ? "Sending…" : left > 0 ? `Resend in ${left}s` : "Resend code"}
        </Button>
      </p>
      {result && <FormAlert state={result} />}
    </div>
  );
}
