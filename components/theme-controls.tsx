"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const ACCENTS = [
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
    () => document.documentElement.dataset.accent ?? "indigo",
    () => "indigo",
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
    <div className={cn("flex flex-wrap gap-2", className)} role="radiogroup" aria-label="Accent colour">
      {ACCENTS.map((a) => (
        <button
          key={a.id}
          type="button"
          role="radio"
          aria-checked={accent === a.id}
          aria-label={a.label}
          title={a.label}
          onClick={() => setAccent(a.id)}
          className="grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-background transition focus-visible:ring-2 focus-visible:ring-ring aria-checked:ring-2 aria-checked:ring-foreground/40"
          style={{ background: a.swatch }}
        >
          {accent === a.id && <CheckIcon className="size-4 text-white" />}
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
    <div className="inline-flex rounded-lg border bg-muted/40 p-1" role="radiogroup" aria-label="Theme">
      {modes.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={mounted && theme === m.id}
          onClick={() => setTheme(m.id)}
          className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground transition aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-sm"
        >
          <m.icon className="size-3.5" />
          {m.label}
        </button>
      ))}
    </div>
  );
}
