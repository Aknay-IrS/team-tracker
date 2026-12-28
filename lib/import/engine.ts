import { MAX_ESTIMATE_MINUTES } from "@/lib/effort";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, max, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { decrypt, encrypt, encryptBytes, encryptOpt } from "@/lib/crypto";
import { ctx as dataCtx } from "@/lib/data";
import { planCtx } from "@/lib/planning";
import { activityCtx } from "@/lib/activity";
import { allocateTaskNumber, PROJECT_KEY_RE, suggestProjectKey } from "@/lib/keys";
import { PROJECT_COLORS } from "@/lib/constants";
import { fieldCtx, loadFields, type FieldDef } from "@/lib/workflow";
import { parseLooseDate } from "./sources/csv";
import type { Priority, TaskSize, TaskStatus } from "@/lib/db/schema";
import { getAdapter, SOURCE_LABEL, SOURCE_TITLE, sourceIdentOf } from "./registry";
import { deleteFile, fileInfo } from "./files";
import {
  ImportSourceError,
  MAX_ATTACHMENT_BYTES,
  type ImportFieldKind,
  type ImportMapping,
  type SourceColumn,
  type SourceAdapter,
  type SourceConfig,
  type SourceIssue,
  type SourceKind,
  type SourcePerson,
  type SourceProject,
} from "./types";

/* ─── Types ────────────────────────────────────────────────────────────── */

export type RunStatus = "draft" | "mapping" | "running" | "paused" | "done" | "failed" | "undone";

export type ImportCounts = {
  projects: number;
  tasks: number;
  goals: number;
  cycles: number;
  labels: number;
  comments: number;
  attachments: number;
  checklist: number;
  dependencies: number;
  members: number;
  /** Already imported earlier, or done in the source with "skip done" on. */
  skipped: number;
  failed: number;
  attachmentsTooBig: number;
  /** Board columns and custom fields the import created. */
  columns?: number;
  fields?: number;
  /** Items skipped because the same title was already there ("Skip duplicates"). */
  duplicates?: number;
};

export type ImportProgress = {
  phase: "projects" | "finalize" | "done";
  projectIndex: number;
  cursor: string | null;
  /** Source project id → our project id. */
  targets: Record<string, string>;
  prepared: Record<string, boolean>;
  counts: ImportCounts;
  processed: number;
  /** Approximate number of items (from the source's counts). */
  total: number | null;
  /** Consecutive failed steps; the run fails after 3. */
  retries: number;
  errors: string[];
  /** Set while an undo is in progress. */
  undoing?: boolean;
  /** Projects kept on undo because people added their own tasks. */
  keptProjects?: number;
};

export type PreviewItem = {
  key: string;
  title: string;
  becomes: "task" | "goal" | "checklist";
  status: TaskStatus;
  priority: Priority;
  assignee: string;
  labels: string[];
  goal: string | null;
  cycle: string | null;
  size: TaskSize | null;
  dueDate: string | null;
  comments: number;
  attachments: number;
  alreadyImported: boolean;
};

export type PreviewResult = {
  projects: { id: string; name: string; target: string; issueCount: number | null }[];
  total: number | null;
  peopleMapped: number;
  peopleUnassigned: number;
  sample: PreviewItem[];
  /** Items whose title is already in the target project, or repeats in the source. */
  duplicates: DuplicateScan;
};

export type DuplicateScan = {
  count: number;
  /** Items looked at; `partial` when the scan stopped before the end of the source. */
  scanned: number;
  partial: boolean;
  examples: { key: string; title: string; project: string; reason: "exists" | "repeat" }[];
};

type StoredConfig = { source: SourceConfig; label: string };

type LoadedRun = {
  id: string;
  createdById: string | null;
  kind: SourceKind;
  ident: string;
  status: RunStatus;
  config: StoredConfig;
  mapping: ImportMapping | null;
  projectIds: string[];
  progress: ImportProgress;
  error: string | null;
  createdAt: Date;
  finishedAt: Date | null;
};

const runCtx = {
  config: (id: string) => `import_run:${id}:config`,
  mapping: (id: string) => `import_run:${id}:mapping`,
};
const pendingCtx = (id: string) => `import_pending:${id}:data`;
const commentCtx = (id: string) => `comment:${id}:body`;
const checklistCtx = (id: string) => `checklist:${id}:text`;
const labelCtx = (id: string) => `label:${id}:name`;
const attachmentCtx = {
  filename: (id: string) => `attachment:${id}:filename`,
  data: (id: string) => `attachment:${id}:data`,
};

/** A step stops starting new work after this, so it ends well inside the 60 s function limit. */
const STEP_BUDGET_MS = 30_000;
const LEASE_SECONDS = 90;
const MAX_ATTACHMENTS_PER_TASK = 50;

const emptyCounts = (): ImportCounts => ({
  projects: 0,
  tasks: 0,
  goals: 0,
  cycles: 0,
  labels: 0,
  comments: 0,
  attachments: 0,
  checklist: 0,
  dependencies: 0,
  members: 0,
  skipped: 0,
  failed: 0,
  attachmentsTooBig: 0,
  columns: 0,
  fields: 0,
  duplicates: 0,
});

const freshProgress = (): ImportProgress => ({
  phase: "projects",
  projectIndex: 0,
  cursor: null,
  targets: {},
  prepared: {},
  counts: emptyCounts(),
  processed: 0,
  total: null,
  retries: 0,
  errors: [],
});

export class ImportError extends Error {}

/* ─── Mapping rules ────────────────────────────────────────────────────── */

export function mapPriority(p: string | undefined): Priority {
  const v = (p ?? "").trim().toLowerCase();
  if (/highest|blocker|critical|urgent|^p0$|^1\b/.test(v)) return "urgent";
  if (/high|major|^p1$|^2\b/.test(v)) return "high";
  if (/lowest|low|minor|trivial|^p3$|^p4$|^4\b|^5\b/.test(v)) return "low";
  return "medium";
}

/** Source issue type name → our task type (epics and sub-tasks are handled separately). */
export function mapType(name: string | undefined): "story" | "bug" | "task" {
  const n = (name ?? "").trim().toLowerCase();
  if (/\b(story|stories|user story|requirement|feature request)\b/.test(n)) return "story";
  if (/\b(bug|bugs|defect|defects|incident|problem)\b/.test(n)) return "bug";
  return "task";
}

/** Exact story points: whole numbers 0–100, else none. */
export function mapPoints(points: number | undefined): number | null {
  if (points === undefined || !Number.isFinite(points) || points < 0) return null;
  return Math.min(100, Math.round(points));
}

const minutesOrNull = (m: number | undefined) =>
  m === undefined || !Number.isFinite(m) || m < 0 ? null : Math.min(MAX_ESTIMATE_MINUTES, Math.round(m));

export function mapSize(points: number | undefined): TaskSize | null {
  if (points === undefined || !Number.isFinite(points) || points <= 0) return null;
  if (points <= 2) return "s";
  if (points <= 5) return "m";
  return "l";
}

function statusOf(mapping: ImportMapping, issue: SourceIssue): TaskStatus {
  const t = issue.status ? mapping.statuses[issue.status] : undefined;
  if (!t) return "todo";
  return typeof t === "string" ? t : t.category;
}

/** The board column an item goes into, when its status is mapped to one. */
function columnTargetOf(mapping: ImportMapping, issue: SourceIssue): { column: string; category: TaskStatus } | null {
  const t = issue.status ? mapping.statuses[issue.status] : undefined;
  return t && typeof t !== "string" ? t : null;
}

/* ─── Board columns, custom fields and titles of a project ─────────────── */

const statusNameCtx = (id: string) => `project_status:${id}:name`;
const BASE_NAME: Record<TaskStatus, string> = { todo: "To do", in_progress: "In progress", blocked: "Blocked", done: "Done" };
const CATEGORY_ORDER: TaskStatus[] = ["todo", "in_progress", "blocked", "done"];
/** Names compare without case and extra spaces. */
export const normName = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

async function projectColumns(projectId: string) {
  const rows = await db
    .select()
    .from(schema.projectStatuses)
    .where(eq(schema.projectStatuses.projectId, projectId))
    .orderBy(asc(schema.projectStatuses.position), asc(schema.projectStatuses.createdAt));
  return rows.map((r) => ({ id: r.id, name: safe(r.name, statusNameCtx(r.id)), category: r.category, position: r.position }));
}

/** Titles of a project's tasks, normalized, for spotting duplicates. */
async function projectTitles(projectId: string): Promise<Set<string>> {
  const rows = await db.select({ id: schema.tasks.id, title: schema.tasks.title }).from(schema.tasks).where(eq(schema.tasks.projectId, projectId));
  return new Set(rows.map((r) => normName(safe(r.title, dataCtx.taskTitle(r.id)))).filter(Boolean));
}

/** A cell as a field value of the given kind; null when it doesn't fit (it is then left out). */
function fieldValue(kind: FieldDef["kind"], raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (kind === "number") {
    const n = v.replace(/\s/g, "").replace(",", ".");
    return /^-?\d+(\.\d+)?$/.test(n) ? n : null;
  }
  if (kind === "date") {
    const d = parseLooseDate(v);
    return d ? d.toISOString().slice(0, 10) : null;
  }
  if (kind === "checkbox") return /^(1|true|yes|y|x|✓|done)$/i.test(v) ? "true" : null;
  return clip(v, kind === "select" ? 200 : 2000);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (v: string | undefined | null) => (v && DAY_RE.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const validDate = (v: string | undefined | null) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1990 || d.getTime() > Date.now() + 366 * 86_400_000 ? null : d;
};
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const shortHash = (s: string) => createHash("sha256").update(s).digest("base64url").slice(0, 12);

/* ─── Run storage ──────────────────────────────────────────────────────── */

function decodeRun(row: typeof schema.importRuns.$inferSelect): LoadedRun {
  const config = JSON.parse(decrypt(row.config, runCtx.config(row.id))) as StoredConfig;
  const mapping = row.mapping ? (JSON.parse(decrypt(row.mapping, runCtx.mapping(row.id))) as ImportMapping) : null;
  const progress = { ...freshProgress(), ...(row.progress as Partial<ImportProgress>) };
  progress.counts = { ...emptyCounts(), ...(progress.counts ?? {}) };
  return {
    id: row.id,
    createdById: row.createdById,
    kind: row.sourceKind as SourceKind,
    ident: row.sourceIdent,
    status: row.status as RunStatus,
    config,
    mapping,
    projectIds: row.projectIds ?? [],
    progress,
    error: row.error,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
  };
}

export async function loadRun(runId: string): Promise<LoadedRun> {
  const [row] = await db.select().from(schema.importRuns).where(eq(schema.importRuns.id, runId));
  if (!row) throw new ImportError("Import not found.");
  return decodeRun(row);
}

async function saveProgress(runId: string, progress: ImportProgress, extra: Partial<typeof schema.importRuns.$inferInsert> = {}) {
  await db
    .update(schema.importRuns)
    .set({ progress: progress as unknown as Record<string, unknown>, updatedAt: new Date(), ...extra })
    .where(eq(schema.importRuns.id, runId));
}

function labelFor(source: SourceConfig, fileName?: string): string {
  switch (source.kind) {
    case "jira_cloud":
      try {
        return new URL(sourceIdentOf(source).slice("jira_cloud:".length)).host;
      } catch {
        return "Jira Cloud";
      }
    case "tuleap":
      try {
        return new URL(sourceIdentOf(source).slice("tuleap:".length)).host;
      } catch {
        return "Tuleap";
      }
    default:
      return fileName ?? "Uploaded file";
  }
}

/** Removes secrets from a stored config (when the run ends). */
function withoutSecrets(c: StoredConfig): StoredConfig {
  const s = c.source;
  if (s.kind === "jira_cloud") return { ...c, source: { ...s, apiToken: "" } };
  if (s.kind === "tuleap") return { ...c, source: { ...s, accessKey: "" } };
  return c;
}

/* ─── Start / mapping ──────────────────────────────────────────────────── */

/** Checks the source and stores a new draft run. Returns the run id. */
export async function startRun(userId: string, source: SourceConfig): Promise<{ id: string; accountName?: string }> {
  let fileName: string | undefined;
  if (source.kind === "jira_csv" || source.kind === "tuleap_csv" || source.kind === "csv") {
    const [f] = await db
      .select({ createdById: schema.importFiles.createdById, status: schema.importFiles.status })
      .from(schema.importFiles)
      .where(eq(schema.importFiles.id, source.fileId));
    if (!f || f.createdById !== userId || f.status !== "ready") throw new ImportError("Upload not found. Upload the file again.");
    fileName = (await fileInfo(source.fileId))?.name;
  }
  const ident = sourceIdentOf(source);
  const adapter = await getAdapter(source);
  const check = await adapter.check();
  if (!check.ok && source.kind !== "csv") throw new ImportSourceError(check.error);
  const id = randomUUID();
  const stored: StoredConfig = { source, label: labelFor(source, fileName) };
  await db.insert(schema.importRuns).values({
    id,
    createdById: userId,
    sourceKind: source.kind,
    sourceIdent: ident,
    status: "draft",
    config: encrypt(JSON.stringify(stored), runCtx.config(id)),
    progress: freshProgress() as unknown as Record<string, unknown>,
  });
  return { id, accountName: check.ok ? check.accountName : undefined };
}

/** Generic CSV: saves the admin's column mapping on the run. */
export async function saveColumnMapping(runId: string, mapping: Record<string, string>) {
  const run = await loadRun(runId);
  if (run.config.source.kind !== "csv") throw new ImportError("Column mapping is only for spreadsheet files.");
  if (!["draft", "mapping"].includes(run.status)) throw new ImportError("This import has already started.");
  const info = await fileInfo(run.config.source.fileId);
  if (!info) throw new ImportError("The uploaded file is no longer available. Upload it again.");
  for (const v of Object.values(mapping)) if (v && !info.headers.includes(v)) throw new ImportError("Unknown column.");
  if (!mapping.title) throw new ImportError("Choose the column that holds the task title.");
  const stored: StoredConfig = { ...run.config, source: { ...run.config.source, mapping } };
  await db
    .update(schema.importRuns)
    .set({ config: encrypt(JSON.stringify(stored), runCtx.config(runId)), updatedAt: new Date() })
    .where(eq(schema.importRuns.id, runId));
}

async function adapterFor(run: LoadedRun): Promise<SourceAdapter> {
  return getAdapter(run.config.source);
}

export type SetupProject = SourceProject & {
  suggestion: { target: "existing"; projectId: string } | { target: "new"; key: string; name: string };
  previouslyImported: boolean;
};

/** Source projects with a suggested target (the project an earlier import used, else a new one with a free key). */
export async function listSourceProjects(runId: string): Promise<SetupProject[]> {
  const run = await loadRun(runId);
  const adapter = await adapterFor(run);
  const projects = await adapter.listProjects();
  const taken = new Set((await db.select({ key: schema.projects.key }).from(schema.projects)).map((r) => r.key));
  const existing = new Set((await db.select({ id: schema.projects.id }).from(schema.projects)).map((r) => r.id));
  const prior = projects.length
    ? await db
        .select({ sourceKey: schema.importItems.sourceKey, targetId: schema.importItems.targetId })
        .from(schema.importItems)
        .where(
          and(
            eq(schema.importItems.sourceIdent, run.ident),
            eq(schema.importItems.entity, "project"),
            inArray(
              schema.importItems.sourceKey,
              projects.map((p) => p.id),
            ),
          ),
        )
        .orderBy(desc(schema.importItems.createdAt))
    : [];
  const out: SetupProject[] = [];
  for (const p of projects) {
    const before = prior.find((r) => r.sourceKey === p.id && existing.has(r.targetId));
    if (before) {
      out.push({ ...p, suggestion: { target: "existing", projectId: before.targetId }, previouslyImported: true });
      continue;
    }
    const wanted = (p.key ?? "").toUpperCase();
    const key = PROJECT_KEY_RE.test(wanted) && !taken.has(wanted) ? wanted : suggestProjectKey(p.name, taken);
    taken.add(key);
    out.push({ ...p, suggestion: { target: "new", key, name: clip(p.name, 120) }, previouslyImported: false });
  }
  return out;
}

export type MappingData = {
  statuses: { name: string; category?: "todo" | "in_progress" | "done"; suggested: TaskStatus }[];
  people: (SourcePerson & { suggested: string | null })[];
  /** Source columns no built-in field reads (spreadsheets), for custom fields. */
  columns: SourceColumn[];
  /** Board columns and custom fields already in the existing destination projects, by name. */
  existing: {
    columns: { name: string; category: TaskStatus; projects: string[] }[];
    fields: { name: string; kind: FieldDef["kind"]; projects: string[] }[];
  };
};

/** Statuses and people across the chosen projects, with suggestions (status category, people by email then name). */
export async function getMappingData(runId: string, projectIds: string[], targetProjectIds: string[] = []): Promise<MappingData> {
  const run = await loadRun(runId);
  const adapter = await adapterFor(run);
  const statuses = new Map<string, MappingData["statuses"][number]>();
  const people = new Map<string, SourcePerson>();
  const columns = new Map<string, SourceColumn>();
  for (const pid of projectIds) {
    for (const c of (await adapter.listExtraColumns?.(pid)) ?? []) {
      const prev = columns.get(c.name);
      if (!prev) columns.set(c.name, c);
      else
        columns.set(c.name, {
          ...prev,
          filled: prev.filled + c.filled,
          samples: [...new Set([...prev.samples, ...c.samples])].slice(0, 3),
          distinct: [...new Set([...prev.distinct, ...c.distinct])].slice(0, 51),
          suggestedKind: prev.suggestedKind === c.suggestedKind ? prev.suggestedKind : "text",
        });
    }
    for (const s of await adapter.listStatuses(pid)) {
      if (statuses.has(s.name)) continue;
      const n = s.name.toLowerCase();
      const suggested: TaskStatus = /block|imped|on hold/.test(n)
        ? "blocked"
        : s.category === "done"
          ? "done"
          : s.category === "in_progress"
            ? "in_progress"
            : "todo";
      statuses.set(s.name, { name: s.name, category: s.category, suggested });
    }
    for (const p of await adapter.listPeople(pid)) {
      const prev = people.get(p.sourceId);
      if (!prev || (!prev.email && p.email)) people.set(p.sourceId, p);
    }
  }
  const users = await db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.status, "active"));
  const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));
  const byName = new Map<string, string | null>();
  for (const u of users) {
    const k = u.name.trim().toLowerCase();
    byName.set(k, byName.has(k) ? null : u.id); // ambiguous names are not matched
  }
  // What the existing destination projects already have, so the dropdowns can offer it and spot clashes.
  const existingCols = new Map<string, MappingData["existing"]["columns"][number]>();
  const existingFields = new Map<string, MappingData["existing"]["fields"][number]>();
  const ids = [...new Set(targetProjectIds)].slice(0, 50);
  const keys = ids.length
    ? new Map((await db.select({ id: schema.projects.id, key: schema.projects.key }).from(schema.projects).where(inArray(schema.projects.id, ids))).map((p) => [p.id, p.key]))
    : new Map<string, string>();
  for (const id of ids) {
    const key = keys.get(id);
    if (!key) continue;
    for (const c of await projectColumns(id)) {
      const n = normName(c.name);
      const e = existingCols.get(n) ?? { name: c.name, category: c.category, projects: [] };
      if (!e.projects.includes(key)) e.projects.push(key);
      existingCols.set(n, e);
    }
    for (const f of await loadFields(id)) {
      const n = normName(f.name);
      const e = existingFields.get(n) ?? { name: f.name, kind: f.kind, projects: [] };
      if (!e.projects.includes(key)) e.projects.push(key);
      existingFields.set(n, e);
    }
  }
  return {
    columns: [...columns.values()].sort((a, b) => a.name.localeCompare(b.name)),
    existing: { columns: [...existingCols.values()], fields: [...existingFields.values()] },
    statuses: [...statuses.values()],
    people: [...people.values()]
      .map((p) => ({
        ...p,
        suggested: (p.email && byEmail.get(p.email.toLowerCase())) || byName.get(p.name.trim().toLowerCase()) || null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Validates and stores the admin's choices. */
export async function saveMapping(runId: string, projectIds: string[], mapping: ImportMapping) {
  const run = await loadRun(runId);
  if (!["draft", "mapping"].includes(run.status)) throw new ImportError("This import has already started.");
  if (!projectIds.length) throw new ImportError("Choose at least one project.");
  const adapter = await adapterFor(run);
  const known = new Set((await adapter.listProjects()).map((p) => p.id));
  for (const pid of projectIds) if (!known.has(pid)) throw new ImportError("Unknown source project.");

  const newKeys = new Set<string>();
  for (const pid of projectIds) {
    const t = mapping.projects[pid];
    if (!t) throw new ImportError("Choose where each project goes.");
    if (t.target === "existing") {
      const [p] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, t.projectId));
      if (!p) throw new ImportError("One of the chosen projects no longer exists.");
    } else {
      const key = t.key.toUpperCase();
      if (!PROJECT_KEY_RE.test(key)) throw new ImportError(`The project key ${t.key || "(empty)"} must be 2–6 letters (A–Z).`);
      if (newKeys.has(key)) throw new ImportError(`The key ${key} is used twice.`);
      const [clash] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.key, key));
      if (clash) throw new ImportError(`The key ${key} is already used by another project. Pick a different one.`);
      if (!t.name.trim()) throw new ImportError("Give each new project a name.");
      newKeys.add(key);
      t.key = key;
      t.name = clip(t.name.trim(), 120);
    }
  }
  const userIds = [...new Set(Object.values(mapping.people).filter((v): v is string => !!v))];
  if (userIds.length) {
    const valid = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(inArray(schema.users.id, userIds), eq(schema.users.status, "active")));
    if (valid.length !== userIds.length) throw new ImportError("One of the chosen people is no longer active.");
  }
  for (const [name, t] of Object.entries(mapping.statuses)) {
    if (typeof t !== "string" && !t.column.trim()) throw new ImportError(`Give the new column for "${name}" a name.`);
  }
  for (const [column, f] of Object.entries(mapping.fields ?? {})) {
    if (!f.name.trim()) throw new ImportError(`Give the field for the "${column}" column a name.`);
  }
  const projects = Object.fromEntries(projectIds.map((pid) => [pid, mapping.projects[pid]]));
  const clean: ImportMapping = { ...mapping, projects };
  await db
    .update(schema.importRuns)
    .set({
      mapping: encrypt(JSON.stringify(clean), runCtx.mapping(runId)),
      projectIds,
      status: "mapping",
      updatedAt: new Date(),
    })
    .where(eq(schema.importRuns.id, runId));
}

/* ─── Preview ──────────────────────────────────────────────────────────── */

export async function previewRun(runId: string): Promise<PreviewResult> {
  const run = await loadRun(runId);
  if (!run.mapping) throw new ImportError("Finish the mapping first.");
  const mapping = run.mapping;
  const adapter = await adapterFor(run);
  const all = await adapter.listProjects();
  const ourProjects = await db.select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name }).from(schema.projects);
  const users = await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users);
  const userName = new Map(users.map((u) => [u.id, u.name]));

  const projects = run.projectIds.map((pid) => {
    const p = all.find((x) => x.id === pid);
    const t = mapping.projects[pid];
    let target = "";
    if (t?.target === "new") target = `New project ${t.name} (${t.key})`;
    else if (t?.target === "existing") {
      const our = ourProjects.find((o) => o.id === t.projectId);
      target = our ? `${safe(our.name, dataCtx.projectName(our.id))} (${our.key})` : "Existing project";
    }
    return { id: pid, name: p?.name ?? pid, target, issueCount: p?.issueCount ?? null };
  });
  const total = projects.every((p) => p.issueCount !== null) ? projects.reduce((s, p) => s + (p.issueCount ?? 0), 0) : null;

  const sample: PreviewItem[] = [];
  const first = run.projectIds[0];
  if (first) {
    const page = await adapter.fetchIssues(first, null);
    const items = page.items.slice(0, 10);
    const ids = items.map((i) => itemSourceId(run.kind, i));
    const done = ids.length
      ? new Set(
          (
            await db
              .select({ sourceId: schema.importItems.sourceId })
              .from(schema.importItems)
              .where(
                and(
                  eq(schema.importItems.sourceIdent, run.ident),
                  inArray(schema.importItems.entity, ["task", "checklist", "goal"]),
                  inArray(schema.importItems.sourceId, ids),
                ),
              )
          ).map((r) => r.sourceId),
        )
      : new Set<string>();
    for (const issue of items) {
      const mapped = issue.assignee ? mapping.people[issue.assignee.sourceId] : null;
      sample.push({
        key: issue.key,
        title: clip(issue.title, 300),
        becomes: issue.isEpic && mapping.options.epics ? "goal" : issue.parentKey ? "checklist" : "task",
        status: statusOf(mapping, issue),
        priority: mapPriority(issue.priority),
        assignee: mapped ? (userName.get(mapped) ?? "Unassigned") : issue.assignee ? `Unassigned (was ${issue.assignee.name})` : "Unassigned",
        labels: (issue.labels ?? []).slice(0, 6),
        goal: mapping.options.epics ? (issue.epic?.name ?? null) : null,
        cycle: mapping.options.sprints ? (issue.sprint?.name ?? null) : null,
        size: mapSize(issue.storyPoints),
        dueDate: validDay(issue.dueDate),
        comments: mapping.options.comments ? (issue.comments?.length ?? 0) : 0,
        attachments: mapping.options.attachments ? (issue.attachments?.length ?? 0) : 0,
        alreadyImported: done.has(itemSourceId(run.kind, issue)),
      });
    }
  }
  const people = Object.values(mapping.people);
  return {
    projects,
    total,
    peopleMapped: people.filter(Boolean).length,
    peopleUnassigned: people.filter((v) => !v).length,
    sample,
    duplicates: await scanDuplicates(run, mapping, adapter, projects),
  };
}

const DUP_SCAN_ITEMS = 1000;
const DUP_SCAN_MS = 15_000;

/**
 * Looks through the items (up to a limit) for titles already in the destination project or repeated in the
 * source. Items imported before, sub-tasks (they become checklist items) and epics made into goals don't count.
 */
async function scanDuplicates(
  run: LoadedRun,
  mapping: ImportMapping,
  adapter: SourceAdapter,
  projects: { id: string; name: string; target: string }[],
): Promise<DuplicateScan> {
  const started = Date.now();
  const out: DuplicateScan = { count: 0, scanned: 0, partial: false, examples: [] };
  for (const p of projects) {
    const t = mapping.projects[p.id];
    const titles = t?.target === "existing" ? await projectTitles(t.projectId) : new Set<string>();
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      if (out.scanned >= DUP_SCAN_ITEMS || Date.now() - started > DUP_SCAN_MS) {
        out.partial = true;
        return out;
      }
      const page = await adapter.fetchIssues(p.id, cursor);
      const ids = page.items.map((i) => itemSourceId(run.kind, i));
      const before = ids.length
        ? new Set(
            (
              await db
                .select({ sourceId: schema.importItems.sourceId })
                .from(schema.importItems)
                .where(and(eq(schema.importItems.sourceIdent, run.ident), inArray(schema.importItems.sourceId, ids)))
            ).map((r) => r.sourceId),
          )
        : new Set<string>();
      for (const issue of page.items) {
        if (before.has(itemSourceId(run.kind, issue)) || issue.parentKey || (issue.isEpic && mapping.options.epics)) continue;
        if (mapping.options.skipDone && statusOf(mapping, issue) === "done") continue;
        out.scanned++;
        const n = normName(clip(issue.title.trim() || issue.key, 300));
        const reason = titles.has(n) ? "exists" : seen.has(n) ? "repeat" : null;
        seen.add(n);
        if (!reason) continue;
        out.count++;
        if (out.examples.length < 10) out.examples.push({ key: issue.key, title: clip(issue.title, 120), project: p.target || p.name, reason });
      }
      cursor = page.nextCursor;
    } while (cursor);
  }
  return out;
}

function safe(v: string, c: string) {
  try {
    return decrypt(v, c);
  } catch {
    return "";
  }
}

/** After the preview's duplicate warning: skip items whose title is already there, or import them anyway. */
export async function setDuplicateChoice(runId: string, choice: "skip" | "import") {
  const run = await loadRun(runId);
  if (run.status !== "mapping" || !run.mapping) throw new ImportError("Finish the mapping first.");
  const mapping: ImportMapping = { ...run.mapping, duplicates: choice };
  await db
    .update(schema.importRuns)
    .set({ mapping: encrypt(JSON.stringify(mapping), runCtx.mapping(runId)), updatedAt: new Date() })
    .where(eq(schema.importRuns.id, runId));
}

/* ─── Run control ──────────────────────────────────────────────────────── */

export async function beginRun(runId: string) {
  const run = await loadRun(runId);
  if (run.status !== "mapping") throw new ImportError("Finish the mapping first.");
  const progress = freshProgress();
  try {
    const adapter = await adapterFor(run);
    const all = await adapter.listProjects();
    const counts = run.projectIds.map((pid) => all.find((p) => p.id === pid)?.issueCount);
    progress.total = counts.every((c) => typeof c === "number") ? counts.reduce((s: number, c) => s + (c ?? 0), 0) : null;
  } catch {
    progress.total = null;
  }
  await db
    .update(schema.importRuns)
    .set({ status: "running", progress: progress as unknown as Record<string, unknown>, error: null, updatedAt: new Date() })
    .where(and(eq(schema.importRuns.id, runId), eq(schema.importRuns.status, "mapping")));
}

export async function pauseRun(runId: string) {
  await db
    .update(schema.importRuns)
    .set({ status: "paused", updatedAt: new Date() })
    .where(and(eq(schema.importRuns.id, runId), eq(schema.importRuns.status, "running")));
}

export async function resumeRun(runId: string) {
  const run = await loadRun(runId);
  if (run.status !== "paused") throw new ImportError("This import isn't paused.");
  const progress = { ...run.progress, retries: 0 };
  await db
    .update(schema.importRuns)
    .set({ status: "running", error: null, progress: progress as unknown as Record<string, unknown>, updatedAt: new Date() })
    .where(eq(schema.importRuns.id, runId));
}

async function acquireLease(runId: string): Promise<boolean> {
  const rows = await db
    .update(schema.importRuns)
    .set({ leaseUntil: sql.raw(`now() + interval '${LEASE_SECONDS} seconds'`) })
    .where(
      and(
        eq(schema.importRuns.id, runId),
        eq(schema.importRuns.status, "running"),
        sql`(${schema.importRuns.leaseUntil} is null or ${schema.importRuns.leaseUntil} < now())`,
      ),
    )
    .returning({ id: schema.importRuns.id });
  return rows.length > 0;
}

async function releaseLease(runId: string) {
  await db.update(schema.importRuns).set({ leaseUntil: null }).where(eq(schema.importRuns.id, runId));
}

/** Marks the run finished: status, timestamps, secrets wiped, uploaded file deleted. */
async function finishRun(run: LoadedRun, status: "done" | "failed" | "undone", progress: ImportProgress, error: string | null = null) {
  await db
    .update(schema.importRuns)
    .set({
      status,
      progress: progress as unknown as Record<string, unknown>,
      error,
      config: encrypt(JSON.stringify(withoutSecrets(run.config)), runCtx.config(run.id)),
      finishedAt: status === "undone" ? (run.finishedAt ?? new Date()) : new Date(),
      updatedAt: new Date(),
      leaseUntil: null,
    })
    .where(eq(schema.importRuns.id, run.id));
  const s = run.config.source;
  if ((s.kind === "jira_csv" || s.kind === "tuleap_csv" || s.kind === "csv") && status !== "undone") {
    await deleteFile(s.fileId).catch(() => {});
  }
  if (status !== "undone") await db.delete(schema.importPending).where(eq(schema.importPending.runId, run.id));
}

export type StepResult = {
  status: RunStatus;
  progress: ImportProgress;
  /** True when another step is still running (try again shortly). */
  busy?: boolean;
  error?: string;
};

/**
 * Processes one page of the current project (or one batch of the final pass).
 * Safe to call repeatedly: every item is recorded, so a retried step skips what's done.
 */
export async function runStep(runId: string, actorId: string): Promise<StepResult> {
  if (!(await acquireLease(runId))) {
    const run = await loadRun(runId);
    return { status: run.status, progress: run.progress, busy: run.status === "running" };
  }
  const run = await loadRun(runId);
  const progress = run.progress;
  const started = Date.now();
  try {
    if (!run.mapping) throw new ImportError("This import has no mapping.");
    const adapter = await adapterFor(run);
    const c = new StepContext(run, run.mapping, adapter, actorId, progress, started);
    if (progress.phase === "projects") await c.projectPage();
    if (progress.phase === "finalize" && !c.outOfTime()) await c.finalizeBatch();
    progress.retries = 0;
    if (progress.phase === "done") {
      await finishRun(run, "done", progress);
      return { status: "done", progress };
    }
    await saveProgress(runId, progress);
    const [row] = await db.select({ status: schema.importRuns.status }).from(schema.importRuns).where(eq(schema.importRuns.id, runId));
    return { status: (row?.status as RunStatus) ?? "running", progress };
  } catch (err) {
    const message = describeError(err);
    console.error("[import] step failed:", err instanceof Error ? err.message : err);
    progress.retries = (progress.retries ?? 0) + 1;
    progress.errors = [...progress.errors, message].slice(-10);
    if (progress.retries >= 3) {
      await finishRun(run, "failed", progress, message);
      return { status: "failed", progress, error: message };
    }
    await saveProgress(runId, progress);
    return { status: "running", progress, error: message };
  } finally {
    await releaseLease(runId).catch(() => {});
  }
}

export function describeError(err: unknown): string {
  if (err instanceof ImportSourceError || err instanceof ImportError) return err.message;
  return "Something went wrong while importing. It will retry; if it keeps failing, pause and try again later.";
}

/** Source id used for de-duplication. File rows add their key (or title) so two unrelated files don't collide. */
function itemSourceId(kind: SourceKind, issue: SourceIssue): string {
  if (kind === "jira_csv" || kind === "tuleap_csv") return `${issue.sourceId}|${issue.key}`;
  if (kind === "csv") return `${issue.sourceId}|${shortHash(issue.title)}`;
  return issue.sourceId;
}

/* ─── One step ─────────────────────────────────────────────────────────── */

type SubtaskPending = { kind: "subtask"; projectId: string; issue: SourceIssue };
type LinkPending = { kind: "link"; fromKey: string; type: "blocks" | "blocked_by"; targetKey: string };

class StepContext {
  private labelCache: Map<string, string> | null = null;
  private goalCache = new Map<string, string>();
  private cycleCache = new Map<string, string>();
  private keyCache = new Map<string, string | null>();
  private columnCache = new Map<string, Map<string, string>>();
  private fieldCache = new Map<string, FieldDef[]>();
  private titleCache = new Map<string, Set<string>>();
  private readonly sourceLabel: string;

  constructor(
    private run: LoadedRun,
    private mapping: ImportMapping,
    private adapter: SourceAdapter,
    private actorId: string,
    private progress: ImportProgress,
    private started: number,
  ) {
    this.sourceLabel = SOURCE_LABEL[run.kind];
  }

  outOfTime() {
    return Date.now() - this.started > STEP_BUDGET_MS;
  }

  private get counts() {
    return this.progress.counts;
  }

  /* ── items ── */

  /** Records an item; false if it already exists (another run or a retried step created it). */
  private async claim(entity: string, sourceId: string, targetId: string, opts: { key?: string; projectId?: string } = {}) {
    const rows = await db
      .insert(schema.importItems)
      .values({
        runId: this.run.id,
        sourceIdent: this.run.ident,
        entity,
        sourceId,
        sourceKey: opts.key ?? null,
        targetId,
        projectId: opts.projectId ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: schema.importItems.id });
    return rows.length > 0;
  }

  private async findItem(entity: string, sourceId: string) {
    const [row] = await db
      .select()
      .from(schema.importItems)
      .where(and(eq(schema.importItems.sourceIdent, this.run.ident), eq(schema.importItems.entity, entity), eq(schema.importItems.sourceId, sourceId)));
    return row ?? null;
  }

  private async dropItem(id: string) {
    await db.delete(schema.importItems).where(eq(schema.importItems.id, id));
  }

  /** Our task id for a source key (this import or, except for plain spreadsheets, an earlier one). */
  private async taskByKey(key: string): Promise<string | null> {
    if (this.keyCache.has(key)) return this.keyCache.get(key) ?? null;
    const rows = await db
      .select({ targetId: schema.importItems.targetId })
      .from(schema.importItems)
      .innerJoin(schema.tasks, sql`${schema.tasks.id}::text = ${schema.importItems.targetId}`)
      .where(
        and(
          eq(schema.importItems.sourceIdent, this.run.ident),
          eq(schema.importItems.entity, "task"),
          eq(schema.importItems.sourceKey, key),
          this.run.kind === "csv" ? eq(schema.importItems.runId, this.run.id) : undefined,
        ),
      )
      .orderBy(desc(schema.importItems.createdAt))
      .limit(1);
    const id = rows[0]?.targetId ?? null;
    if (id) this.keyCache.set(key, id);
    return id;
  }

  /* ── projects ── */

  async projectPage() {
    const ids = this.run.projectIds;
    while (this.progress.phase === "projects" && !this.outOfTime()) {
      const srcPid = ids[this.progress.projectIndex];
      if (!srcPid) {
        this.progress.phase = "finalize";
        return;
      }
      const projectId = await this.ensureTarget(srcPid);
      const page = await this.adapter.fetchIssues(srcPid, this.progress.cursor);
      const finished = await this.processPage(page.items, projectId);
      if (!finished) return; // out of time: the same page is fetched again next step, done items are skipped
      if (page.nextCursor) this.progress.cursor = page.nextCursor;
      else {
        this.progress.projectIndex++;
        this.progress.cursor = null;
      }
      // One page per step keeps steps short and progress visible.
      return;
    }
  }

  private async ensureTarget(srcPid: string): Promise<string> {
    let projectId = this.progress.targets[srcPid];
    const target = this.mapping.projects[srcPid];
    if (!target) throw new ImportError("A project has no destination. Edit the mapping.");
    if (!projectId) {
      if (target.target === "existing") {
        projectId = target.projectId;
        const [p] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, projectId));
        if (!p) throw new ImportError("The destination project no longer exists.");
      } else {
        projectId = randomUUID();
        const [clash] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.key, target.key));
        if (clash) throw new ImportError(`The key ${target.key} was taken by another project. Start again with a different key.`);
        // Record first: if the step dies after the insert, the item still points at the new project.
        await this.claim("project", `${srcPid}#${this.run.id}`, projectId, { key: srcPid, projectId });
        const color = PROJECT_COLORS[Object.keys(this.progress.targets).length % (PROJECT_COLORS.length - 1)];
        await db.insert(schema.projects).values({
          id: projectId,
          key: target.key,
          name: encrypt(target.name, dataCtx.projectName(projectId)),
          description: encrypt(`Imported from ${SOURCE_TITLE[this.run.kind]}.`, dataCtx.projectDesc(projectId)),
          color,
          ownerId: this.actorId,
        });
        this.counts.projects++;
      }
      this.progress.targets[srcPid] = projectId;
      await saveProgress(this.run.id, this.progress);
    }
    if (!this.progress.prepared[srcPid]) {
      if (target.target === "existing") {
        await this.claim("project", `${srcPid}#${this.run.id}`, projectId, { key: srcPid, projectId });
      }
      const wanted = new Set<string>();
      if (target.target === "new") wanted.add(this.actorId);
      for (const p of await this.adapter.listPeople(srcPid)) {
        const uid = this.mapping.people[p.sourceId];
        if (uid) wanted.add(uid);
      }
      if (wanted.size) {
        const added = await db
          .insert(schema.projectMembers)
          .values([...wanted].map((userId) => ({ projectId, userId })))
          .onConflictDoNothing()
          .returning({ userId: schema.projectMembers.userId });
        for (const a of added) {
          if (target.target === "existing") {
            await this.claim("member", `${projectId}:${a.userId}#${this.run.id}`, `${projectId}:${a.userId}`, { projectId });
          }
          this.counts.members++;
        }
      }
      this.progress.prepared[srcPid] = true;
      await saveProgress(this.run.id, this.progress);
    }
    return projectId;
  }

  /** Returns false if it ran out of time before finishing the page. */
  private async processPage(items: SourceIssue[], projectId: string): Promise<boolean> {
    // One query to learn which items earlier imports (or a retried step) already brought in.
    const ids = items.map((i) => itemSourceId(this.run.kind, i));
    const existing = ids.length
      ? await db
          .select()
          .from(schema.importItems)
          .where(
            and(
              eq(schema.importItems.sourceIdent, this.run.ident),
              inArray(schema.importItems.entity, ["task", "checklist", "goal"]),
              inArray(schema.importItems.sourceId, ids),
            ),
          )
      : [];
    const known = new Map(existing.map((e) => [`${e.entity}|${e.sourceId}`, e]));
    for (const issue of items) {
      if (this.outOfTime()) return false;
      try {
        await this.processIssue(issue, projectId, known);
      } catch (err) {
        if (err instanceof StepTimeout) return false;
        if (err instanceof ImportSourceError) throw err; // source trouble: retry the whole step
        console.error("[import] item failed:", issue.key, err instanceof Error ? err.message : err);
        this.counts.failed++;
        this.progress.processed++;
        this.progress.errors = [...this.progress.errors, `${issue.key}: could not be imported.`].slice(-10);
      }
    }
    return true;
  }

  private async processIssue(
    issue: SourceIssue,
    projectId: string,
    known: Map<string, typeof schema.importItems.$inferSelect>,
    opts: { fromPending?: boolean } = {},
  ) {
    const sid = itemSourceId(this.run.kind, issue);
    const status = statusOf(this.mapping, issue);
    const done = (entity: string) => known.get(`${entity}|${sid}`);

    if (issue.isEpic && this.mapping.options.epics) {
      const prev = await this.findItem("goal", `${issue.sourceId}@${projectId}`);
      if (prev && prev.runId !== this.run.id) {
        this.counts.skipped++;
      } else {
        await this.ensureGoal({ sourceId: issue.sourceId, name: issue.title }, projectId, issue, status === "done");
      }
      this.progress.processed++;
      return;
    }

    if (this.mapping.options.skipDone && status === "done") {
      this.counts.skipped++;
      this.progress.processed++;
      return;
    }

    if (done("checklist")) {
      this.counts.skipped++;
      this.progress.processed++;
      return;
    }

    const prevTask = done("task");
    if (prevTask) {
      const [exists] = await db.select({ id: schema.tasks.id }).from(schema.tasks).where(eq(schema.tasks.id, prevTask.targetId));
      if (exists) {
        if (prevTask.runId === this.run.id) await this.fillTask(prevTask.targetId, issue, sid, projectId); // finish a half-done item
        else this.counts.skipped++;
        this.progress.processed++;
        return;
      }
      await this.dropItem(prevTask.id); // the task was deleted since: import it again
    }

    if (issue.parentKey && !opts.fromPending) {
      const parentId = await this.taskByKey(issue.parentKey);
      if (parentId) await this.addChecklistItem(parentId, issue, sid, status);
      else await this.defer({ kind: "subtask", projectId, issue });
      this.progress.processed++;
      return;
    }

    await this.createTask(issue, sid, projectId, status);
    this.progress.processed++;
  }

  private async defer(p: SubtaskPending | LinkPending) {
    const id = randomUUID();
    await db.insert(schema.importPending).values({ id, runId: this.run.id, kind: p.kind, data: encrypt(JSON.stringify(p), pendingCtx(id)) });
  }

  /* ── tasks ── */

  private async createTask(issue: SourceIssue, sid: string, projectId: string, status: TaskStatus) {
    const id = randomUUID();
    if (this.mapping.duplicates === "skip" && (await this.isDuplicate(projectId, issue))) {
      this.counts.skipped++;
      this.counts.duplicates = (this.counts.duplicates ?? 0) + 1;
      return;
    }
    if (!(await this.claim("task", sid, id, { key: issue.key, projectId }))) {
      this.counts.skipped++;
      return;
    }
    const opts = this.mapping.options;
    const goalId = opts.epics && issue.epic ? await this.ensureGoal(issue.epic, projectId) : null;
    const cycleId = opts.sprints && issue.sprint ? await this.ensureCycle(issue.sprint, projectId) : null;
    const assigneeId = issue.assignee ? (this.mapping.people[issue.assignee.sourceId] ?? null) : null;
    const reporterId = issue.reporter ? (this.mapping.people[issue.reporter.sourceId] ?? null) : null;
    const col = columnTargetOf(this.mapping, issue);
    const customStatusId = col ? await this.ensureColumn(projectId, col.column, col.category) : null;

    const footer = [`Imported from ${issue.key} (${this.sourceLabel})`];
    if (issue.assignee && !assigneeId) footer.push(`Originally assigned to ${issue.assignee.name}`);
    const footerText = footer.join("\n");
    const description = (issue.description ?? "").trim();
    const room = 10_000 - footerText.length - 8;
    const notes = description ? `${clip(description, room)}\n\n---\n${footerText}` : footerText;

    const createdAt = validDate(issue.createdAt) ?? new Date();
    const completedAt = status === "done" ? (validDate(issue.resolvedAt) ?? new Date()) : null;
    const number = await allocateTaskNumber(projectId);
    await db.insert(schema.tasks).values({
      id,
      projectId,
      number,
      title: encrypt(clip(issue.title.trim() || issue.key, 300), dataCtx.taskTitle(id)),
      notes: encryptOpt(notes, dataCtx.taskNotes(id)),
      cadence: "once",
      status,
      priority: mapPriority(issue.priority),
      assigneeId,
      createdById: reporterId ?? this.actorId,
      dueDate: validDay(issue.dueDate),
      size: mapSize(issue.storyPoints),
      points: mapPoints(issue.storyPoints),
      type: mapType(issue.issueType),
      estimateMinutes: minutesOrNull(issue.estimateMinutes),
      remainingMinutes: minutesOrNull(issue.remainingMinutes),
      goalId,
      cycleId,
      customStatusId,
      position: number,
      completedAt,
      createdAt,
      updatedAt: new Date(),
    });
    this.keyCache.set(issue.key, id);
    this.counts.tasks++;

    // Timeline entry, written directly so no notifications or emails go out.
    const activityId = randomUUID();
    await db.insert(schema.taskActivity).values({
      id: activityId,
      taskId: id,
      actorId: this.actorId,
      kind: "imported",
      data: encrypt(JSON.stringify({ source: this.sourceLabel, key: issue.key }), activityCtx(activityId)),
    });
    this.titleCache.get(projectId)?.add(normName(clip(issue.title.trim() || issue.key, 300)));
    await this.fillTask(id, issue, sid, projectId);
  }

  /** Labels, comments, attachments and links: each is idempotent, so this can resume a half-imported task. */
  private async fillTask(taskId: string, issue: SourceIssue, sid: string, projectId: string) {
    await this.writeFields(taskId, projectId, issue);
    for (const name of new Set((issue.labels ?? []).map((l) => clip(l.trim(), 40)).filter(Boolean))) {
      const labelId = await this.ensureLabel(name);
      await db.insert(schema.taskLabels).values({ taskId, labelId }).onConflictDoNothing();
    }

    if (this.mapping.options.comments) {
      for (const c of issue.comments ?? []) {
        const body = c.body.trim();
        if (!body) continue;
        const id = randomUUID();
        if (!(await this.claim("comment", `${sid}:${c.sourceId}`, id))) continue;
        const authorId = c.author ? (this.mapping.people[c.author.sourceId] ?? null) : null;
        const text = clip(authorId || !c.author ? body : `${c.author.name}: ${body}`, 5000);
        await db.insert(schema.taskComments).values({
          id,
          taskId,
          authorId,
          body: encrypt(text, commentCtx(id)),
          createdAt: validDate(c.createdAt) ?? new Date(),
        });
        this.counts.comments++;
      }
    }

    if (this.mapping.options.attachments && issue.attachments?.length) {
      const [{ n }] = await db.select({ n: count() }).from(schema.attachments).where(eq(schema.attachments.taskId, taskId));
      let have = Number(n);
      for (const att of issue.attachments) {
        if (have >= MAX_ATTACHMENTS_PER_TASK) break;
        if (this.outOfTime()) throw new StepTimeout();
        if (att.size > MAX_ATTACHMENT_BYTES) {
          if (await this.claim("attachment_skipped", `${sid}:${att.sourceId}`, "-")) this.counts.attachmentsTooBig++;
          continue;
        }
        const existing = await this.findItem("attachment", `${sid}:${att.sourceId}`);
        if (existing) continue;
        const bytes = await this.adapter.downloadAttachment(att);
        if (bytes.length > MAX_ATTACHMENT_BYTES) {
          if (await this.claim("attachment_skipped", `${sid}:${att.sourceId}`, "-")) this.counts.attachmentsTooBig++;
          continue;
        }
        const id = randomUUID();
        if (!(await this.claim("attachment", `${sid}:${att.sourceId}`, id))) continue;
        const filename = cleanFilename(att.filename);
        await db.insert(schema.attachments).values({
          id,
          taskId,
          uploaderId: this.actorId,
          filename: encrypt(filename, attachmentCtx.filename(id)),
          contentType: cleanType(att.mimeType ?? ""),
          size: bytes.length,
          data: encryptBytes(Buffer.from(bytes), attachmentCtx.data(id)),
        });
        have++;
        this.counts.attachments++;
      }
    }

    for (const link of issue.links ?? []) {
      const other = await this.taskByKey(link.targetKey);
      if (other) await this.addDependency(link.type === "blocks" ? other : taskId, link.type === "blocks" ? taskId : other);
      else await this.defer({ kind: "link", fromKey: issue.key, type: link.type, targetKey: link.targetKey });
    }
  }

  /** `taskId` waits on `dependsOnId`. Skips self links and anything that would make a loop. */
  private async addDependency(taskId: string, dependsOnId: string) {
    if (taskId === dependsOnId) return;
    if (await this.reaches(dependsOnId, taskId)) return;
    const rows = await db
      .insert(schema.taskDependencies)
      .values({ taskId, dependsOnId, createdById: this.actorId })
      .onConflictDoNothing()
      .returning({ taskId: schema.taskDependencies.taskId });
    if (rows.length) this.counts.dependencies++;
  }

  private async reaches(from: string, target: string): Promise<boolean> {
    const seen = new Set<string>([from]);
    let frontier = [from];
    for (let depth = 0; frontier.length && depth < 50 && seen.size < 2000; depth++) {
      const rows = await db
        .select({ next: schema.taskDependencies.dependsOnId })
        .from(schema.taskDependencies)
        .where(inArray(schema.taskDependencies.taskId, frontier));
      frontier = [];
      for (const r of rows) {
        if (r.next === target) return true;
        if (!seen.has(r.next)) {
          seen.add(r.next);
          frontier.push(r.next);
        }
      }
    }
    return false;
  }

  private async addChecklistItem(parentId: string, issue: SourceIssue, sid: string, status: TaskStatus) {
    const id = randomUUID();
    if (!(await this.claim("checklist", sid, id, { key: issue.key }))) {
      this.counts.skipped++;
      return;
    }
    const [{ top }] = await db
      .select({ top: max(schema.checklistItems.position) })
      .from(schema.checklistItems)
      .where(eq(schema.checklistItems.taskId, parentId));
    const isDone = status === "done";
    await db.insert(schema.checklistItems).values({
      id,
      taskId: parentId,
      text: encrypt(clip(issue.title.trim() || issue.key, 300), checklistCtx(id)),
      done: isDone,
      doneAt: isDone ? (validDate(issue.resolvedAt) ?? new Date()) : null,
      position: (top ?? 0) + 1,
      createdAt: validDate(issue.createdAt) ?? new Date(),
    });
    this.counts.checklist++;
  }

  /* ── goals, cycles, labels ── */

  private async ensureGoal(epic: { sourceId: string; name: string }, projectId: string, issue?: SourceIssue, done = false): Promise<string> {
    const sourceId = `${epic.sourceId}@${projectId}`;
    const cached = this.goalCache.get(sourceId);
    if (cached) return cached;
    const prev = await this.findItem("goal", sourceId);
    if (prev) {
      const [g] = await db.select({ id: schema.goals.id }).from(schema.goals).where(eq(schema.goals.id, prev.targetId));
      if (g) {
        this.goalCache.set(sourceId, g.id);
        if (issue && prev.runId === this.run.id) {
          // The epic itself arrived after its children: fill in its details.
          await db
            .update(schema.goals)
            .set({
              name: encrypt(clip(epic.name.trim() || issue.key, 120), planCtx.goalName(g.id)),
              description: issue.description ? encrypt(clip(issue.description, 2000), planCtx.goalDesc(g.id)) : undefined,
              targetDate: validDay(issue.dueDate),
              status: done ? "done" : "active",
            })
            .where(eq(schema.goals.id, g.id));
        }
        return g.id;
      }
      await this.dropItem(prev.id);
    }
    const id = randomUUID();
    if (!(await this.claim("goal", sourceId, id, { key: issue?.key, projectId }))) {
      const again = await this.findItem("goal", sourceId);
      if (again) return again.targetId;
    }
    await db.insert(schema.goals).values({
      id,
      projectId,
      name: encrypt(clip(epic.name.trim() || "Epic", 120), planCtx.goalName(id)),
      description: issue?.description ? encrypt(clip(issue.description, 2000), planCtx.goalDesc(id)) : null,
      color: PROJECT_COLORS[this.counts.goals % PROJECT_COLORS.length],
      targetDate: validDay(issue?.dueDate),
      status: done ? "done" : "active",
    });
    this.goalCache.set(sourceId, id);
    this.counts.goals++;
    return id;
  }

  private async ensureCycle(sprint: NonNullable<SourceIssue["sprint"]>, projectId: string): Promise<string> {
    const sourceId = `${sprint.sourceId}@${projectId}`;
    const cached = this.cycleCache.get(sourceId);
    if (cached) return cached;
    const prev = await this.findItem("cycle", sourceId);
    if (prev) {
      const [c] = await db.select({ id: schema.cycles.id }).from(schema.cycles).where(eq(schema.cycles.id, prev.targetId));
      if (c) {
        this.cycleCache.set(sourceId, c.id);
        return c.id;
      }
      await this.dropItem(prev.id);
    }
    let status: "planned" | "active" | "completed" = sprint.state === "closed" ? "completed" : sprint.state === "active" ? "active" : "planned";
    if (status === "active") {
      // At most one active cycle per project (lib/planning.ts): extra active sprints become planned.
      const [active] = await db
        .select({ id: schema.cycles.id })
        .from(schema.cycles)
        .where(and(eq(schema.cycles.projectId, projectId), eq(schema.cycles.status, "active")))
        .limit(1);
      if (active) status = "planned";
    }
    const today = new Date().toISOString().slice(0, 10);
    const start = validDay(sprint.startDate?.slice(0, 10)) ?? (validDay(sprint.endDate?.slice(0, 10)) ? shiftDay(sprint.endDate!.slice(0, 10), -13) : today);
    let end = validDay(sprint.endDate?.slice(0, 10)) ?? shiftDay(start, 13);
    if (end < start) end = start;
    const id = randomUUID();
    if (!(await this.claim("cycle", sourceId, id, { projectId }))) {
      const again = await this.findItem("cycle", sourceId);
      if (again) return again.targetId;
    }
    await db.insert(schema.cycles).values({
      id,
      projectId,
      name: encrypt(clip(sprint.name.trim() || "Sprint", 120), planCtx.cycleName(id)),
      startDate: start,
      endDate: end,
      status,
      completedAt: status === "completed" ? new Date(`${end}T23:59:59Z`) : null,
    });
    this.cycleCache.set(sourceId, id);
    this.counts.cycles++;
    return id;
  }

  private async ensureLabel(name: string): Promise<string> {
    if (!this.labelCache) {
      this.labelCache = new Map();
      for (const r of await db.select({ id: schema.labels.id, name: schema.labels.name }).from(schema.labels).orderBy(asc(schema.labels.createdAt))) {
        const n = safe(r.name, labelCtx(r.id)).toLowerCase();
        if (n && !this.labelCache.has(n)) this.labelCache.set(n, r.id);
      }
    }
    const k = name.toLowerCase();
    const hit = this.labelCache.get(k);
    if (hit) return hit;
    const id = randomUUID();
    await this.claim("label", `${k}#${this.run.id}`, id);
    await db.insert(schema.labels).values({ id, name: encrypt(name, labelCtx(id)), color: PROJECT_COLORS[this.labelCache.size % PROJECT_COLORS.length] });
    this.labelCache.set(k, id);
    this.counts.labels++;
    return id;
  }

  /* ── duplicates, board columns, custom fields ── */

  private async isDuplicate(projectId: string, issue: SourceIssue) {
    let titles = this.titleCache.get(projectId);
    if (!titles) {
      titles = await projectTitles(projectId);
      this.titleCache.set(projectId, titles);
    }
    return titles.has(normName(clip(issue.title.trim() || issue.key, 300)));
  }

  /** The id of a board column by name; creates it (and the four standard columns, if the board had none). */
  private async ensureColumn(projectId: string, name: string, category: TaskStatus): Promise<string> {
    const n = normName(name);
    const cached = this.columnCache.get(projectId)?.get(n);
    if (cached) return cached;
    let cols = await projectColumns(projectId);
    const byName = () => new Map(cols.map((c) => [normName(c.name), c.id]));
    this.columnCache.set(projectId, byName());
    const hit = this.columnCache.get(projectId)!.get(n);
    if (hit) return hit;

    const insert = async (key: string, colName: string, cat: TaskStatus, position: number) => {
      const prev = await this.findItem("column", `${projectId}:${key}#${this.run.id}`);
      const id = prev?.targetId ?? randomUUID();
      if (!prev) await this.claim("column", `${projectId}:${key}#${this.run.id}`, id, { projectId });
      await db
        .insert(schema.projectStatuses)
        .values({ id, projectId, name: encrypt(colName, statusNameCtx(id)), category: cat, position })
        .onConflictDoNothing();
      this.counts.columns = (this.counts.columns ?? 0) + 1;
      return id;
    };
    // A board with no columns of its own shows the four standard ones; keep them when adding a column.
    if (!cols.length) {
      for (const [i, cat] of CATEGORY_ORDER.entries()) await insert(`base:${cat}`, BASE_NAME[cat], cat, (i + 1) * 1024);
      cols = await projectColumns(projectId);
      this.columnCache.set(projectId, byName());
      const again = this.columnCache.get(projectId)!.get(n);
      if (again) return again;
    }
    // After the last column of the same kind (or of the kinds before it).
    const rank = CATEGORY_ORDER.indexOf(category);
    let after = -1;
    cols.forEach((c, i) => {
      if (CATEGORY_ORDER.indexOf(c.category) <= rank) after = i;
    });
    const lo = after >= 0 ? cols[after].position : 0;
    const hi = cols[after + 1]?.position;
    const position = hi === undefined ? lo + 1024 : (lo + hi) / 2;
    const id = await insert(`name:${n}`, clip(name.trim(), 40), category, position);
    this.columnCache.get(projectId)!.set(n, id);
    return id;
  }

  /** A project's custom field by name; creates it with the chosen kind. */
  private async ensureField(projectId: string, name: string, kind: ImportFieldKind): Promise<FieldDef> {
    let defs = this.fieldCache.get(projectId);
    if (!defs) {
      defs = await loadFields(projectId);
      this.fieldCache.set(projectId, defs);
    }
    const n = normName(name);
    const hit = defs.find((d) => normName(d.name) === n);
    if (hit) return hit;
    const sid = `${projectId}:${n}#${this.run.id}`;
    const prev = await this.findItem("field", sid);
    const id = prev?.targetId ?? randomUUID();
    if (!prev) await this.claim("field", sid, id, { projectId });
    const position = defs.reduce((m, d) => Math.max(m, d.position), -1) + 1;
    await db
      .insert(schema.projectFields)
      .values({
        id,
        projectId,
        name: encrypt(clip(name.trim(), 60), fieldCtx.name(id)),
        kind,
        options: kind === "select" ? encrypt("[]", fieldCtx.options(id)) : null,
        position,
      })
      .onConflictDoNothing();
    this.counts.fields = (this.counts.fields ?? 0) + 1;
    const def: FieldDef = { id, name: clip(name.trim(), 60), kind, options: [], requiredForDone: false, position };
    defs.push(def);
    return def;
  }

  /** Extra source columns into the custom fields the admin chose (new choice-list values are added). */
  private async writeFields(taskId: string, projectId: string, issue: SourceIssue) {
    const fields = this.mapping.fields;
    if (!fields || !issue.extra) return;
    for (const [column, target] of Object.entries(fields)) {
      const raw = issue.extra[column];
      if (!raw) continue;
      const def = await this.ensureField(projectId, target.name, target.kind);
      const value = fieldValue(def.kind, raw);
      if (value === null) continue;
      if (def.kind === "select" && !def.options.includes(value)) {
        if (def.options.length >= 100) continue;
        def.options = [...def.options, value];
        await db
          .update(schema.projectFields)
          .set({ options: encrypt(JSON.stringify(def.options), fieldCtx.options(def.id)) })
          .where(eq(schema.projectFields.id, def.id));
      }
      await db
        .insert(schema.taskFieldValues)
        .values({ taskId, fieldId: def.id, value: encrypt(value, fieldCtx.value(taskId, def.id)) })
        .onConflictDoNothing();
    }
  }

  /* ── final pass: sub-tasks whose parent came later, links whose other end came later ── */

  async finalizeBatch() {
    while (!this.outOfTime()) {
      const rows = await db
        .select()
        .from(schema.importPending)
        .where(eq(schema.importPending.runId, this.run.id))
        .orderBy(desc(schema.importPending.kind), asc(schema.importPending.createdAt)) // "subtask" before "link"
        .limit(100);
      if (!rows.length) {
        this.progress.phase = "done";
        return;
      }
      for (const row of rows) {
        if (this.outOfTime()) return;
        let p: SubtaskPending | LinkPending | null = null;
        try {
          p = JSON.parse(decrypt(row.data, pendingCtx(row.id))) as SubtaskPending | LinkPending;
        } catch {
          p = null;
        }
        try {
          if (p?.kind === "subtask") {
            const sid = itemSourceId(this.run.kind, p.issue);
            const parentId = p.issue.parentKey ? await this.taskByKey(p.issue.parentKey) : null;
            if (parentId) await this.addChecklistItem(parentId, p.issue, sid, statusOf(this.mapping, p.issue));
            else await this.processIssue(p.issue, p.projectId, new Map(), { fromPending: true });
          } else if (p?.kind === "link") {
            const from = await this.taskByKey(p.fromKey);
            const to = await this.taskByKey(p.targetKey);
            if (from && to) await this.addDependency(p.type === "blocks" ? to : from, p.type === "blocks" ? from : to);
          }
        } catch (err) {
          if (err instanceof StepTimeout) return;
          if (err instanceof ImportSourceError) throw err;
          console.error("[import] pending item failed:", err instanceof Error ? err.message : err);
          this.counts.failed++;
        }
        await db.delete(schema.importPending).where(eq(schema.importPending.id, row.id));
      }
    }
  }
}

class StepTimeout extends Error {}

function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Same rules as uploaded attachments: no path, no control characters, bounded length. */
function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f"<>|*?:]/g, "").replace(/\s+/g, " ").trim();
  if (!clean || clean === "." || clean === "..") return "file";
  if (clean.length <= 200) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 12 ? clean.slice(dot) : "";
  return clean.slice(0, 200 - ext.length) + ext;
}

function cleanType(type: string): string {
  const t = type.toLowerCase().split(";")[0].trim();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/.test(t) ? t : "application/octet-stream";
}

/* ─── Undo ─────────────────────────────────────────────────────────────── */

const UNDO_BATCH = 500;

/**
 * Deletes what the run created, a batch at a time (call until `done`).
 * Order: checklist items on older tasks, tasks (their comments, files, labels and
 * links go with them), goals, cycles, new labels nobody else uses, members it
 * added, and new projects that are now empty.
 */
export async function undoRun(runId: string): Promise<{ done: boolean; progress: ImportProgress }> {
  const run = await loadRun(runId);
  if (run.status === "running") throw new ImportError("Pause the import before undoing it.");
  if (run.status === "undone") return { done: true, progress: run.progress };
  if (!["done", "failed", "paused"].includes(run.status)) throw new ImportError("Nothing to undo yet.");
  const progress = run.progress;
  if (!progress.undoing) {
    progress.undoing = true;
    await saveProgress(runId, progress);
  }
  const started = Date.now();
  const I = schema.importItems;
  const items = (entity: string) =>
    db
      .select({ id: I.id, targetId: I.targetId })
      .from(I)
      .where(and(eq(I.runId, runId), eq(I.entity, entity)))
      .limit(UNDO_BATCH);
  const uuidOnly = (rows: { targetId: string }[]) => rows.map((r) => r.targetId).filter((t) => /^[0-9a-f-]{36}$/i.test(t));
  const forget = (rows: { id: string }[]) => (rows.length ? db.delete(I).where(inArray(I.id, rows.map((r) => r.id))) : Promise.resolve());

  const simple: [string, (ids: string[]) => Promise<unknown>][] = [
    ["checklist", (ids) => db.delete(schema.checklistItems).where(inArray(schema.checklistItems.id, ids))],
    ["comment", (ids) => db.delete(schema.taskComments).where(inArray(schema.taskComments.id, ids))],
    ["attachment", (ids) => db.delete(schema.attachments).where(inArray(schema.attachments.id, ids))],
    ["task", (ids) => db.delete(schema.tasks).where(inArray(schema.tasks.id, ids))],
    ["goal", (ids) => db.delete(schema.goals).where(inArray(schema.goals.id, ids))],
    ["cycle", (ids) => db.delete(schema.cycles).where(inArray(schema.cycles.id, ids))],
    ["attachment_skipped", async () => {}],
  ];
  for (const [entity, del] of simple) {
    for (;;) {
      if (Date.now() - started > STEP_BUDGET_MS) return { done: false, progress };
      const rows = await items(entity);
      if (!rows.length) break;
      const ids = uuidOnly(rows);
      if (ids.length) await del(ids);
      await forget(rows);
    }
  }

  // Labels it created, unless other tasks use them now.
  for (;;) {
    const rows = await items("label");
    if (!rows.length) break;
    for (const r of rows) {
      const [used] = await db.select({ n: count() }).from(schema.taskLabels).where(eq(schema.taskLabels.labelId, r.targetId));
      if (!Number(used?.n)) await db.delete(schema.labels).where(eq(schema.labels.id, r.targetId));
    }
    await forget(rows);
  }

  // Custom fields it created, unless values were entered since; board columns it created, unless tasks sit in them.
  for (;;) {
    const rows = await items("field");
    if (!rows.length) break;
    for (const id of uuidOnly(rows)) {
      const [used] = await db.select({ n: count() }).from(schema.taskFieldValues).where(eq(schema.taskFieldValues.fieldId, id));
      if (!Number(used?.n)) await db.delete(schema.projectFields).where(eq(schema.projectFields.id, id));
    }
    await forget(rows);
  }
  for (;;) {
    const rows = await items("column");
    if (!rows.length) break;
    for (const id of uuidOnly(rows)) {
      const [used] = await db.select({ n: count() }).from(schema.tasks).where(eq(schema.tasks.customStatusId, id));
      if (!Number(used?.n)) await db.delete(schema.projectStatuses).where(eq(schema.projectStatuses.id, id));
    }
    await forget(rows);
  }

  // Members it added to existing projects (never the owner).
  for (;;) {
    const rows = await items("member");
    if (!rows.length) break;
    for (const r of rows) {
      const [projectId, userId] = r.targetId.split(":");
      const [p] = await db.select({ ownerId: schema.projects.ownerId }).from(schema.projects).where(eq(schema.projects.id, projectId));
      if (p && p.ownerId !== userId) {
        await db
          .delete(schema.projectMembers)
          .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, userId)));
      }
    }
    await forget(rows);
  }

  // Projects it created, if nobody added their own work since.
  let kept = progress.keptProjects ?? 0;
  for (;;) {
    const rows = await db
      .select({ id: I.id, targetId: I.targetId, sourceId: I.sourceId })
      .from(I)
      .where(and(eq(I.runId, runId), eq(I.entity, "project")))
      .limit(UNDO_BATCH);
    if (!rows.length) break;
    for (const r of rows) {
      const created = Object.entries(run.mapping?.projects ?? {}).some(
        ([pid, t]) => t.target === "new" && `${pid}#${runId}` === r.sourceId,
      );
      if (!created) continue;
      const [{ n }] = await db.select({ n: count() }).from(schema.tasks).where(eq(schema.tasks.projectId, r.targetId));
      if (Number(n) === 0) await db.delete(schema.projects).where(eq(schema.projects.id, r.targetId));
      else kept++;
    }
    await forget(rows);
  }
  progress.keptProjects = kept;
  await db.delete(I).where(eq(I.runId, runId));
  await db.delete(schema.importPending).where(eq(schema.importPending.runId, runId));
  progress.undoing = false;
  await finishRun(run, "undone", progress, run.error);
  return { done: true, progress };
}

/* ─── Listing ──────────────────────────────────────────────────────────── */

export type RunSummary = {
  id: string;
  kind: SourceKind;
  label: string;
  status: RunStatus;
  counts: ImportCounts;
  processed: number;
  total: number | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  createdByName: string | null;
  undoing: boolean;
  projectIds: string[];
  targets: Record<string, string>;
};

export async function listRuns(limit = 30): Promise<RunSummary[]> {
  const rows = await db
    .select({ run: schema.importRuns, name: schema.users.name })
    .from(schema.importRuns)
    .leftJoin(schema.users, eq(schema.users.id, schema.importRuns.createdById))
    .orderBy(desc(schema.importRuns.createdAt))
    .limit(limit);
  const out: RunSummary[] = [];
  for (const r of rows) {
    let run: LoadedRun;
    try {
      run = decodeRun(r.run);
    } catch {
      continue;
    }
    out.push(summaryOf(run, r.name));
  }
  return out;
}

export function summaryOf(run: LoadedRun, createdByName: string | null = null): RunSummary {
  return {
    id: run.id,
    kind: run.kind,
    label: run.config.label,
    status: run.status,
    counts: run.progress.counts,
    processed: run.progress.processed,
    total: run.progress.total,
    error: run.error,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    createdByName,
    undoing: !!run.progress.undoing,
    projectIds: run.projectIds,
    targets: run.progress.targets,
  };
}

/** Removes a run that never started (and its uploaded file). */
export async function discardRun(runId: string) {
  const run = await loadRun(runId);
  if (!["draft", "mapping"].includes(run.status)) throw new ImportError("Only imports that haven't started can be discarded.");
  const s = run.config.source;
  if (s.kind === "jira_csv" || s.kind === "tuleap_csv" || s.kind === "csv") await deleteFile(s.fileId).catch(() => {});
  await db.delete(schema.importRuns).where(eq(schema.importRuns.id, runId));
}
