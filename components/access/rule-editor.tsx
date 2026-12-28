"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckIcon, Loader2Icon, PlusIcon, UsersIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { NavRule } from "@/lib/nav-items";
import type { GroupView } from "@/app/actions/access";
import { cn } from "@/lib/utils";

export type Person = { id: string; name: string; email: string };
export type Subject = { kind: "user" | "group"; id: string };

const same = (a: Subject, b: Subject) => a.kind === b.kind && a.id === b.id;

/** Chips plus a searchable list of groups and people. */
export function SubjectPicker({
  value,
  onChange,
  groups,
  people,
  label,
  disabled,
}: {
  value: Subject[];
  onChange: (next: Subject[]) => void;
  groups: Pick<GroupView, "id" | "name" | "memberIds">[];
  people: Person[];
  label: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const nameOf = (s: Subject) =>
    s.kind === "group" ? (groups.find((g) => g.id === s.id)?.name ?? "Deleted group") : (people.find((p) => p.id === s.id)?.name ?? "Former user");
  const toggle = (s: Subject) => onChange(value.some((v) => same(v, s)) ? value.filter((v) => !same(v, s)) : [...value, s]);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((s) => (
        <span
          key={`${s.kind}:${s.id}`}
          className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/50 py-0.5 pr-0.5 pl-1.5 text-xs"
        >
          {s.kind === "group" && <UsersIcon className="size-3 text-muted-foreground" aria-label="Group" />}
          <span className="truncate">{nameOf(s)}</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => toggle(s)}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={`Remove ${nameOf(s)} from ${label}`}
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" disabled={disabled} aria-label={`Add to ${label}`}>
            <PlusIcon /> {value.length ? "Add" : "Pick groups or people"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search groups and people…" />
            <CommandList>
              <CommandEmpty>Nobody matches.</CommandEmpty>
              {groups.length > 0 && (
                <CommandGroup heading="Groups">
                  {groups.map((g) => {
                    const s: Subject = { kind: "group", id: g.id };
                    const on = value.some((v) => same(v, s));
                    return (
                      <CommandItem key={g.id} value={`group ${g.name}`} onSelect={() => toggle(s)}>
                        <UsersIcon />
                        <span className="flex-1 truncate">{g.name}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">{g.memberIds.length}</span>
                        <CheckIcon className={cn("size-4", !on && "invisible")} />
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              )}
              <CommandGroup heading="People">
                {people.map((p) => {
                  const s: Subject = { kind: "user", id: p.id };
                  const on = value.some((v) => same(v, s));
                  return (
                    <CommandItem key={p.id} value={`person ${p.name} ${p.email}`} onSelect={() => toggle(s)}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{p.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{p.email}</span>
                      </span>
                      <CheckIcon className={cn("size-4", !on && "invisible")} />
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * One menu item or section: on/off, who sees it (everyone or only some), and who it is hidden from.
 * Saves on its own.
 */
export function RuleRow({
  label,
  hint,
  rule,
  groups,
  people,
  onSave,
  testId,
}: {
  label: string;
  hint?: string;
  rule: NavRule;
  groups: GroupView[];
  people: Person[];
  onSave: (rule: NavRule) => Promise<{ ok: true } | { ok: false; error: string }>;
  testId?: string;
}) {
  const [draft, setDraft] = useState(rule);
  const [only, setOnly] = useState(rule.allow.length > 0);
  const [pending, start] = useTransition();
  const dirty =
    draft.enabled !== rule.enabled ||
    JSON.stringify(only ? draft.allow : []) !== JSON.stringify(rule.allow) ||
    JSON.stringify(draft.deny) !== JSON.stringify(rule.deny);

  function save() {
    const next: NavRule = { ...draft, allow: only ? draft.allow : [] };
    if (only && !next.allow.length) {
      toast.error(`Pick who can see ${label}, or choose Everyone.`);
      return;
    }
    start(async () => {
      const res = await onSave(next);
      if (res.ok) toast.success(`${label} saved`);
      else toast.error(res.error);
    });
  }

  return (
    <li className="space-y-3 px-4 py-3.5" data-testid={testId}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{label}</p>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          {draft.enabled ? "On" : "Off"}
          <Switch
            checked={draft.enabled}
            onCheckedChange={(v) => setDraft({ ...draft, enabled: v })}
            aria-label={`${label} on or off`}
          />
        </label>
      </div>
      {draft.enabled && (
        <div className="grid gap-3 sm:grid-cols-[7rem_1fr] sm:items-start">
          <span className="pt-1 text-xs font-medium text-muted-foreground">Who sees it</span>
          <div className="space-y-2">
            <div role="radiogroup" aria-label={`Who sees ${label}`} className="inline-flex rounded-md border p-0.5 text-xs">
              {[
                { v: false, t: "Everyone" },
                { v: true, t: "Only…" },
              ].map((o) => (
                <button
                  key={o.t}
                  type="button"
                  role="radio"
                  aria-checked={only === o.v}
                  onClick={() => setOnly(o.v)}
                  className={cn(
                    "rounded-[4px] px-2.5 py-1 font-medium text-muted-foreground",
                    only === o.v && "bg-primary text-primary-foreground",
                  )}
                >
                  {o.t}
                </button>
              ))}
            </div>
            {only && (
              <SubjectPicker
                value={draft.allow}
                onChange={(allow) => setDraft({ ...draft, allow })}
                groups={groups}
                people={people}
                label={`who sees ${label}`}
              />
            )}
          </div>
          <span className="pt-1 text-xs font-medium text-muted-foreground">Hidden from</span>
          <SubjectPicker
            value={draft.deny}
            onChange={(deny) => setDraft({ ...draft, deny })}
            groups={groups}
            people={people}
            label={`hidden from ${label}`}
          />
        </div>
      )}
      {dirty && (
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(rule);
              setOnly(rule.allow.length > 0);
            }}
          >
            Cancel
          </Button>
          <Button size="sm" onClick={save} disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />}
            Save
          </Button>
        </div>
      )}
    </li>
  );
}

export const emptyRule = (item: string): NavRule => ({ item, enabled: true, allow: [], deny: [] });
