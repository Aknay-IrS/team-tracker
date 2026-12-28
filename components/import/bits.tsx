import { cn } from "@/lib/utils";
import type { ImportCounts, RunStatus } from "@/lib/import/engine";
import type { SourceKind } from "@/lib/import/types";

export const KIND_TITLE: Record<SourceKind, string> = {
  jira_cloud: "Jira Cloud",
  jira_csv: "Jira file",
  tuleap: "Tuleap",
  tuleap_csv: "Tuleap file",
  csv: "Spreadsheet",
};

const STATUS: Record<RunStatus | "undoing", { label: string; tone: "ok" | "warn" | "bad" | "muted" | "info" }> = {
  draft: { label: "Not started", tone: "muted" },
  mapping: { label: "Not started", tone: "muted" },
  running: { label: "Importing", tone: "info" },
  paused: { label: "Paused", tone: "warn" },
  done: { label: "Done", tone: "ok" },
  failed: { label: "Stopped", tone: "bad" },
  undone: { label: "Undone", tone: "muted" },
  undoing: { label: "Undoing", tone: "warn" },
};

export function Lozenge({ tone, children }: { tone: "ok" | "warn" | "bad" | "muted" | "info"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap",
        tone === "ok" && "bg-success/10 text-success",
        tone === "warn" && "bg-warning/15 text-foreground",
        tone === "bad" && "bg-destructive/10 text-destructive",
        tone === "muted" && "bg-muted text-muted-foreground",
        tone === "info" && "bg-primary/10 text-primary",
      )}
    >
      {children}
    </span>
  );
}

export function StatusLozenge({ status }: { status: RunStatus | "undoing" }) {
  const s = STATUS[status] ?? STATUS.draft;
  return <Lozenge tone={s.tone}>{s.label}</Lozenge>;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "120 tasks, 2 goals, 3 cycles" (only non-zero parts). */
export function countsLine(c: ImportCounts, opts: { withSkipped?: boolean } = {}): string {
  const parts: string[] = [];
  if (c.tasks) parts.push(plural(c.tasks, "task"));
  if (c.goals) parts.push(plural(c.goals, "goal"));
  if (c.cycles) parts.push(plural(c.cycles, "sprint"));
  if (c.checklist) parts.push(plural(c.checklist, "checklist item"));
  if (c.comments) parts.push(plural(c.comments, "comment"));
  if (c.attachments) parts.push(plural(c.attachments, "file"));
  if (c.columns) parts.push(plural(c.columns, "board column"));
  if (c.fields) parts.push(plural(c.fields, "field"));
  if (opts.withSkipped && c.duplicates) parts.push(`${c.duplicates.toLocaleString("en-US")} duplicates skipped`);
  if (opts.withSkipped && c.skipped) parts.push(`${c.skipped.toLocaleString("en-US")} skipped`);
  if (opts.withSkipped && c.failed) parts.push(`${c.failed.toLocaleString("en-US")} failed`);
  return parts.join(", ");
}
