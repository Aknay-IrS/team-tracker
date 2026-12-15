"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckIcon, ChevronRightIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Read-only value with a Copy button (redirect URIs, entity IDs, …). */
export function CopyField({ id, value, label }: { id: string; value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2">
      <Input id={id} value={value} readOnly className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 shrink-0"
        aria-label={label ? `Copy ${label}` : undefined}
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

export function StatusBadge({ active, text }: { active: boolean; text?: string }) {
  return (
    <span
      className={cn(
        "rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium",
        active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
      )}
    >
      {text ?? (active ? "On" : "Off")}
    </span>
  );
}

export function CheckResult({ result }: { result: { ok: boolean; text: string } | null }) {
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

/** Per-provider setup guides as a list of disclosure rows (keyboard accessible via <details>). */
export function SetupGuides({ guides }: { guides: { name: string; steps: React.ReactNode[] }[] }) {
  return (
    <div className="rounded-md bg-muted/40 p-3.5 text-sm">
      <p className="mb-2 font-medium">Set up</p>
      <div className="divide-y rounded-md border bg-background">
        {guides.map((g) => (
          <details key={g.name} className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 font-medium outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
              <ChevronRightIcon className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
              {g.name}
            </summary>
            <ol className="list-decimal space-y-1.5 px-3 pt-0.5 pb-3 pl-8 break-words text-muted-foreground [&_code]:break-all">
              {g.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </details>
        ))}
      </div>
    </div>
  );
}
