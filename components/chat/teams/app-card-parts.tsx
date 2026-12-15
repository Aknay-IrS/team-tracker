"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckIcon, CircleAlertIcon, CopyIcon, UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Read-only value with a Copy button. */
export function CopyField({ id, value }: { id: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2">
      <Input id={id} value={value} readOnly className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 shrink-0"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            toast.error("Couldn't copy. Select the text and copy it instead.");
          }
        }}
      >
        {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

export function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        "rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium",
        active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
      )}
    >
      {active ? "On" : "Off"}
    </span>
  );
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : null);

/** Connected-people count, last delivery and last error. */
export function DeliveryStatus({
  linkedUsers,
  lastSentAt,
  lastError,
  lastErrorAt,
}: {
  linkedUsers: number;
  lastSentAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
}) {
  return (
    <div className="grid gap-2 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
        <UsersIcon className="size-4" aria-hidden />
        <span>
          <strong className="font-medium text-foreground">{linkedUsers}</strong> {linkedUsers === 1 ? "person" : "people"} connected
        </span>
        {lastSentAt && <span>· last message sent {when(lastSentAt)}</span>}
      </p>
      {lastError && (
        <p role="status" className="flex gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="break-words">
            {lastError}
            {lastErrorAt && <span className="text-xs text-destructive/80"> ({when(lastErrorAt)})</span>}
          </span>
        </p>
      )}
    </div>
  );
}

export function ResultNote({ result }: { result: { ok: boolean; text: string } | null }) {
  if (!result) return null;
  return (
    <p
      role={result.ok ? "status" : "alert"}
      className={cn(
        "rounded-md border px-3 py-2 text-sm break-words",
        result.ok ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5 text-destructive",
      )}
    >
      {result.text}
    </p>
  );
}

export function SetupSteps({ steps }: { steps: React.ReactNode[] }) {
  return (
    <div className="rounded-md bg-muted/40 p-3.5 text-sm">
      <p className="mb-2 font-medium">Set up</p>
      <ol className="list-decimal space-y-1.5 pl-4 text-muted-foreground">
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
    </div>
  );
}
