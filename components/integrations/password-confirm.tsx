"use client";

import { useCallback, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export type ConfirmOutcome = { ok: true } | { ok: false; error: string; keepOpen?: boolean };

export type ConfirmRequest = {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** Optional checkboxes; their values are passed to `run`. */
  options?: { id: string; label: string; description?: string; defaultChecked?: boolean }[];
  /** Static note rendered above the fields. */
  note?: React.ReactNode;
  /** When set, the admin must also type this word (e.g. DELETE). */
  typeToConfirm?: string;
  run: (password: string, options: Record<string, boolean>) => Promise<ConfirmOutcome>;
};

/**
 * Re-enter-your-password dialog used before saving or switching anything on
 * the Integrations page. The password goes straight to the server action,
 * which verifies it against the stored Argon2id hash.
 */
export function usePasswordConfirm() {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const confirm = useCallback((r: ConfirmRequest) => {
    setReq(r);
    setChecked(Object.fromEntries((r.options ?? []).map((o) => [o.id, !!o.defaultChecked])));
    setPassword("");
    setTyped("");
    setError(null);
  }, []);

  const close = () => {
    if (pending) return;
    setReq(null);
    setPassword("");
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!req) return;
    setError(null);
    start(async () => {
      const res = await req.run(password, checked);
      if (res.ok) {
        setReq(null);
        setPassword("");
      } else {
        setError(res.error);
        setPassword("");
      }
    });
  }

  const blocked = !password || (req?.typeToConfirm ? typed !== req.typeToConfirm : false);

  const dialog = (
    <Dialog open={!!req} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        {req && (
          <form onSubmit={submit} className="grid gap-6">
            <DialogHeader>
              <DialogTitle>{req.title}</DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2">{req.description}</div>
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              {req.note}
              {req.options?.map((o) => (
                <Field key={o.id} orientation="horizontal">
                  <Checkbox
                    id={`integration-opt-${o.id}`}
                    checked={!!checked[o.id]}
                    onCheckedChange={(v) => setChecked((c) => ({ ...c, [o.id]: v === true }))}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor={`integration-opt-${o.id}`}>{o.label}</FieldLabel>
                    {o.description && <FieldDescription className="text-xs">{o.description}</FieldDescription>}
                  </FieldContent>
                </Field>
              ))}
              {req.typeToConfirm && (
                <Field>
                  <FieldLabel htmlFor="integration-confirm-word">
                    Type <span className="font-mono">{req.typeToConfirm}</span> to confirm
                  </FieldLabel>
                  <Input
                    id="integration-confirm-word"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="integration-confirm-password">Your password</FieldLabel>
                <Input
                  id="integration-confirm-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  required
                />
                <FieldDescription className="text-xs">For your security, confirm it&apos;s you before this change.</FieldDescription>
              </Field>
              {error && <FieldError className="whitespace-pre-line">{error}</FieldError>}
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={close} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" variant={req.destructive ? "destructive" : "default"} disabled={blocked || pending}>
                {pending ? "Working…" : req.confirmLabel}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );

  return { confirm, dialog };
}
