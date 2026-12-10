"use client";

import { useMemo, useState } from "react";
import {
  BracesIcon,
  CalendarDaysIcon,
  CheckIcon,
  DownloadIcon,
  FileCode2Icon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileTypeIcon,
  GlobeIcon,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  CADENCES,
  CADENCE_LABEL,
  COLOR_CLASSES,
  EXPORT_FORMATS,
  STATUSES,
  STATUS_LABEL,
  type ExportFormat,
} from "@/lib/constants";
import { addDays } from "@/lib/periods";
import { cn } from "@/lib/utils";
import { DatePicker } from "@/components/projects/date-picker";

const FORMAT_ICON: Record<ExportFormat, LucideIcon> = {
  xlsx: FileSpreadsheetIcon,
  csv: FileTypeIcon,
  pdf: FileTextIcon,
  json: BracesIcon,
  md: FileCode2Icon,
  ics: CalendarDaysIcon,
  html: GlobeIcon,
};

type ProjectChoice = { id: string; name: string; color: string; archived: boolean };

export function ExportBuilder({
  projects,
  initialProjectIds,
  today,
}: {
  projects: ProjectChoice[];
  initialProjectIds: string[];
  today: string;
}) {
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [allProjects, setAllProjects] = useState(initialProjectIds.length === 0);
  const [selected, setSelected] = useState<Set<string>>(new Set(initialProjectIds));
  const [personal, setPersonal] = useState(initialProjectIds.length === 0);
  const [cadence, setCadence] = useState<string[]>([]);
  const [status, setStatus] = useState<string[]>([]);
  const [assignee, setAssignee] = useState<"anyone" | "me">("anyone");
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [dataset, setDataset] = useState<"tasks" | "checkins">("tasks");

  const presets = [
    { label: "7 days", from: addDays(today, -6) },
    { label: "30 days", from: addDays(today, -29) },
    { label: "90 days", from: addDays(today, -89) },
    { label: "This month", from: `${today.slice(0, 8)}01` },
  ];

  const nothingSelected = !allProjects && selected.size === 0 && !personal;
  const badRange = Boolean(from && to && from > to);

  const href = useMemo(() => {
    const q = new URLSearchParams({ format });
    q.set("projects", allProjects ? "all" : [...selected].join(",") || "none");
    q.set("personal", personal ? "1" : "0");
    if (cadence.length) q.set("cadence", cadence.join(","));
    if (status.length) q.set("status", status.join(","));
    if (assignee === "me") q.set("assignee", "me");
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    if (format === "csv") q.set("dataset", dataset);
    return `/api/export?${q.toString()}`;
  }, [format, allProjects, selected, personal, cadence, status, assignee, from, to, dataset]);

  const meta = EXPORT_FORMATS.find((f) => f.id === format)!;
  const SummaryIcon = FORMAT_ICON[format];
  const scopeSummary = allProjects
    ? `All projects${personal ? " + personal tasks" : ""}`
    : [`${selected.size} project${selected.size === 1 ? "" : "s"}`, personal && "personal tasks"].filter(Boolean).join(" + ");

  function toggleProject(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] xl:gap-12">
      <div className="divide-y">
        {/* Format */}
        <Section step={1} title="Format" description="Pick how you want the data shaped.">
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Export format">
            {EXPORT_FORMATS.map((f) => {
              const Icon = FORMAT_ICON[f.id];
              const active = f.id === format;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setFormat(f.id)}
                  className={cn(
                    "relative flex items-start gap-3 rounded-lg border bg-card p-3.5 pr-9 text-left transition-colors",
                    "hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
                    active && "border-primary bg-primary/5 ring-1 ring-primary hover:border-primary hover:bg-primary/5",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-md border bg-background text-muted-foreground",
                      active && "border-transparent bg-primary text-primary-foreground",
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {f.label}
                      <span className="rounded bg-muted px-1 py-px font-mono text-[10px] leading-4 text-muted-foreground">.{f.ext}</span>
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{f.description}</span>
                  </span>
                  {active && <CheckIcon className="absolute top-3.5 right-3.5 size-4 text-primary" aria-hidden />}
                </button>
              );
            })}
          </div>
          {format === "csv" && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Label className="text-[13px] font-medium">CSV contains</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                value={dataset}
                onValueChange={(v) => v && setDataset(v as "tasks" | "checkins")}
              >
                <ToggleGroupItem value="tasks" className="px-3">Tasks</ToggleGroupItem>
                <ToggleGroupItem value="checkins" className="px-3">Check-in history</ToggleGroupItem>
              </ToggleGroup>
            </div>
          )}
        </Section>

        {/* Scope */}
        <Section step={2} title="Projects" description="Export one project, several at once, or everything you can see.">
          <div className="space-y-4">
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <label className="flex items-center gap-2.5 text-sm">
                <Switch checked={allProjects} onCheckedChange={setAllProjects} />
                All projects
              </label>
              <label className="flex items-center gap-2.5 text-sm">
                <Switch checked={personal} onCheckedChange={setPersonal} />
                Include personal tasks
              </label>
            </div>
            {!allProjects && (
              <Command className="rounded-lg border">
                <CommandInput placeholder="Search projects…" />
                <CommandList className="max-h-64">
                  <CommandEmpty>No projects found.</CommandEmpty>
                  <CommandGroup>
                    {projects.map((p) => (
                      <CommandItem key={p.id} value={`${p.name} ${p.id}`} onSelect={() => toggleProject(p.id)} className="gap-3">
                        <Checkbox checked={selected.has(p.id)} aria-hidden tabIndex={-1} className="pointer-events-none" />
                        <span className={cn("size-2.5 rounded-full", COLOR_CLASSES[p.color]?.dot ?? "bg-slate-500")} />
                        <span className="truncate">{p.name}</span>
                        {p.archived && <span className="ml-auto text-xs text-muted-foreground">Archived</span>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            )}
          </div>
        </Section>

        {/* Filters */}
        <Section step={3} title="Filters" description="Leave a group empty to include everything.">
          <div className="grid gap-6 sm:grid-cols-2">
            <ChipGroup
              label="Task type"
              options={CADENCES.map((c) => ({ value: c, label: CADENCE_LABEL[c] }))}
              value={cadence}
              onChange={setCadence}
            />
            <ChipGroup
              label="Status (one-off tasks)"
              options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
              value={status}
              onChange={setStatus}
            />
            <div className="space-y-2">
              <Label className="text-[13px] font-medium">Assignee</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                value={assignee}
                onValueChange={(v) => v && setAssignee(v as "anyone" | "me")}
              >
                <ToggleGroupItem value="anyone" className="px-3">Anyone</ToggleGroupItem>
                <ToggleGroupItem value="me" className="px-3">Only me</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>
        </Section>

        {/* Window */}
        <Section
          step={4}
          title="Check-in window"
          description="Daily and weekly completions inside this range are included and used for completion rates."
        >
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <Button
                  key={p.label}
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-pressed={from === p.from && to === today}
                  className="aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:text-primary"
                  onClick={() => {
                    setFrom(p.from);
                    setTo(today);
                  }}
                >
                  {p.label}
                </Button>
              ))}
            </div>
            <div className="grid max-w-md gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[13px] font-medium">From</Label>
                <DatePicker value={from} onChange={setFrom} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[13px] font-medium">To</Label>
                <DatePicker value={to} onChange={setTo} />
              </div>
            </div>
            {badRange && <p className="text-sm text-destructive">The start date is after the end date.</p>}
          </div>
        </Section>
      </div>

      {/* Summary */}
      <aside className="lg:sticky lg:top-20 lg:self-start" aria-label="Export summary">
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <div className="flex items-center gap-3 border-b px-5 py-4">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
              <SummaryIcon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Your export</p>
              <p className="truncate text-[15px] font-semibold">{meta.label} file</p>
            </div>
          </div>
          <div className="space-y-4 px-5 py-4">
            <dl className="divide-y text-[13px]">
              <Row label="Scope" value={scopeSummary || "Nothing selected"} />
              <Row label="Types" value={cadence.length ? cadence.map((c) => CADENCE_LABEL[c as keyof typeof CADENCE_LABEL]).join(", ") : "All"} />
              <Row label="Status" value={status.length ? status.map((s) => STATUS_LABEL[s as keyof typeof STATUS_LABEL]).join(", ") : "All"} />
              <Row label="Assignee" value={assignee === "me" ? "Only me" : "Anyone"} />
              <Row label="Window" value={from && to ? `${from} → ${to}` : "Last 30 days"} />
              {format === "csv" && <Row label="Contains" value={dataset === "tasks" ? "Tasks" : "Check-in history"} />}
            </dl>
            {nothingSelected || badRange ? (
              <Button className="w-full" disabled>
                <DownloadIcon /> Download
              </Button>
            ) : (
              <Button className="w-full" asChild>
                <a href={href} download>
                  <DownloadIcon /> Download .{meta.ext}
                </a>
              </Button>
            )}
          </div>
          <p className="border-t bg-muted/40 px-5 py-3.5 text-xs leading-relaxed text-muted-foreground">
            Files are generated on demand from your encrypted data and contain only what you have access to. Treat
            downloads as sensitive: they are stored unencrypted on your device.
          </p>
        </div>
      </aside>
    </div>
  );
}

function Section({
  step,
  title,
  description,
  children,
}: {
  step: number;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={`export-step-${step}`} className="space-y-4 py-7 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <span
          className="mt-px grid size-6 shrink-0 place-items-center rounded-full border bg-background text-xs font-semibold text-muted-foreground tabular-nums"
          aria-hidden
        >
          {step}
        </span>
        <div className="space-y-0.5">
          <h2 id={`export-step-${step}`} className="text-[15px] font-semibold tracking-tight">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="sm:pl-9">{children}</div>
    </section>
  );
}

function ChipGroup({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-[13px] font-medium">{label}</Label>
      <ToggleGroup type="multiple" variant="outline" value={value} onValueChange={onChange} className="flex-wrap">
        {options.map((o) => (
          <ToggleGroupItem key={o.value} value={o.value} className="px-3">
            {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-2 first:pt-0">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium tabular-nums">{value}</dd>
    </div>
  );
}
