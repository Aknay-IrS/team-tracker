"use client";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SettingsFooter } from "@/components/settings/settings-section";
import { cn } from "@/lib/utils";
import { BuddyFigure } from "./figure";
import { CHARACTERS } from "./characters";
import { FREQS, SHOW_EVENT, saveBuddy, useBuddySettings } from "./store";

/** Settings → Desk buddy: how often it appears and which character. Saved per device. */
export function BuddySettingsCard({ allowed }: { allowed: boolean }) {
  const { freq, character, reducedMotion } = useBuddySettings();
  const disabled = !allowed;

  return (
    <Card className="gap-0 divide-y py-0">
      {disabled && (
        <p className="px-6 py-4 text-sm text-muted-foreground" role="status">
          Your administrator has turned the desk buddy off.
        </p>
      )}
      <div className={cn("space-y-3 px-6 py-5", disabled && "opacity-60")}>
        <div className="min-w-0">
          <p className="text-sm font-medium">How often</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {reducedMotion
              ? "Your device asks for reduced motion, so the buddy is off unless you choose how often here."
              : "It never blocks clicks or typing, and stays away while a dialog is open."}
          </p>
        </div>
        <div className="inline-flex flex-wrap gap-0.5 rounded-lg border bg-muted p-0.5" role="radiogroup" aria-label="How often">
          {FREQS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={freq === f.id}
              disabled={disabled}
              onClick={() => saveBuddy({ freq: f.id })}
              className={cn(
                "flex h-7 items-center rounded-md px-3 text-[13px] font-medium text-muted-foreground transition-colors outline-none",
                "hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none",
                "aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-xs aria-checked:ring-1 aria-checked:ring-border",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className={cn("space-y-3 px-6 py-5", disabled && "opacity-60")}>
        <p className="text-sm font-medium">Character</p>
        <div role="radiogroup" aria-label="Character" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {CHARACTERS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={character === c.id}
              disabled={disabled}
              onClick={() => saveBuddy({ character: c.id })}
              className={cn(
                "flex min-w-0 flex-col items-center gap-2 rounded-lg border bg-card px-1.5 pt-4 pb-2 transition-colors outline-none",
                "hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                "disabled:pointer-events-none",
                character === c.id && "border-primary bg-primary/5 ring-1 ring-primary hover:border-primary hover:bg-primary/5",
              )}
            >
              <BuddyFigure character={c.id} mode="walk" className="bd-preview text-foreground/80" />
              <span className="w-full truncate text-center text-xs text-muted-foreground">{c.label}</span>
            </button>
          ))}
        </div>
      </div>
      <SettingsFooter hint="Saved on this device.">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => window.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: { character } }))}
        >
          Show me now
        </Button>
      </SettingsFooter>
    </Card>
  );
}
