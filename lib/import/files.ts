import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, lt, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { decrypt, decryptBytes, encrypt, encryptBytes } from "@/lib/crypto";
import type { CsvIndex, CsvRowSource } from "./sources/csv";

/* Uploaded CSV / Excel files, stored as parsed rows in encrypted chunks. */

export const fileCtx = {
  name: (id: string) => `import_file:${id}:name`,
  headers: (id: string) => `import_file:${id}:headers`,
  meta: (id: string) => `import_file:${id}:meta`,
  data: (id: string, idx: number) => `import_file:${id}:data:${idx}`,
};

export const FILE_LIMITS = {
  maxRows: 100_000,
  maxColumns: 400,
  maxChunkRows: 2_000,
  maxCell: 50_000,
  maxChunks: 1_000,
  xlsxBytes: 4 * 1024 * 1024,
} as const;

export class FileError extends Error {}

const clip = (rows: string[][], width: number) =>
  rows.map((r) => {
    const out = r.slice(0, width).map((v) => (typeof v === "string" ? v : String(v ?? "")).slice(0, FILE_LIMITS.maxCell));
    while (out.length < width) out.push("");
    return out;
  });

/** Starts an upload. Old unfinished uploads of this admin (older than a day, no import) are removed. */
export async function createFile(userId: string, name: string, headers: string[], totalRows: number): Promise<string> {
  if (!headers.length || headers.length > FILE_LIMITS.maxColumns) throw new FileError(`Files can have up to ${FILE_LIMITS.maxColumns} columns.`);
  if (totalRows < 1) throw new FileError("This file has no rows.");
  if (totalRows > FILE_LIMITS.maxRows) throw new FileError(`Files can have up to ${FILE_LIMITS.maxRows.toLocaleString("en-US")} rows.`);
  await cleanupStaleFiles();
  const id = randomUUID();
  await db.insert(schema.importFiles).values({
    id,
    createdById: userId,
    name: encrypt(name.slice(0, 200) || "file.csv", fileCtx.name(id)),
    headers: encrypt(JSON.stringify(headers.map((h) => String(h).slice(0, 200))), fileCtx.headers(id)),
    totalRows,
  });
  return id;
}

async function ownFile(userId: string, fileId: string) {
  const [f] = await db
    .select()
    .from(schema.importFiles)
    .where(and(eq(schema.importFiles.id, fileId), eq(schema.importFiles.createdById, userId)));
  if (!f) throw new FileError("Upload not found. Start again.");
  return f;
}

/** Stores one chunk of rows (idempotent per index, so a retried call is harmless). */
export async function appendChunk(userId: string, fileId: string, idx: number, startRow: number, rows: string[][]) {
  const f = await ownFile(userId, fileId);
  if (f.status !== "uploading") throw new FileError("This upload is already finished.");
  if (idx < 0 || idx >= FILE_LIMITS.maxChunks) throw new FileError("Too many parts.");
  if (!rows.length || rows.length > FILE_LIMITS.maxChunkRows) throw new FileError("Invalid part size.");
  if (startRow < 0 || startRow + rows.length > f.totalRows) throw new FileError("Part is out of range.");
  const width = JSON.parse(decrypt(f.headers, fileCtx.headers(fileId))).length as number;
  const data = encryptBytes(Buffer.from(JSON.stringify(clip(rows, width))), fileCtx.data(fileId, idx));
  await db
    .insert(schema.importFileChunks)
    .values({ fileId, idx, startRow, rowCount: rows.length, data })
    .onConflictDoUpdate({
      target: [schema.importFileChunks.fileId, schema.importFileChunks.idx],
      set: { startRow, rowCount: rows.length, data },
    });
}

/** Checks every row arrived (no gaps, no overlaps) and marks the file ready. */
export async function finishFile(userId: string, fileId: string) {
  const f = await ownFile(userId, fileId);
  const chunks = await db
    .select({ startRow: schema.importFileChunks.startRow, rowCount: schema.importFileChunks.rowCount })
    .from(schema.importFileChunks)
    .where(eq(schema.importFileChunks.fileId, fileId))
    .orderBy(asc(schema.importFileChunks.startRow));
  let next = 0;
  for (const c of chunks) {
    if (c.startRow !== next) throw new FileError("Part of the file is missing. Upload it again.");
    next += c.rowCount;
  }
  if (next !== f.totalRows) throw new FileError("Part of the file is missing. Upload it again.");
  await db.update(schema.importFiles).set({ status: "ready" }).where(eq(schema.importFiles.id, fileId));
}

/** Stores rows that were parsed on the server (Excel files). */
export async function storeParsedFile(userId: string, name: string, headers: string[], rows: string[][]): Promise<string> {
  const id = await createFile(userId, name, headers, rows.length);
  for (let i = 0, idx = 0; i < rows.length; i += 1000, idx++) await appendChunk(userId, id, idx, i, rows.slice(i, i + 1000));
  await finishFile(userId, id);
  return id;
}

export type FileInfo = { id: string; name: string; headers: string[]; totalRows: number; ready: boolean };

export async function fileInfo(fileId: string): Promise<FileInfo | null> {
  const [f] = await db.select().from(schema.importFiles).where(eq(schema.importFiles.id, fileId));
  if (!f) return null;
  return {
    id: f.id,
    name: decrypt(f.name, fileCtx.name(f.id)),
    headers: JSON.parse(decrypt(f.headers, fileCtx.headers(f.id))) as string[],
    totalRows: f.totalRows,
    ready: f.status === "ready",
  };
}

/** First rows of a file, for the column-mapping preview. */
export async function sampleRows(fileId: string, n = 5): Promise<string[][]> {
  const [c] = await db
    .select()
    .from(schema.importFileChunks)
    .where(eq(schema.importFileChunks.fileId, fileId))
    .orderBy(asc(schema.importFileChunks.startRow))
    .limit(1);
  if (!c) return [];
  return (JSON.parse(decryptBytes(c.data, fileCtx.data(fileId, c.idx)).toString("utf8")) as string[][]).slice(0, n);
}

/** Row source for the CSV adapter. The row index is cached (encrypted) on the file row. */
export async function rowSource(fileId: string): Promise<CsvRowSource> {
  const [f] = await db.select().from(schema.importFiles).where(eq(schema.importFiles.id, fileId));
  if (!f || f.status !== "ready") throw new FileError("The uploaded file is no longer available. Upload it again.");
  const chunks = await db
    .select({ idx: schema.importFileChunks.idx, startRow: schema.importFileChunks.startRow, rowCount: schema.importFileChunks.rowCount })
    .from(schema.importFileChunks)
    .where(eq(schema.importFileChunks.fileId, fileId));
  let cachedIndex: unknown;
  if (f.meta) {
    try {
      cachedIndex = JSON.parse(decrypt(f.meta, fileCtx.meta(fileId)));
    } catch {
      cachedIndex = undefined;
    }
  }
  return {
    name: decrypt(f.name, fileCtx.name(f.id)),
    headers: JSON.parse(decrypt(f.headers, fileCtx.headers(f.id))) as string[],
    totalRows: f.totalRows,
    chunks,
    cachedIndex,
    async loadChunk(idx) {
      const [c] = await db
        .select({ data: schema.importFileChunks.data })
        .from(schema.importFileChunks)
        .where(and(eq(schema.importFileChunks.fileId, fileId), eq(schema.importFileChunks.idx, idx)));
      if (!c) return [];
      return JSON.parse(decryptBytes(c.data, fileCtx.data(fileId, idx)).toString("utf8")) as string[][];
    },
    async saveIndex(index: CsvIndex) {
      await db
        .update(schema.importFiles)
        .set({ meta: encrypt(JSON.stringify(index), fileCtx.meta(fileId)) })
        .where(eq(schema.importFiles.id, fileId));
    },
  };
}

export async function deleteFile(fileId: string) {
  await db.delete(schema.importFiles).where(eq(schema.importFiles.id, fileId));
}

/** Uploads older than a day that no unfinished import uses. */
async function cleanupStaleFiles() {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const inUse = await db
    .select({ config: schema.importRuns.config, id: schema.importRuns.id })
    .from(schema.importRuns)
    .where(and(sql`${schema.importRuns.status} in ('draft','mapping','running','paused')`, isNull(schema.importRuns.finishedAt)));
  const keep: string[] = [];
  for (const r of inUse) {
    try {
      const cfg = JSON.parse(decrypt(r.config, `import_run:${r.id}:config`)) as { fileId?: string };
      if (cfg.fileId) keep.push(cfg.fileId);
    } catch {}
  }
  await db
    .delete(schema.importFiles)
    .where(and(lt(schema.importFiles.createdAt, cutoff), keep.length ? notInArray(schema.importFiles.id, keep) : undefined));
}
