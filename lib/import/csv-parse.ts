// Client-safe CSV parsing (runs in the browser for uploads and on the server in tests).
// Handles quoted fields, escaped quotes (""), newlines inside quotes, a UTF-8 BOM,
// CRLF / LF / CR line endings, and detects "," / ";" / tab delimiters.

export type ParsedCsv = { headers: string[]; rows: string[][]; delimiter: string };

/** Picks the delimiter that splits the header line into the most columns (outside quotes). */
export function detectDelimiter(text: string): string {
  const candidates = [",", ";", "\t", "|"];
  let firstLine = "";
  let inQuotes = false;
  for (let i = 0; i < text.length && i < 100_000; i++) {
    const c = text[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (c === "\n" || c === "\r")) break;
    firstLine += c;
  }
  let best = ",";
  let bestCount = 0;
  for (const d of candidates) {
    let count = 0;
    let q = false;
    for (const c of firstLine) {
      if (c === '"') q = !q;
      else if (!q && c === d) count++;
    }
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** Parses CSV text into rows of strings. Empty trailing lines are dropped. */
export function parseCsvRows(input: string, delimiter?: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (c === d) {
      row.push(field);
      field = "";
      fieldStarted = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      fieldStarted = false;
    } else {
      field += c;
      fieldStarted = true;
    }
  }
  if (fieldStarted || field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || (r[0] ?? "").trim() !== "");
}

/** First row = headers (trimmed). Rows are padded / cut to the header length. */
export function parseCsv(input: string): ParsedCsv {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
  const all = parseCsvRows(text, delimiter);
  const headers = (all.shift() ?? []).map((h) => h.trim());
  const width = headers.length;
  const rows = all.map((r) => (r.length === width ? r : r.length > width ? r.slice(0, width) : [...r, ...Array(width - r.length).fill("")]));
  return { headers, rows, delimiter };
}

/**
 * Splits rows into upload chunks: at most `maxRows` rows and about `maxBytes`
 * of JSON each, so every server call stays well under the request size limit.
 */
export function chunkRows(rows: string[][], maxRows = 1000, maxBytes = 2_500_000): string[][][] {
  const chunks: string[][][] = [];
  let cur: string[][] = [];
  let bytes = 0;
  for (const r of rows) {
    let size = 4;
    for (const v of r) size += v.length * 1.2 + 3;
    if (cur.length && (cur.length >= maxRows || bytes + size > maxBytes)) {
      chunks.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(r);
    bytes += size;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}
