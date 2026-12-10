// Shared, client-safe constants and labels.

export const PROJECT_COLORS = ["indigo", "violet", "sky", "teal", "emerald", "amber", "orange", "rose", "slate"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

/** Swatch classes per project color (dot + soft background + text). */
export const COLOR_CLASSES: Record<string, { dot: string; soft: string; text: string; bar: string }> = {
  indigo: { dot: "bg-indigo-500", soft: "bg-indigo-500/10", text: "text-indigo-600 dark:text-indigo-300", bar: "bg-indigo-500" },
  violet: { dot: "bg-violet-500", soft: "bg-violet-500/10", text: "text-violet-600 dark:text-violet-300", bar: "bg-violet-500" },
  sky: { dot: "bg-sky-500", soft: "bg-sky-500/10", text: "text-sky-600 dark:text-sky-300", bar: "bg-sky-500" },
  teal: { dot: "bg-teal-500", soft: "bg-teal-500/10", text: "text-teal-600 dark:text-teal-300", bar: "bg-teal-500" },
  emerald: { dot: "bg-emerald-500", soft: "bg-emerald-500/10", text: "text-emerald-600 dark:text-emerald-300", bar: "bg-emerald-500" },
  amber: { dot: "bg-amber-500", soft: "bg-amber-500/10", text: "text-amber-700 dark:text-amber-300", bar: "bg-amber-500" },
  orange: { dot: "bg-orange-500", soft: "bg-orange-500/10", text: "text-orange-600 dark:text-orange-300", bar: "bg-orange-500" },
  rose: { dot: "bg-rose-500", soft: "bg-rose-500/10", text: "text-rose-600 dark:text-rose-300", bar: "bg-rose-500" },
  slate: { dot: "bg-slate-500", soft: "bg-slate-500/10", text: "text-slate-600 dark:text-slate-300", bar: "bg-slate-500" },
};

export const STATUS_LABEL = { todo: "To do", in_progress: "In progress", blocked: "Blocked", done: "Done" } as const;
export const PRIORITY_LABEL = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" } as const;
export const CADENCE_LABEL = { once: "One-off", daily: "Daily", weekly: "Weekly" } as const;
export const PROJECT_STATUS_LABEL = {
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  archived: "Archived",
} as const;

export const STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export const CADENCES = ["once", "daily", "weekly"] as const;

export const EXPORT_FORMATS = [
  { id: "xlsx", label: "Excel", ext: "xlsx", description: "Formatted workbook with Tasks, Check-ins and Projects sheets" },
  { id: "csv", label: "CSV", ext: "csv", description: "Opens in Excel, Numbers, Google Sheets" },
  { id: "pdf", label: "PDF", ext: "pdf", description: "Print-ready report grouped by project" },
  { id: "json", label: "JSON", ext: "json", description: "Structured data for scripts and integrations" },
  { id: "md", label: "Markdown", ext: "md", description: "Checklists for docs, wikis and GitHub" },
  { id: "ics", label: "Calendar", ext: "ics", description: "Due dates as events for Google / Apple / Outlook Calendar" },
  { id: "html", label: "HTML", ext: "html", description: "A standalone styled report you can email or archive" },
] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number]["id"];
