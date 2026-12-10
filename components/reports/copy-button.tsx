"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers without async clipboard permission.
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

/** Copies plain text (Slack-friendly) to the clipboard. */
export function CopyButton({
  text,
  label = "Copy as text",
  srLabel,
  variant = "outline",
  size = "sm",
  iconOnly = false,
}: {
  text: string;
  label?: string;
  srLabel?: string;
  variant?: "outline" | "ghost" | "default" | "secondary";
  size?: "sm" | "default" | "icon-sm" | "icon";
  iconOnly?: boolean;
}) {
  const [done, setDone] = useState(false);
  const Icon = done ? CheckIcon : CopyIcon;
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      aria-label={srLabel ?? label}
      title={iconOnly ? (srLabel ?? label) : undefined}
      onClick={async () => {
        if (await copy(text)) {
          setDone(true);
          toast.success("Copied to clipboard");
          setTimeout(() => setDone(false), 1600);
        } else {
          toast.error("Couldn't copy. Select the text manually.");
        }
      }}
    >
      <Icon />
      {!iconOnly && label}
    </Button>
  );
}
