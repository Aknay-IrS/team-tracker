"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { KeyRoundIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsFooter } from "@/components/settings/settings-section";
import { createApiToken, revokeApiToken } from "@/app/actions/api-tokens";
import type { TokenView } from "@/lib/api/tokens";
import { SecretReveal } from "./secret-reveal";
import { scopeLabel, When } from "./format";

const MAX = 20;

export function TokensManager({ initial }: { initial: TokenView[] }) {
  const [tokens, setTokens] = useState(initial);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<TokenView | null>(null);
  const [pending, start] = useTransition();
  const live = tokens.filter((t) => !t.expired).length;

  function revoke() {
    const t = revoking;
    if (!t) return;
    start(async () => {
      const res = await revokeApiToken(t.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setTokens((list) => list.filter((x) => x.id !== t.id));
      setRevoking(null);
      toast.success("Token revoked");
    });
  }

  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-0">
        {tokens.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <KeyRoundIcon className="size-5 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">No tokens yet</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Create a token to read and update your tasks from scripts, spreadsheets or other tools.
            </p>
          </div>
        ) : (
          <ul className="divide-y" aria-label="Your API tokens">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{t.name}</span>
                    <Badge variant="secondary">{scopeLabel(t.scopes)}</Badge>
                    {t.expired && <Badge variant="destructive">Expired</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{t.prefix}_…</span> · Created <When iso={t.createdAt} /> · Last used{" "}
                    {t.lastUsedAt ? <When iso={t.lastUsedAt} time /> : "never"} ·{" "}
                    {t.expiresAt ? (
                      <>
                        {t.expired ? "Expired" : "Expires"} <When iso={t.expiresAt} />
                      </>
                    ) : (
                      "No expiry"
                    )}
                  </p>
                </div>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRevoking(t)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <SettingsFooter hint={<>Send it as <span className="font-mono">Authorization: Bearer tt_…</span>. Up to {MAX} tokens.</>}>
        <Button size="sm" onClick={() => setCreating(true)} disabled={live >= MAX}>
          <PlusIcon /> New token
        </Button>
      </SettingsFooter>

      <CreateTokenDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(view) => setTokens((list) => [view, ...list])}
      />

      <AlertDialog open={!!revoking} onOpenChange={(o) => !o && !pending && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke “{revoking?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Anything using this token stops working right away. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={(e) => {
                e.preventDefault();
                revoke();
              }}
            >
              {pending ? "Revoking…" : "Revoke token"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function CreateTokenDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (view: TokenView) => void;
}) {
  const [name, setName] = useState("");
  const [access, setAccess] = useState<"read" | "write">("read");
  const [expiry, setExpiry] = useState<"30" | "90" | "365" | "never">("90");
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function reset() {
    setName("");
    setAccess("read");
    setExpiry("90");
    setError(null);
    setToken(null);
  }

  function close(o: boolean) {
    if (pending) return;
    onOpenChange(o);
    if (!o) setTimeout(reset, 200);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await createApiToken({ name, access, expiry });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setToken(res.token);
      onCreated(res.view);
    });
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        {token ? (
          <div className="grid gap-6">
            <DialogHeader>
              <DialogTitle>Your new token</DialogTitle>
              <DialogDescription>It works like your password for the API. Don&apos;t share it or put it in code you publish.</DialogDescription>
            </DialogHeader>
            <SecretReveal value={token} label="API token" />
            <DialogFooter>
              <Button onClick={() => close(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-6">
            <DialogHeader>
              <DialogTitle>New API token</DialogTitle>
              <DialogDescription>The token can do what you can do in Team Tracker, limited to the access you pick.</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="token-name">Name</FieldLabel>
                <Input
                  id="token-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Reporting script"
                  maxLength={60}
                  required
                  autoFocus
                />
                <FieldDescription className="text-xs">So you can tell your tokens apart later.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="token-access">Access</FieldLabel>
                <Select value={access} onValueChange={(v) => setAccess(v as "read" | "write")}>
                  <SelectTrigger id="token-access" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="read">Read only</SelectItem>
                    <SelectItem value="write">Read and write</SelectItem>
                  </SelectContent>
                </Select>
                <FieldDescription className="text-xs">
                  Read and write can create, edit and delete tasks and add comments, as you.
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="token-expiry">Expires</FieldLabel>
                <Select value={expiry} onValueChange={(v) => setExpiry(v as typeof expiry)}>
                  <SelectTrigger id="token-expiry" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">In 30 days</SelectItem>
                    <SelectItem value="90">In 90 days</SelectItem>
                    <SelectItem value="365">In 1 year</SelectItem>
                    <SelectItem value="never">Never</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {error && <FieldError>{error}</FieldError>}
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => close(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !name.trim()}>
                {pending ? "Creating…" : "Create token"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
