"use client";

import { chunkRows, parseCsv } from "@/lib/import/csv-parse";
import { beginImportUpload, finishImportUpload, uploadImportChunk, uploadImportWorkbook } from "@/app/actions/import";

export type FileKind = "jira_csv" | "tuleap_csv" | "csv";
export type UploadOutcome = { ok: true; runId: string; accountName?: string } | { ok: false; error: string };

const MAX_XLSX = 4 * 1024 * 1024;
const MAX_CSV = 200 * 1024 * 1024;

/** Reads text as UTF-8, falling back to Windows-1252 (older Excel CSVs) when UTF-8 doesn't fit. */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder("utf-8").decode(buf);
  if (!utf8.includes("�")) return utf8;
  try {
    return new TextDecoder("windows-1252").decode(buf);
  } catch {
    return utf8;
  }
}

/**
 * CSV: parsed here in the browser, then sent in parts (≤ 1000 rows each) so
 * files of any size stay under the server's request limit. Excel: sent whole
 * (up to 4 MB) and read on the server.
 */
export async function uploadImportFile(file: File, kind: FileKind, onProgress: (fraction: number) => void): Promise<UploadOutcome> {
  if (/\.xlsx$/i.test(file.name)) {
    if (file.size > MAX_XLSX) return { ok: false, error: "Excel files can be up to 4 MB. Save it as CSV for bigger files." };
    const form = new FormData();
    form.set("file", file);
    form.set("kind", kind);
    onProgress(0.3);
    const r = await uploadImportWorkbook(form);
    onProgress(1);
    return r.ok ? { ok: true, runId: r.runId, accountName: r.accountName } : { ok: false, error: r.error };
  }
  if (/\.xls$/i.test(file.name)) return { ok: false, error: "Old .xls files aren't supported. Save it as .xlsx or CSV." };
  if (file.size > MAX_CSV) return { ok: false, error: "That file is too big (over 200 MB)." };

  const { headers, rows } = parseCsv(await readText(file));
  if (!headers.length || !rows.length) return { ok: false, error: "That file has no rows." };
  const begin = await beginImportUpload({ name: file.name, headers, totalRows: rows.length });
  if (!begin.ok) return { ok: false, error: begin.error };
  const parts = chunkRows(rows);
  let start = 0;
  for (let i = 0; i < parts.length; i++) {
    let r = await uploadImportChunk({ fileId: begin.fileId, idx: i, startRow: start, rows: parts[i] });
    if (!r.ok) r = await uploadImportChunk({ fileId: begin.fileId, idx: i, startRow: start, rows: parts[i] }); // one retry
    if (!r.ok) return { ok: false, error: r.error };
    start += parts[i].length;
    onProgress((i + 1) / (parts.length + 1));
  }
  const done = await finishImportUpload({ fileId: begin.fileId, kind });
  onProgress(1);
  return done.ok ? { ok: true, runId: done.runId, accountName: done.accountName } : { ok: false, error: done.error };
}
