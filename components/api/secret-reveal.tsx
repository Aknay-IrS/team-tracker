"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckIcon, CopyIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A one-time secret with a Copy button and a "you won't see it again" note. */
export function SecretReveal({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it yourself.");
    }
  }
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex items-stretch gap-2">
        <code
          className="min-w-0 flex-1 rounded-md border bg-muted/50 px-3 py-2 font-mono text-xs break-all select-all"
          aria-label={label}
          tabIndex={0}
        >
          {value}
        </code>
        <Button type="button" variant="outline" size="icon" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <TriangleAlertIcon className="mt-px size-3.5 shrink-0 text-warning" aria-hidden />
        Copy it now and keep it somewhere safe. You won&apos;t be able to see it again.
      </p>
    </div>
  );
}
