"use client";

import { useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STATUS_LABEL } from "@/lib/constants";
import type { MappingData } from "@/lib/import/engine";
import type { BaseStatus, ImportFieldKind, ImportMapping, SourceColumn, StatusTarget } from "@/lib/import/types";

/** `isNew` is UI state only ("+ New field…" was picked); the server matches fields by name either way. */
export type FieldTarget = NonNullable<ImportMapping["fields"]>[string] & { isNew?: boolean };

const NEW = "__new__";
const NONE = "__none__";
const BASES = Object.keys(STATUS_LABEL) as BaseStatus[];
export const KIND_LABEL: Record<ImportFieldKind, string> = { text: "Text", number: "Number", select: "Choice list", date: "Date" };
export const normName = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Amber note under a dropdown: a name that already exists. Not an error; the import can go on. */
export function Clash({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-[color-mix(in_oklch,var(--warning)_60%,black)] dark:text-warning" role="status">
      <TriangleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/* ─── Status → standard status, existing board column, or a new column ─── */

export function columnClash(t: StatusTarget, existing: MappingData["existing"]["columns"]) {
  if (typeof t === "string") return null;
  return existing.find((c) => normName(c.name) === normName(t.column)) ?? null;
}

export function StatusDestination({
  source,
  value,
  onChange,
  existing,
}: {
  source: string;
  value: StatusTarget;
  onChange: (v: StatusTarget) => void;
  existing: MappingData["existing"]["columns"];
}) {
  const [creating, setCreating] = useState(typeof value !== "string" && !columnClash(value, existing));
  const isNew = typeof value !== "string" && creating;
  const selectValue = typeof value === "string" ? value : isNew ? NEW : `col:${normName(value.column)}`;
  const clash = isNew ? columnClash(value, existing) : null;
  return (
    <div className="grid gap-1.5">
      <Select
        value={selectValue}
        onValueChange={(v) => {
          setCreating(v === NEW);
          if (v === NEW) onChange({ column: source.slice(0, 40), category: typeof value === "string" ? value : value.category });
          else if (v.startsWith("col:")) {
            const c = existing.find((x) => `col:${normName(x.name)}` === v);
            if (c) onChange({ column: c.name, category: c.category });
          } else onChange(v as BaseStatus);
        }}
      >
        <SelectTrigger size="sm" className="w-48" aria-label={`Where ${source} goes`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Status</SelectLabel>
            {BASES.map((k) => (
              <SelectItem key={k} value={k}>
                {STATUS_LABEL[k]}
              </SelectItem>
            ))}
          </SelectGroup>
          {existing.length > 0 && (
            <SelectGroup>
              <SelectLabel>Board columns</SelectLabel>
              {existing.map((c) => (
                <SelectItem key={c.name} value={`col:${normName(c.name)}`}>
                  {c.name} <span className="text-muted-foreground">({c.projects.join(", ")})</span>
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          <SelectSeparator />
          <SelectItem value={NEW}>+ New board column…</SelectItem>
        </SelectContent>
      </Select>
      {typeof value !== "string" && isNew && (
        <div className="flex gap-1.5">
          <Input
            aria-label={`New column name for ${source}`}
            className="h-8 w-28"
            maxLength={40}
            value={value.column}
            onChange={(e) => onChange({ ...value, column: e.target.value })}
          />
          <Select value={value.category} onValueChange={(c) => onChange({ ...value, category: c as BaseStatus })}>
            <SelectTrigger size="sm" className="w-[6.5rem]" aria-label={`${value.column || "New column"} counts as`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BASES.map((k) => (
                <SelectItem key={k} value={k}>
                  {STATUS_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {clash && (
        <Clash>
          A column named {clash.name} already exists in {clash.projects.join(", ")}. These items will go into it.
        </Clash>
      )}
    </div>
  );
}

/* ─── Extra source column → existing field, a new field, or nothing ─── */

export function fieldClash(
  column: string,
  t: FieldTarget,
  all: Record<string, FieldTarget>,
  existing: MappingData["existing"]["fields"],
): string | null {
  const e = existing.find((f) => normName(f.name) === normName(t.name));
  if (e && t.isNew) return `A field named ${e.name} already exists in ${e.projects.join(", ")}. Values will go into it.`;
  const other = Object.entries(all).find(([c, f]) => c !== column && normName(f.name) === normName(t.name));
  if (other) return `The "${other[0]}" column also goes into ${t.name}. Where both have a value, the first one is kept.`;
  return null;
}

export function FieldDestination({
  column,
  value,
  onChange,
  existing,
  all,
}: {
  column: SourceColumn;
  value: FieldTarget | undefined;
  onChange: (v: FieldTarget | undefined) => void;
  existing: MappingData["existing"]["fields"];
  all: Record<string, FieldTarget>;
}) {
  const picked = value && !value.isNew ? existing.find((f) => f.name === value.name) : undefined;
  const selectValue = !value ? NONE : picked ? `f:${normName(picked.name)}` : NEW;
  const clash = value ? fieldClash(column.name, value, all, existing) : null;
  const tooMany = value?.kind === "select" && column.distinct.length > 50;
  return (
    <div className="grid gap-1.5 rounded-md border px-3 py-2" data-testid="field-destination">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate text-sm">{column.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {column.filled} {column.filled === 1 ? "row" : "rows"}
            {column.samples.length > 0 && <> · e.g. {column.samples.join(", ")}</>}
          </span>
        </span>
        <Select
          value={selectValue}
          onValueChange={(v) => {
            if (v === NONE) onChange(undefined);
            else if (v === NEW) onChange({ name: column.name.slice(0, 60), kind: column.suggestedKind, isNew: true });
            else {
              const f = existing.find((x) => `f:${normName(x.name)}` === v);
              if (f) onChange({ name: f.name, kind: f.kind === "checkbox" ? "text" : f.kind });
            }
          }}
        >
          <SelectTrigger size="sm" className="w-44" aria-label={`Where the ${column.name} column goes`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Don&apos;t import</SelectItem>
            {existing.length > 0 && (
              <SelectGroup>
                <SelectLabel>Fields</SelectLabel>
                {existing.map((f) => (
                  <SelectItem key={f.name} value={`f:${normName(f.name)}`}>
                    {f.name} <span className="text-muted-foreground">({f.projects.join(", ")})</span>
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            <SelectSeparator />
            <SelectItem value={NEW}>+ New field…</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {value && !picked && (
        <div className="flex flex-wrap gap-1.5">
          <Input
            aria-label={`New field name for ${column.name}`}
            className="h-8 min-w-0 flex-1"
            maxLength={60}
            value={value.name}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
          />
          <Select value={value.kind} onValueChange={(k) => onChange({ ...value, kind: k as ImportFieldKind })}>
            <SelectTrigger size="sm" className="w-32" aria-label={`Kind of field for ${column.name}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(KIND_LABEL) as ImportFieldKind[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {KIND_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {value?.kind === "select" && !tooMany && (
        <p className="text-xs text-muted-foreground">Each new value becomes a choice ({column.distinct.length} so far).</p>
      )}
      {tooMany && <Clash>More than 50 different values: only the first 100 become choices. Text may suit this column better.</Clash>}
      {clash && <Clash>{clash}</Clash>}
    </div>
  );
}
