"use client";

import { useState } from "react";
import { PlusIcon } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PROJECT_COLORS, type ProjectColor } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { labelDot } from "./label-chip";

export type PickerLabel = { id: string; name: string; color: string };

/**
 * Searchable label picker with inline creation. Selecting a label toggles it;
 * typing a new name offers "Create …" with a colour choice.
 */
export function LabelPicker({
  labels,
  selectedIds,
  onToggle,
  onCreate,
  disabled,
  children,
}: {
  labels: PickerLabel[];
  selectedIds: string[];
  onToggle: (label: PickerLabel, selected: boolean) => void;
  onCreate: (name: string, color: ProjectColor) => void;
  disabled?: boolean;
  /** The trigger (rendered with `asChild`). */
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [color, setColor] = useState<ProjectColor>(PROJECT_COLORS[labels.length % PROJECT_COLORS.length]);
  const name = query.trim().slice(0, 40);
  const exact = labels.some((l) => l.name.toLowerCase() === name.toLowerCase());
  const selected = new Set(selectedIds);
  const visible = name ? labels.filter((l) => l.name.toLowerCase().includes(name.toLowerCase())) : labels;

  function create() {
    if (!name || exact) return;
    onCreate(name, color);
    setQuery("");
    setColor(PROJECT_COLORS[(labels.length + 1) % PROJECT_COLORS.length]);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery("");
      }}
    >
      <PopoverTrigger asChild disabled={disabled}>
        {children}
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command label="Label name" shouldFilter={false}>
          <CommandInput placeholder="Find or create a label…" value={query} onValueChange={setQuery} maxLength={40} />
          <CommandList>
            <CommandEmpty className="py-3 text-xs text-muted-foreground">{name ? "No matching labels." : "No labels yet. Type a name to create one."}</CommandEmpty>
            {visible.length > 0 && (
              <CommandGroup>
                {visible.map((l) => (
                  <CommandItem
                    key={l.id}
                    value={l.id}
                    data-checked={selected.has(l.id)}
                    onSelect={() => onToggle(l, !selected.has(l.id))}
                  >
                    <span className={cn("size-2 shrink-0 rounded-full", labelDot(l.color))} aria-hidden />
                    <span className="truncate">{l.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {name && !exact && (
              <CommandGroup>
                <CommandItem value={`__create ${name}`} onSelect={create}>
                  <PlusIcon aria-hidden />
                  <span className="truncate">
                    Create <span className="font-medium">“{name}”</span>
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
          {name && !exact && (
            <div className="border-t px-3 py-2">
              <p className="mb-1.5 text-[11px] text-muted-foreground" id="label-colour-heading">
                Colour for the new label
              </p>
              <div role="radiogroup" aria-labelledby="label-colour-heading" className="flex flex-wrap gap-1">
                {PROJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={color === c}
                    aria-label={c}
                    onClick={() => setColor(c)}
                    className={cn(
                      "grid size-5 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      color === c && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-popover",
                    )}
                  >
                    <span className={cn("size-3.5 rounded-full", labelDot(c))} aria-hidden />
                  </button>
                ))}
              </div>
            </div>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
