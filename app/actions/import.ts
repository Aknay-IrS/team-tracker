"use server";

import { revalidatePath } from "next/cache";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireAdmin, type CurrentUser } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { decrypt } from "@/lib/crypto";
import { ctx } from "@/lib/data";
import {
  beginRun,
  describeError,
  discardRun,
  getMappingData,
  ImportError,
  listRuns,
  listSourceProjects,
  loadRun,
  pauseRun,
  previewRun,
  resumeRun,
  runStep,
  saveColumnMapping,
  saveMapping,
  setDuplicateChoice,
  startRun,
  summaryOf,
  undoRun,
  type ImportProgress,
  type MappingData,
  type PreviewResult,
  type RunStatus,
  type RunSummary,
  type SetupProject,
} from "@/lib/import/engine";
import { appendChunk, createFile, FileError, FILE_LIMITS, fileInfo, finishFile, sampleRows, storeParsedFile } from "@/lib/import/files";
import { getAdapter } from "@/lib/import/registry";
import { guessCsvMapping } from "@/lib/import/sources/csv";
import { ImportSourceError, type CsvColumnMapping, type ImportMapping, type SourceConfig, type SourceKind } from "@/lib/import/types";

type Fail = { ok: false; error: string; code?: "password" };
type Result<T extends object = object> = ({ ok: true } & T) | Fail;

const MIN = 60_000;
const fail = (error: string, code?: Fail["code"]): Fail => ({ ok: false, error, code });
const changed = () => revalidatePath("/", "layout");
const Id = z.string().uuid();

function asFail(err: unknown): Fail {
  if (err instanceof ImportError || err instanceof ImportSourceError || err instanceof FileError) return fail(err.message);
  console.error("[import] action failed:", err instanceof Error ? err.message : err);
  return fail(describeError(err));
}

async function admin(bucket: string, limit: number, windowMs: number): Promise<{ user: CurrentUser } | Fail> {
  const user = await requireAdmin();
  if (!(await hit(`import-${bucket}`, user.id, limit, windowMs))) return fail("Too many requests. Wait a few minutes and try again.");
  return { user };
}

/** Admin + re-entered password, for anything that stores credentials. */
async function confirmAdmin(password: unknown): Promise<{ user: CurrentUser } | Fail> {
  const user = await requireAdmin();
  if (typeof password !== "string" || !password || password.length > 256) return fail("Enter your password to confirm.", "password");
  if (!(await hit("import-password", user.id, 10, 15 * MIN))) return fail("Too many password attempts. Wait 15 minutes and try again.", "password");
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, user.id));
  if (!(await verifyPassword(row?.hash ?? null, password))) {
    await audit(user.id, "import.password_failed");
    return fail("That password isn't right.", "password");
  }
  return { user };
}

/* ─── Overview ─────────────────────────────────────────────────────────── */

export type ImportOverview = {
  runs: RunSummary[];
  projects: { id: string; key: string; name: string }[];
  users: { id: string; name: string; email: string }[];
};

export async function getImportOverview(): Promise<ImportOverview> {
  await requireAdmin();
  const [runs, projects, users] = await Promise.all([
    listRuns(),
    db.select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name, status: schema.projects.status }).from(schema.projects),
    db
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.status, "active"))
      .orderBy(asc(schema.users.name)),
  ]);
  return {
    runs,
    projects: projects
      .filter((p) => p.status !== "archived")
      .map((p) => {
        let name = "";
        try {
          name = decrypt(p.name, ctx.projectName(p.id));
        } catch {}
        return { id: p.id, key: p.key, name };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    users,
  };
}

/* ─── Connect (Jira Cloud, Tuleap) ─────────────────────────────────────── */

const ApiConfig = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("jira_cloud"),
    siteUrl: z.string().trim().min(1, "Enter your Jira site.").max(300),
    email: z.string().trim().email("Enter the email you sign in to Jira with.").max(254),
    apiToken: z.string().trim().min(1, "Paste your API token.").max(1000),
  }),
  z.object({
    kind: z.literal("tuleap"),
    baseUrl: z.string().trim().min(1, "Enter your Tuleap address.").max(300),
    accessKey: z.string().trim().min(1, "Paste your access key.").max(1000),
  }),
]);
export type ApiConfigInput = z.input<typeof ApiConfig>;

export async function testImportConnection(input: ApiConfigInput): Promise<Result<{ accountName?: string }>> {
  const auth = await admin("test", 30, 15 * MIN);
  if ("ok" in auth) return auth;
  const parsed = ApiConfig.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  try {
    const adapter = await getAdapter(parsed.data as SourceConfig);
    const check = await adapter.check();
    return check.ok ? { ok: true, accountName: check.accountName } : fail(check.error);
  } catch (err) {
    return asFail(err);
  }
}

/** Saves the credentials (encrypted) on a new import. Requires the admin's password. */
export async function createConnectedImport(input: ApiConfigInput, password: string): Promise<Result<{ runId: string; accountName?: string }>> {
  const auth = await confirmAdmin(password);
  if ("ok" in auth) return auth;
  const parsed = ApiConfig.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  try {
    const { id, accountName } = await startRun(auth.user.id, parsed.data as SourceConfig);
    await audit(auth.user.id, "import.connect", { type: "import", id }, parsed.data.kind);
    return { ok: true, runId: id, accountName };
  } catch (err) {
    return asFail(err);
  }
}

/* ─── Upload (CSV in chunks, Excel in one go) ──────────────────────────── */

const FileKind = z.enum(["jira_csv", "tuleap_csv", "csv"]);
const Cell = z.string().max(FILE_LIMITS.maxCell);

const BeginUpload = z.object({
  name: z.string().trim().min(1).max(200),
  headers: z.array(z.string().max(200)).min(1).max(FILE_LIMITS.maxColumns),
  totalRows: z.number().int().min(1).max(FILE_LIMITS.maxRows),
});

export async function beginImportUpload(input: z.input<typeof BeginUpload>): Promise<Result<{ fileId: string }>> {
  const auth = await admin("upload", 800, 60 * MIN);
  if ("ok" in auth) return auth;
  const parsed = BeginUpload.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  try {
    const fileId = await createFile(auth.user.id, parsed.data.name, parsed.data.headers, parsed.data.totalRows);
    return { ok: true, fileId };
  } catch (err) {
    return asFail(err);
  }
}

const Chunk = z.object({
  fileId: Id,
  idx: z.number().int().min(0).max(FILE_LIMITS.maxChunks),
  startRow: z.number().int().min(0).max(FILE_LIMITS.maxRows),
  rows: z.array(z.array(Cell).max(FILE_LIMITS.maxColumns)).min(1).max(FILE_LIMITS.maxChunkRows),
});

export async function uploadImportChunk(input: z.input<typeof Chunk>): Promise<Result> {
  const auth = await admin("upload", 800, 60 * MIN);
  if ("ok" in auth) return auth;
  const parsed = Chunk.safeParse(input);
  if (!parsed.success) return fail("That part of the file couldn't be read.");
  try {
    await appendChunk(auth.user.id, parsed.data.fileId, parsed.data.idx, parsed.data.startRow, parsed.data.rows);
    return { ok: true };
  } catch (err) {
    return asFail(err);
  }
}

/** Finishes an upload and creates the import for it. */
export async function finishImportUpload(input: { fileId: string; kind: string }): Promise<Result<{ runId: string; accountName?: string }>> {
  const auth = await admin("upload", 800, 60 * MIN);
  if ("ok" in auth) return auth;
  const parsed = z.object({ fileId: Id, kind: FileKind }).safeParse(input);
  if (!parsed.success) return fail("Invalid upload.");
  try {
    await finishFile(auth.user.id, parsed.data.fileId);
    const { id, accountName } = await startRun(auth.user.id, { kind: parsed.data.kind, fileId: parsed.data.fileId });
    await audit(auth.user.id, "import.upload", { type: "import", id }, parsed.data.kind);
    return { ok: true, runId: id, accountName };
  } catch (err) {
    return asFail(err);
  }
}

/** Excel (.xlsx, up to 4 MB): parsed on the server into the same rows as a CSV. FormData: `file`, `kind`. */
export async function uploadImportWorkbook(form: FormData): Promise<Result<{ runId: string; accountName?: string }>> {
  const auth = await admin("upload", 800, 60 * MIN);
  if ("ok" in auth) return auth;
  const file = form.get("file");
  const kind = FileKind.safeParse(form.get("kind"));
  if (!kind.success) return fail("Choose a file type.");
  if (!(file instanceof File)) return fail("Choose a file to upload.");
  if (file.size === 0) return fail("That file is empty.");
  if (file.size > FILE_LIMITS.xlsxBytes) return fail("Excel files can be up to 4 MB. Save it as CSV for bigger files.");
  try {
    const { headers, rows } = await readWorkbook(Buffer.from(await file.arrayBuffer()));
    if (!headers.length || !rows.length) return fail("The first sheet has no rows.");
    if (rows.length > FILE_LIMITS.maxRows) return fail(`Files can have up to ${FILE_LIMITS.maxRows.toLocaleString("en-US")} rows.`);
    const fileId = await storeParsedFile(auth.user.id, file.name, headers, rows);
    const { id, accountName } = await startRun(auth.user.id, { kind: kind.data, fileId });
    await audit(auth.user.id, "import.upload", { type: "import", id }, `${kind.data} (xlsx)`);
    return { ok: true, runId: id, accountName };
  } catch (err) {
    if (err instanceof Error && /zip|signature|end of central/i.test(err.message)) return fail("That isn't a readable .xlsx file.");
    return asFail(err);
  }
}

async function readWorkbook(buf: Buffer): Promise<{ headers: string[]; rows: string[][] }> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return { headers: [], rows: [] };
  const text = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    if (v instanceof Date) return v.toISOString();
    if (typeof v === "object") {
      const o = v as { richText?: { text: string }[]; text?: unknown; result?: unknown; hyperlink?: string; error?: string };
      if (o.richText) return o.richText.map((r) => r.text).join("");
      if (o.text !== undefined) return text(o.text);
      if (o.result !== undefined) return text(o.result);
      if (o.hyperlink) return o.hyperlink;
      if (o.error) return "";
      return "";
    }
    return String(v);
  };
  const all: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    all.push(values.map(text));
  });
  const headers = (all.shift() ?? []).map((h) => h.trim());
  while (headers.length && !headers[headers.length - 1]) headers.pop();
  const width = headers.length;
  const rows = all
    .map((r) => {
      const out = r.slice(0, width);
      while (out.length < width) out.push("");
      return out;
    })
    .filter((r) => r.some((v) => v.trim()));
  return { headers, rows };
}

/* ─── Generic spreadsheet: column mapping ──────────────────────────────── */

export type ColumnSetup = { headers: string[]; sample: string[][]; mapping: CsvColumnMapping; totalRows: number };

export async function getColumnSetup(runId: string): Promise<Result<{ setup: ColumnSetup }>> {
  await requireAdmin();
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    const run = await loadRun(runId);
    if (run.config.source.kind !== "csv") return fail("Column mapping is only for spreadsheet files.");
    const info = await fileInfo(run.config.source.fileId);
    if (!info) return fail("The uploaded file is no longer available. Upload it again.");
    const sample = await sampleRows(info.id, 5);
    const mapping = run.config.source.mapping && Object.keys(run.config.source.mapping).length ? run.config.source.mapping : guessCsvMapping(info.headers);
    return { ok: true, setup: { headers: info.headers, sample, mapping, totalRows: info.totalRows } };
  } catch (err) {
    return asFail(err);
  }
}

const ColumnMapping = z.record(z.string().max(40), z.string().max(200));

export async function saveImportColumns(runId: string, mapping: Record<string, string>): Promise<Result> {
  await requireAdmin();
  const parsed = ColumnMapping.safeParse(mapping);
  if (!Id.safeParse(runId).success || !parsed.success) return fail("Invalid column mapping.");
  const allowed = new Set([
    "key", "title", "description", "status", "priority", "assigneeEmail", "assigneeName", "reporterEmail",
    "dueDate", "labels", "storyPoints", "sprint", "epic", "parentKey", "createdAt", "project",
  ]);
  const clean = Object.fromEntries(Object.entries(parsed.data).filter(([k, v]) => allowed.has(k) && v));
  try {
    await saveColumnMapping(runId, clean);
    return { ok: true };
  } catch (err) {
    return asFail(err);
  }
}

/* ─── Projects, mapping, preview ───────────────────────────────────────── */

export async function getImportProjects(runId: string): Promise<Result<{ projects: SetupProject[] }>> {
  const auth = await admin("read", 600, 15 * MIN);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    return { ok: true, projects: await listSourceProjects(runId) };
  } catch (err) {
    return asFail(err);
  }
}

const SourceIds = z.array(z.string().min(1).max(200)).min(1, "Choose at least one project.").max(50);

export async function getImportMappingData(
  runId: string,
  projectIds: string[],
  targetProjectIds: string[] = [],
): Promise<Result<{ data: MappingData }>> {
  const auth = await admin("read", 600, 15 * MIN);
  if ("ok" in auth) return auth;
  const ids = SourceIds.safeParse(projectIds);
  const targets = z.array(Id).max(50).safeParse(targetProjectIds);
  if (!Id.safeParse(runId).success || !ids.success) return fail(ids.success ? "Import not found." : ids.error.issues[0].message);
  if (!targets.success) return fail("Invalid destination projects.");
  try {
    return { ok: true, data: await getMappingData(runId, ids.data, targets.data) };
  } catch (err) {
    return asFail(err);
  }
}

const Status = z.enum(["todo", "in_progress", "blocked", "done"]);
const Mapping = z.object({
  projects: z.record(
    z.string().max(200),
    z.discriminatedUnion("target", [
      z.object({ target: z.literal("existing"), projectId: Id }),
      z.object({ target: z.literal("new"), key: z.string().trim().max(10), name: z.string().trim().min(1, "Give each new project a name.").max(120) }),
    ]),
  ),
  statuses: z.record(
    z.string().max(300),
    z.union([Status, z.object({ column: z.string().trim().min(1, "Give each new column a name.").max(40), category: Status })]),
  ),
  fields: z
    .record(
      z.string().max(300),
      z.object({ name: z.string().trim().min(1, "Give each new field a name.").max(60), kind: z.enum(["text", "number", "select", "date"]) }),
    )
    .refine((r) => Object.keys(r).length <= 100, "Too many fields.")
    .optional(),
  duplicates: z.enum(["skip", "import"]).optional(),
  people: z.record(z.string().max(300), Id.nullable()),
  options: z.object({
    comments: z.boolean(),
    attachments: z.boolean(),
    sprints: z.boolean(),
    epics: z.boolean(),
    skipDone: z.boolean(),
  }),
});

export async function saveImportMapping(runId: string, projectIds: string[], mapping: ImportMapping): Promise<Result> {
  await requireAdmin();
  const ids = SourceIds.safeParse(projectIds);
  const m = Mapping.safeParse(mapping);
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  if (!ids.success) return fail(ids.error.issues[0].message);
  if (!m.success) return fail(m.error.issues[0].message);
  try {
    await saveMapping(runId, ids.data, m.data);
    return { ok: true };
  } catch (err) {
    return asFail(err);
  }
}

export async function getImportPreview(runId: string): Promise<Result<{ preview: PreviewResult }>> {
  const auth = await admin("read", 600, 15 * MIN);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    return { ok: true, preview: await previewRun(runId) };
  } catch (err) {
    return asFail(err);
  }
}

/* ─── Running ──────────────────────────────────────────────────────────── */

export type RunState = {
  summary: RunSummary;
  kind: SourceKind;
  status: RunStatus;
  projectIds: string[];
  mapping: ImportMapping | null;
};

export async function getImportRun(runId: string): Promise<Result<{ run: RunState }>> {
  await requireAdmin();
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    const run = await loadRun(runId);
    return {
      ok: true,
      run: { summary: summaryOf(run), kind: run.kind, status: run.status, projectIds: run.projectIds, mapping: run.mapping },
    };
  } catch (err) {
    return asFail(err);
  }
}

export async function setImportDuplicates(runId: string, choice: "skip" | "import"): Promise<Result> {
  const auth = await admin("control", 200, 15 * MIN);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(runId).success || !["skip", "import"].includes(choice)) return fail("Import not found.");
  try {
    await setDuplicateChoice(runId, choice);
    return { ok: true };
  } catch (err) {
    return asFail(err);
  }
}

export async function startImport(runId: string): Promise<Result> {
  const auth = await admin("control", 200, 15 * MIN);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    await beginRun(runId);
    await audit(auth.user.id, "import.start", { type: "import", id: runId });
    return { ok: true };
  } catch (err) {
    return asFail(err);
  }
}

export type StepOutcome = Result<{ status: RunStatus; progress: ImportProgress; busy?: boolean; warning?: string }>;

/** Runs one step. The page calls this in a loop while the import is running. */
export async function runImportStep(runId: string): Promise<StepOutcome> {
  const auth = await admin("step", 6000, 60 * MIN);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    const r = await runStep(runId, auth.user.id);
    if (r.status === "done" && !r.busy) {
      const c = r.progress.counts;
      await audit(auth.user.id, "import.finish", { type: "import", id: runId }, `${c.tasks} tasks, ${c.skipped} skipped, ${c.failed} failed`);
      changed();
    } else if (r.status === "failed" && r.error) {
      await audit(auth.user.id, "import.fail", { type: "import", id: runId }, r.error);
    }
    return { ok: true, status: r.status, progress: r.progress, busy: r.busy, warning: r.error };
  } catch (err) {
    return asFail(err);
  }
}

export async function pauseImport(runId: string): Promise<Result> {
  await requireAdmin();
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  await pauseRun(runId);
  return { ok: true };
}

export async function resumeImport(runId: string): Promise<Result> {
  const auth = await admin("control", 200, 15 * MIN);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    await resumeRun(runId);
    return { ok: true };
  } catch (err) {
    return asFail(err);
  }
}

/** Undoes a batch; call until `done`. */
export async function undoImport(runId: string): Promise<Result<{ done: boolean; keptProjects: number }>> {
  const auth = await admin("undo", 2000, 60 * MIN);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    const before = await loadRun(runId);
    if (!before.progress.undoing && before.status !== "undone") await audit(auth.user.id, "import.undo_start", { type: "import", id: runId });
    const r = await undoRun(runId);
    if (r.done) {
      await audit(auth.user.id, "import.undo", { type: "import", id: runId });
      changed();
    }
    return { ok: true, done: r.done, keptProjects: r.progress.keptProjects ?? 0 };
  } catch (err) {
    return asFail(err);
  }
}

export async function discardImport(runId: string): Promise<Result> {
  const auth = await admin("control", 200, 15 * MIN);
  if ("ok" in auth) return auth;
  if (!Id.safeParse(runId).success) return fail("Import not found.");
  try {
    await discardRun(runId);
    await audit(auth.user.id, "import.discard", { type: "import", id: runId });
    return { ok: true };
  } catch (err) {
    return asFail(err);
  }
}
