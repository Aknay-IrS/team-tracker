"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const ACCENTS = [
  { id: "blue", label: "Blue", swatch: "oklch(0.53 0.2 259)" },
  { id: "indigo", label: "Indigo", swatch: "oklch(0.5 0.19 277)" },
  { id: "ocean", label: "Ocean", swatch: "oklch(0.5 0.15 240)" },
  { id: "teal", label: "Teal", swatch: "oklch(0.5 0.11 185)" },
  { id: "forest", label: "Forest", swatch: "oklch(0.5 0.13 155)" },
  { id: "amber", label: "Amber", swatch: "oklch(0.55 0.15 60)" },
  { id: "rose", label: "Rose", swatch: "oklch(0.52 0.18 12)" },
  { id: "graphite", label: "Graphite", swatch: "oklch(0.4 0.02 275)" },
] as const;

const accentListeners = new Set<() => void>();
const subscribeAccent = (cb: () => void) => {
  accentListeners.add(cb);
  return () => accentListeners.delete(cb);
};
const noopSubscribe = () => () => {};

/** True after hydration (server snapshot false), without setState-in-effect. */
const useMounted = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

export function useAccent() {
  const accent = useSyncExternalStore(
    subscribeAccent,
    () => document.documentElement.dataset.accent ?? "blue",
    () => "blue",
  );
  const setAccent = (id: string) => {
    if (!ACCENTS.some((a) => a.id === id)) return;
    document.documentElement.dataset.accent = id;
    try {
      localStorage.setItem("tt-accent", id);
    } catch {}
    accentListeners.forEach((l) => l());
  };
  return { accent, setAccent };
}

export function AccentPicker({ className }: { className?: string }) {
  const { accent, setAccent } = useAccent();
  return (
    <div className={cn("flex flex-wrap items-center gap-2.5", className)} role="radiogroup" aria-label="Accent colour">
      {ACCENTS.map((a) => (
        <button
          key={a.id}
          type="button"
          role="radio"
          aria-checked={accent === a.id}
          aria-label={a.label}
          title={a.label}
          onClick={() => setAccent(a.id)}
          className={cn(
            "grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-card transition-[box-shadow,transform] outline-none",
            "shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] hover:scale-110 aria-checked:ring-2 aria-checked:hover:scale-100",
            "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
          )}
          // The selected ring takes the swatch's own colour.
          style={{ background: a.swatch, ["--tw-ring-color" as string]: a.swatch }}
        >
          {accent === a.id && <CheckIcon className="size-3.5 text-white" strokeWidth={3} aria-hidden />}
        </button>
      ))}
    </div>
  );
}

export function ThemeModePicker() {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const modes = [
    { id: "light", label: "Light", icon: SunIcon },
    { id: "dark", label: "Dark", icon: MoonIcon },
    { id: "system", label: "System", icon: MonitorIcon },
  ];
  return (
    <div className="inline-flex gap-0.5 rounded-lg border bg-muted p-0.5" role="radiogroup" aria-label="Theme">
      {modes.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={mounted && theme === m.id}
          onClick={() => setTheme(m.id)}
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium text-muted-foreground transition-colors outline-none",
            "hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            "aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-xs aria-checked:ring-1 aria-checked:ring-border",
          )}
        >
          <m.icon className="size-3.5" aria-hidden />
          {m.label}
        </button>
      ))}
    </div>
  );
}
