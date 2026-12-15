"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BadgeCheckIcon, CircleAlertIcon, InfinityIcon, ShieldCheckIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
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
import { SettingsFooter } from "@/components/settings/settings-section";
import { previewLicence, removeLicence, saveLicence, type LicencePreview } from "@/app/actions/licence";
import type { LicenceStatus, LicenceSummary } from "@/lib/license";
import { formatDay, planLabel } from "./format";

export type LicenceCardState = {
  status: LicenceStatus;
  summary: LicenceSummary | null;
  error: string | null;
  daysLeft: number | null;
  seatsUsed: number;
  host: string;
};

const STATUS: Record<LicenceStatus, { label: string; tone: "ok" | "warn" | "muted" }> = {
  none: { label: "Evaluation", tone: "muted" },
  valid: { label: "Active", tone: "ok" },
  expiring: { label: "Expiring soon", tone: "warn" },
  expired: { label: "Expired", tone: "warn" },
  invalid: { label: "Not valid", tone: "warn" },
  over_seats: { label: "Over seat limit", tone: "warn" },
};

function StatusBadge({ status }: { status: LicenceStatus }) {
  const s = STATUS[status];
  return (
    <Badge
      variant={s.tone === "ok" ? "secondary" : "outline"}
      className={
        s.tone === "ok"
          ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200"
          : s.tone === "warn"
            ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100"
            : ""
      }
    >
      {s.label}
    </Badge>
  );
}

function headline(summary: LicenceSummary, status: LicenceStatus): string {
  if (summary.perpetual) return `Lifetime free licence for ${summary.licensee}.`;
  if (summary.free) return `Free licence, granted by ${summary.licensee}.`;
  if (status === "expired") return `Licensed to ${summary.licensee} (expired).`;
  return `Licensed to ${summary.licensee}.`;
}

function statusLine(s: { status: LicenceStatus; summary: LicenceSummary | null; daysLeft: number | null; seatsUsed: number; error: string | null }) {
  const l = s.summary;
  switch (s.status) {
    case "expiring":
      return l?.free
        ? `This free licence ends on ${formatDay(l.expiresAt)}.`
        : `Expires on ${formatDay(l?.expiresAt)}, ${s.daysLeft && s.daysLeft > 1 ? `in ${s.daysLeft} days` : "very soon"}. Renew to keep receiving updates and support.`;
    case "expired":
      return `Expired on ${formatDay(l?.expiresAt)}. Everything keeps working; renew to keep receiving updates and support.`;
    case "over_seats":
      return `${s.seatsUsed} people have accounts but the licence covers ${l?.seats}. Adding new people is paused until you disable accounts or get more seats.`;
    case "invalid":
      return s.error ?? "This licence key isn't valid.";
    default:
      return null;
  }
}

function Details({ summary, seatsUsed }: { summary: LicenceSummary; seatsUsed: number }) {
  const rows: [string, React.ReactNode][] = [
    ["Licensee", summary.licensee],
    ["Plan", summary.perpetual ? "Lifetime free" : planLabel(summary.plan)],
    ["Seats", summary.seats === 0 ? `${seatsUsed} used · unlimited` : `${seatsUsed} of ${summary.seats} used`],
    ["Expires", summary.expiresAt ? formatDay(summary.expiresAt) : "Never"],
    ["Web address", summary.domains.length ? summary.domains.join(", ") : "Any (not locked to a domain)"],
    ["Issued", formatDay(summary.issuedAt)],
    ["Licence ID", <span key="id" className="font-mono text-xs">{summary.id}</span>],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LicenceCard({ state }: { state: LicenceCardState }) {
  const router = useRouter();
  const [editing, setEditing] = useState(state.status === "none");
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<LicencePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [pending, start] = useTransition();
  const installed = state.status !== "none";
  const line = statusLine(state);

  const check = () =>
    start(async () => {
      setError(null);
      setPreview(null);
      const res = await previewLicence(token);
      if (res.ok) setPreview(res);
      else setError(res.error);
    });

  const install = () =>
    start(async () => {
      const res = await saveLicence(token);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success("Licence installed.");
      setToken("");
      setPreview(null);
      setEditing(false);
      router.refresh();
    });

  const remove = () =>
    start(async () => {
      const res = await removeLicence();
      setConfirmRemove(false);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Licence removed. This copy is now in evaluation mode.");
      setEditing(true);
      router.refresh();
    });

  return (
    <Card className="gap-0 py-0" data-testid="licence-card">
      <CardHeader className="pt-6">
        <CardTitle className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
          <BadgeCheckIcon className="size-4 text-primary" aria-hidden />
          Licence
          <StatusBadge status={state.status} />
        </CardTitle>
        <CardDescription>
          {installed
            ? "Your licence key is checked on this server. Nothing is sent anywhere."
            : "Unlicensed copy — evaluation. Everything works; add the licence key from your supplier to register this copy."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 pt-5 pb-6">
        {state.summary && (
          <div className="grid gap-4">
            <p className="flex items-start gap-2 text-sm font-medium" data-testid="licence-headline">
              {state.summary.perpetual && <InfinityIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />}
              <span>
                {headline(state.summary, state.status)}
                {state.summary.perpetual && (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    Never expires. Works fully offline and cannot be revoked or switched off remotely.
                  </span>
                )}
              </span>
            </p>
            {line && (
              <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-500/10 dark:text-amber-100">
                <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                {line}
              </p>
            )}
            <Details summary={state.summary} seatsUsed={state.seatsUsed} />
          </div>
        )}
        {!state.summary && state.status === "invalid" && (
          <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-500/10 dark:text-amber-100">
            <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {line}
          </p>
        )}

        {editing && (
          <div className="grid gap-4">
            <Field>
              <FieldLabel htmlFor="licence-key">{installed ? "New licence key" : "Licence key"}</FieldLabel>
              <Textarea
                id="licence-key"
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  setPreview(null);
                  setError(null);
                }}
                placeholder="TTL1.…"
                rows={4}
                spellCheck={false}
                autoComplete="off"
                className="font-mono text-xs break-all"
              />
              <FieldDescription className="text-xs">Paste the whole key from your supplier&apos;s email. It starts with TTL1.</FieldDescription>
              {error && <FieldError>{error}</FieldError>}
            </Field>
            {preview && (
              <div className="grid gap-3 rounded-lg border bg-muted/30 p-4" data-testid="licence-preview">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  <ShieldCheckIcon className="size-4 text-primary" aria-hidden />
                  {preview.summary ? "Genuine licence key" : "Not a valid licence key"}
                  <StatusBadge status={preview.status} />
                </p>
                {statusLine({ ...preview }) && <p className="text-sm text-muted-foreground">{statusLine({ ...preview })}</p>}
                {preview.summary && <Details summary={preview.summary} seatsUsed={preview.seatsUsed} />}
              </div>
            )}
          </div>
        )}
      </CardContent>
      <SettingsFooter hint={installed ? `Checked for ${state.host}.` : undefined}>
        {installed && !editing && (
          <>
            <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)} disabled={pending}>
              Remove
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditing(true)} disabled={pending}>
              Replace licence
            </Button>
          </>
        )}
        {editing && (
          <>
            {installed && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing(false);
                  setToken("");
                  setPreview(null);
                  setError(null);
                }}
                disabled={pending}
              >
                Cancel
              </Button>
            )}
            {preview?.summary ? (
              <Button size="sm" onClick={install} disabled={pending}>
                {pending ? "Saving…" : installed ? "Replace licence" : "Install licence"}
              </Button>
            ) : (
              <Button size="sm" onClick={check} disabled={pending || !token.trim()}>
                {pending ? "Checking…" : "Check key"}
              </Button>
            )}
          </>
        )}
      </SettingsFooter>

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the licence?</AlertDialogTitle>
            <AlertDialogDescription>
              This copy goes back to evaluation mode. Nothing else changes: everyone keeps working and no data is touched. Keep the key
              so you can paste it again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                remove();
              }}
              disabled={pending}
            >
              Remove licence
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
