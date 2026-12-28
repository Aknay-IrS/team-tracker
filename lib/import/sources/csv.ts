// Source adapter over an uploaded CSV / Excel file (parsed rows, stored in chunks).
// Presets: "jira_csv" (Jira's CSV export), "tuleap_csv" (Tuleap tracker export) and
// "csv" (any spreadsheet, with a column mapping chosen by the admin).
// Pure module: no database access (the engine hands in a row loader) and no
// server-only imports, so the column guesser can also run in the browser.

import { parseEstimate } from "@/lib/effort";
import {
  ImportSourceError,
  type CsvColumnMapping,
  type Page,
  type SourceAdapter,
  type SourceComment,
  type SourceConfig,
  type SourceIssue,
  type SourceLink,
  type SourcePerson,
  type SourceProject,
  type SourceStatus,
} from "../types";

export type CsvConfig = Extract<SourceConfig, { kind: "jira_csv" | "tuleap_csv" | "csv" }>;

/** Rows of an uploaded file, loaded chunk by chunk. */
export type CsvRowSource = {
  /** Original file name, used as the project name when the file has no project column. */
  name: string;
  headers: string[];
  totalRows: number;
  chunks: { idx: number; startRow: number; rowCount: number }[];
  loadChunk(idx: number): Promise<string[][]>;
  /** A previously built index (persisted by the engine), reused when its signature matches. */
  cachedIndex?: unknown;
  saveIndex?: (index: CsvIndex) => Promise<void>;
};

type Category = "todo" | "in_progress" | "done";

/** Summary of a whole file, built in one pass and cached so each page only loads the chunks it needs. */
export type CsvIndex = {
  v: 3;
  sig: string;
  projects: SourceProject[];
  statuses: Record<string, SourceStatus[]>;
  people: Record<string, SourcePerson[]>;
  /** Jira: issue id → key (only ids referenced as a parent / epic). */
  idToKey: Record<string, string>;
  /** Epic issues: key → { id, name }. */
  epics: Record<string, { id: string; name: string }>;
  /** Generic CSV without a key column: parent title → row key. */
  titleToKey: Record<string, string>;
  /** Sprint id → state guessed from its issues. */
  sprintState: Record<string, "future" | "active" | "closed">;
  /** Jira account id → display name (for comment authors). */
  personNames: Record<string, string>;
  /** Rows identical to an earlier row (same id): row index → which repeat it is (2, 3…), so each is its own item. */
  repeats: Record<number, number>;
};

const PAGE_SIZE = 50;
const KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;

/* ─── Column helpers ───────────────────────────────────────────────────── */

const norm = (h: string) => h.trim().toLowerCase().replace(/\s+/g, " ");

function columnFinder(headers: string[]) {
  const normalized = headers.map(norm);
  const all = (...names: string[]) => {
    const wanted = names.map(norm);
    const out: number[] = [];
    normalized.forEach((h, i) => {
      if (wanted.includes(h)) out.push(i);
    });
    return out;
  };
  const one = (...names: string[]) => {
    for (const n of names) {
      const i = normalized.indexOf(norm(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  return { one, all };
}

/** Every column index a reader's column map points at. */
const usedOf = (c: Record<string, number | number[]>) => Object.values(c).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((i) => i >= 0);

const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");
const cells = (row: string[], idx: number[]) => idx.map((i) => (row[i] ?? "").trim()).filter(Boolean);

/* ─── Values ───────────────────────────────────────────────────────────── */

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
  // French / German short names seen in localized exports
  janv: 0, févr: 1, fevr: 1, mars: 2, avr: 3, mai: 4, juin: 5, juil: 6, août: 7, aout: 7, déc: 11, dez: 11, okt: 9, mär: 2,
};

/** Parses the date formats seen in Jira, Tuleap, Trello, Asana and spreadsheets. Day-first for "11/12/2026". */
export function parseLooseDate(input: string | undefined): Date | null {
  const s = (input ?? "").trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s.slice(10))) {
    return utc(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  }
  if (m) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return d;
  }
  // Jira: 11/Dec/26 9:30 AM, 11/Dec/2026 09:30
  m = /^(\d{1,2})[/\-. ]([A-Za-zéûä]{3,5})\.?[/\-. ](\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?)?/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) {
    let h = +(m[4] ?? 0);
    const ap = m[6]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    return utc(year(+m[3]), MONTHS[m[2].toLowerCase()], +m[1], h, +(m[5] ?? 0));
  }
  // 11/12/2026 [09:30] (day first unless that's impossible), also 11.12.2026
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?)?/.exec(s);
  if (m) {
    let day = +m[1];
    let month = +m[2];
    if (month > 12 && day <= 12) [day, month] = [month, day];
    let h = +(m[4] ?? 0);
    const ap = m[6]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    return utc(year(+m[3]), month - 1, day, h, +(m[5] ?? 0));
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const year = (y: number) => (y < 100 ? 2000 + y : y);
function utc(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): Date | null {
  if (mo < 0 || mo > 11 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const date = new Date(Date.UTC(y, mo, d, h, mi, s));
  return Number.isNaN(date.getTime()) ? null : date;
}
const isoOf = (s: string | undefined) => parseLooseDate(s)?.toISOString();
const dayOf = (s: string | undefined) => parseLooseDate(s)?.toISOString().slice(0, 10);

/** Seconds (Jira CSV estimates) → minutes. */
function secondsOf(s: string | undefined): number | undefined {
  const n = numberOf(s);
  return n === undefined || n < 0 ? undefined : Math.round(n / 60);
}

/** "6", "6h", "1h 30m", "2d" → minutes (bare numbers are hours). */
function hoursOf(s: string | undefined): number | undefined {
  if (!s?.trim()) return undefined;
  return parseEstimate(s) ?? undefined;
}

function numberOf(s: string | undefined): number | undefined {
  if (!s?.trim()) return undefined;
  const n = Number(s.trim().replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

/** "To Do" / "In Progress" / "Done" (Jira status category) or a guess from the status name. */
export function guessCategory(name: string, category?: string): Category | undefined {
  const c = (category ?? "").toLowerCase();
  if (c) {
    if (/done|complete|closed/.test(c)) return "done";
    if (/progress|indeterminate/.test(c)) return "in_progress";
    if (/to ?do|new|open/.test(c)) return "todo";
  }
  const n = name.toLowerCase();
  if (/(^|\b)(done|closed|resolved|complete|completed|finished|fixed|released|shipped|delivered|won't|wont|cancel)/.test(n)) return "done";
  if (/progress|review|testing|qa\b|doing|develop|verif|ongoing|started|working|wip|block|hold|waiting/.test(n)) return "in_progress";
  if (n) return "todo";
  return undefined;
}

/** Tuleap user cells: "John Doe (jdoe)" or "jdoe"; multiple separated by commas. */
function tuleapPerson(value: string): SourcePerson | undefined {
  const first = value.split(/,(?![^()]*\))/)[0]?.trim();
  if (!first || first.toLowerCase() === "none" || first === "100") return undefined;
  const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(first);
  const name = m ? m[1] || m[2] : first;
  const login = m ? m[2] : first;
  const email = /@/.test(login) ? login.toLowerCase() : undefined;
  return { sourceId: login.toLowerCase(), name, email };
}

function splitList(value: string): string[] {
  return value
    .split(/[,;|]/)
    .map((v) => v.trim().replace(/\s*\((?:red|green|blue|yellow|orange|purple|pink|sky|lime|black|grey|gray|[a-z]+_[a-z]+)\)$/i, ""))
    .filter(Boolean);
}

/** Stable short hash (FNV-1a) for rows without an id column. */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/* ─── Column guessing for generic CSV ──────────────────────────────────── */

const GUESS: Record<keyof Required<CsvColumnMapping>, string[]> = {
  key: ["key", "issue key", "id", "task id", "card id", "item id", "ticket", "ticket id", "ref", "reference", "artifact_id", "number", "#"],
  title: ["title", "summary", "name", "task", "task name", "card name", "item", "item name", "subject", "issue"],
  description: ["description", "notes", "card description", "details", "body", "content", "comments"],
  status: ["status", "state", "list", "list name", "section/column", "section", "column", "stage", "progress"],
  priority: ["priority", "importance", "severity", "urgency"],
  assigneeEmail: ["assignee email", "assignee e-mail", "owner email", "email", "assigned to email", "members email"],
  assigneeName: ["assignee", "assigned to", "owner", "person", "people", "members", "responsible", "assigned"],
  reporterEmail: ["reporter email", "creator email", "created by email", "author email"],
  dueDate: ["due date", "due", "deadline", "due on", "end date", "date", "timeline - end", "target date"],
  labels: ["labels", "label", "tags", "tag", "categories", "category"],
  storyPoints: ["story points", "points", "story point estimate", "effort", "size"],
  issueType: ["issue type", "type", "work item type", "item type", "kind", "tracker"],
  estimate: ["original estimate", "estimate", "estimated hours", "estimate hours", "hours estimate", "time estimate", "planned hours"],
  remaining: ["remaining estimate", "remaining", "remaining hours", "hours left", "remaining effort"],
  sprint: ["sprint", "iteration", "cycle", "milestone"],
  epic: ["epic", "epic name", "epic link", "feature", "goal", "group", "board name"],
  parentKey: ["parent", "parent task", "parent key", "parent id", "parent item"],
  createdAt: ["created", "created at", "created on", "creation date", "date created", "submitted_on", "start date"],
  project: ["project", "projects", "project name", "board", "workspace"],
};

/** Suggests a generic column mapping from header names (Trello, Asana, Monday, spreadsheets). */
export function guessCsvMapping(headers: string[]): CsvColumnMapping {
  const out: CsvColumnMapping = {};
  const used = new Set<string>();
  const normalized = headers.map((h) => ({ raw: h, n: norm(h) }));
  for (const field of Object.keys(GUESS) as (keyof CsvColumnMapping)[]) {
    for (const syn of GUESS[field]) {
      const hit = normalized.find((h) => h.n === syn && !used.has(h.raw));
      if (hit) {
        out[field] = hit.raw;
        used.add(hit.raw);
        break;
      }
    }
  }
  return out;
}

/** Guesses which preset a header row belongs to. */
export function detectCsvPreset(headers: string[]): "jira_csv" | "tuleap_csv" | "csv" {
  const set = new Set(headers.map(norm));
  if (set.has("issue key") && set.has("summary")) return "jira_csv";
  if (set.has("artifact_id") || set.has("artifact id") || (set.has("submitted_by") && set.has("submitted_on"))) return "tuleap_csv";
  return "csv";
}

/* ─── Row readers (one per preset) ─────────────────────────────────────── */

/** What the index pass needs from a row (cheap, no comments). */
type RowHead = {
  projectId: string;
  projectKey?: string;
  projectName?: string;
  id: string;
  key: string;
  title: string;
  status?: string;
  statusCategory?: string;
  type?: string;
  people: SourcePerson[];
  parentRef?: string;
  epicRef?: string;
  sprints: string[];
};

type Reader = {
  /** Column indexes the preset reads; the rest are offered as custom fields. */
  used: number[];
  /** Fields this preset needs; check() reports missing ones. */
  required: { label: string; ok: boolean }[];
  head(row: string[], rowIndex: number): RowHead | null;
  issue(row: string[], rowIndex: number, head: RowHead, index: CsvIndex): SourceIssue;
};

function jiraReader(headers: string[]): Reader {
  const { one, all } = columnFinder(headers);
  const c = {
    key: one("Issue key"),
    id: one("Issue id"),
    title: one("Summary"),
    type: one("Issue Type"),
    status: one("Status"),
    statusCategory: one("Status Category"),
    priority: one("Priority"),
    assignee: one("Assignee"),
    assigneeId: one("Assignee Id"),
    assigneeEmail: one("Assignee Email", "Assignee email"),
    reporter: one("Reporter"),
    reporterId: one("Reporter Id"),
    reporterEmail: one("Reporter Email", "Reporter email"),
    created: one("Created"),
    resolved: one("Resolved"),
    due: one("Due date", "Due Date"),
    description: one("Description"),
    labels: all("Labels"),
    sprints: all("Sprint"),
    points: one("Custom field (Story Points)", "Custom field (Story point estimate)", "Story Points", "Story point estimate"),
    estimate: one("Original Estimate", "Original estimate"),
    remaining: one("Remaining Estimate", "Remaining estimate"),
    parent: one("Parent", "Parent id", "Parent key"),
    parentSummary: one("Parent summary"),
    epicLink: one("Custom field (Epic Link)", "Epic Link"),
    epicName: one("Custom field (Epic Name)", "Epic Name"),
    comments: all("Comment"),
    projectKey: one("Project key"),
    projectName: one("Project name"),
    outward: all("Outward issue link (Blocks)"),
    inward: all("Inward issue link (Blocks)"),
  };
  const person = (name: string, id: string, email: string): SourcePerson | undefined =>
    name || id ? { sourceId: id || name, name: name || id, email: email ? email.toLowerCase() : undefined } : undefined;

  return {
    used: usedOf(c),
    required: [
      { label: "Summary", ok: c.title >= 0 },
      { label: "Issue key", ok: c.key >= 0 },
    ],
    head(row) {
      const key = cell(row, c.key);
      const title = cell(row, c.title);
      if (!key && !title) return null;
      const projectKey = cell(row, c.projectKey) || (KEY_RE.test(key) ? key.split("-")[0] : "");
      const people = [
        person(cell(row, c.assignee), cell(row, c.assigneeId), cell(row, c.assigneeEmail)),
        person(cell(row, c.reporter), cell(row, c.reporterId), cell(row, c.reporterEmail)),
      ].filter((p): p is SourcePerson => !!p);
      return {
        projectId: projectKey || cell(row, c.projectName) || "jira",
        projectKey: projectKey || undefined,
        projectName: cell(row, c.projectName) || projectKey || "Jira project",
        id: cell(row, c.id) || key,
        key: key || `ROW-${cell(row, c.id)}`,
        title,
        status: cell(row, c.status) || undefined,
        statusCategory: cell(row, c.statusCategory) || undefined,
        type: cell(row, c.type) || undefined,
        people,
        parentRef: cell(row, c.parent) || undefined,
        epicRef: cell(row, c.epicLink) || undefined,
        sprints: cells(row, c.sprints),
      };
    },
    issue(row, _i, h, index) {
      const isEpic = (h.type ?? "").toLowerCase() === "epic";
      let parentKey: string | undefined;
      let epic: SourceIssue["epic"];
      if (h.parentRef) {
        const ref = h.parentRef;
        const pKey = KEY_RE.test(ref) ? ref : index.idToKey[ref];
        if (pKey && index.epics[pKey]) epic = { sourceId: index.epics[pKey].id, name: index.epics[pKey].name };
        else if (pKey) parentKey = pKey;
        else if (cell(row, c.parentSummary) && !isEpic) {
          // Parent not in this file: keep it as an epic only if the export says so; otherwise drop the link.
        }
      }
      if (!epic && h.epicRef) {
        const e = index.epics[h.epicRef];
        epic = e ? { sourceId: e.id, name: e.name } : { sourceId: h.epicRef, name: h.epicRef };
      }
      const sprintName = h.sprints.at(-1);
      const comments: SourceComment[] = [];
      cells(row, c.comments).forEach((raw, n) => {
        // "11/Dec/26 9:30 AM;557058:abc-id;Text, which may contain ; too"
        const parts = raw.split(";");
        let createdAt: string | undefined;
        let author: SourcePerson | undefined;
        let body = raw;
        if (parts.length >= 3 && parseLooseDate(parts[0])) {
          createdAt = isoOf(parts[0]);
          const authorId = parts[1].trim();
          author = authorId ? { sourceId: authorId, name: index.personNames[authorId] ?? authorId } : undefined;
          body = parts.slice(2).join(";");
        }
        if (body.trim()) comments.push({ sourceId: `${h.id}:c${n}`, author, body: body.trim(), createdAt });
      });
      const links: SourceLink[] = [
        ...cells(row, c.outward).flatMap((v) => splitKeys(v).map((targetKey) => ({ type: "blocks" as const, targetKey }))),
        ...cells(row, c.inward).flatMap((v) => splitKeys(v).map((targetKey) => ({ type: "blocked_by" as const, targetKey }))),
      ];
      const assignee = person(cell(row, c.assignee), cell(row, c.assigneeId), cell(row, c.assigneeEmail));
      const reporter = person(cell(row, c.reporter), cell(row, c.reporterId), cell(row, c.reporterEmail));
      return {
        sourceId: h.id,
        key: h.key,
        projectId: h.projectId,
        title: h.title || h.key,
        description: cell(row, c.description) || undefined,
        status: h.status,
        priority: cell(row, c.priority) || undefined,
        assignee,
        reporter,
        dueDate: dayOf(cell(row, c.due)),
        labels: cells(row, c.labels).flatMap((v) => v.split(/\s+/)).filter(Boolean),
        storyPoints: numberOf(cell(row, c.points)),
        issueType: h.type,
        estimateMinutes: secondsOf(cell(row, c.estimate)),
        remainingMinutes: secondsOf(cell(row, c.remaining)),
        sprint: sprintName
          ? { sourceId: `sprint:${sprintName}`, name: sprintName, state: index.sprintState[`sprint:${sprintName}`] }
          : undefined,
        epic: isEpic ? undefined : epic,
        parentKey: isEpic ? undefined : parentKey,
        isEpic,
        links,
        comments,
        createdAt: isoOf(cell(row, c.created)),
        resolvedAt: isoOf(cell(row, c.resolved)),
      };
    },
  };
}

const splitKeys = (v: string) => v.split(/[\s,;]+/).filter((k) => KEY_RE.test(k));

function tuleapReader(headers: string[], fileName: string): Reader {
  const { one } = columnFinder(headers);
  const c = {
    id: one("artifact_id", "Artifact ID", "aid", "id", "Artifact id"),
    title: one("title", "summary", "Title", "Summary", "name"),
    status: one("status", "Status", "stage"),
    assignedTo: one("assigned_to", "Assigned to", "Assigned To"),
    submittedBy: one("submitted_by", "Submitted by"),
    submittedOn: one("submitted_on", "Submitted on"),
    closeDate: one("close_date", "Close date", "closed_on"),
    description: one("details", "description", "Description", "Details", "original_submission"),
    priority: one("priority", "Priority", "severity", "Severity"),
    due: one("due_date", "Due date", "end_date", "End date"),
    points: one("story_points", "Story points", "initial_effort", "Initial effort", "effort", "remaining_effort"),
    labels: one("tags", "Tags", "labels", "Labels", "category", "Category"),
    sprint: one("sprint", "Sprint", "iteration", "Iteration", "milestone", "Milestone"),
    epic: one("epic", "Epic", "feature", "Feature"),
    parent: one("parent", "Parent", "parent_id", "Parent artifact"),
  };
  const projectName = fileName.replace(/\.(csv|xlsx|txt)$/i, "") || "Tuleap tracker";
  return {
    used: usedOf(c),
    required: [{ label: "title or summary", ok: c.title >= 0 }],
    head(row, i) {
      const title = cell(row, c.title);
      if (!title) return null;
      const id = cell(row, c.id) || `row${i + 1}`;
      const people = [tuleapPerson(cell(row, c.assignedTo)), tuleapPerson(cell(row, c.submittedBy))].filter(
        (p): p is SourcePerson => !!p,
      );
      const sprint = cell(row, c.sprint);
      return {
        projectId: "tracker",
        projectName,
        id,
        key: /^\d+$/.test(id) ? `#${id}` : id,
        title,
        status: cell(row, c.status) || undefined,
        people,
        parentRef: cell(row, c.parent) || undefined,
        sprints: sprint ? [sprint] : [],
      };
    },
    issue(row, _i, h, index) {
      const epicName = cell(row, c.epic);
      const parentRaw = (h.parentRef ?? "").replace(/^#/, "").trim();
      const sprintName = h.sprints[0];
      return {
        sourceId: h.id,
        key: h.key,
        projectId: h.projectId,
        title: h.title,
        description: cell(row, c.description) || undefined,
        status: h.status,
        priority: cell(row, c.priority) || undefined,
        assignee: tuleapPerson(cell(row, c.assignedTo)),
        reporter: tuleapPerson(cell(row, c.submittedBy)),
        dueDate: dayOf(cell(row, c.due)),
        labels: splitList(cell(row, c.labels)),
        storyPoints: numberOf(cell(row, c.points)),
        sprint: sprintName
          ? { sourceId: `sprint:${sprintName}`, name: sprintName, state: index.sprintState[`sprint:${sprintName}`] }
          : undefined,
        epic: epicName ? { sourceId: `epic:${epicName}`, name: epicName } : undefined,
        parentKey: parentRaw ? (/^\d+$/.test(parentRaw) ? `#${parentRaw}` : parentRaw) : undefined,
        createdAt: isoOf(cell(row, c.submittedOn)),
        resolvedAt: isoOf(cell(row, c.closeDate)),
      };
    },
  };
}

function genericReader(headers: string[], mapping: CsvColumnMapping, fileName: string): Reader {
  const idx = (field: keyof CsvColumnMapping) => {
    const name = mapping[field];
    return name ? headers.indexOf(name) : -1;
  };
  const multi = (field: keyof CsvColumnMapping) => {
    const name = mapping[field];
    if (!name) return [];
    const out: number[] = [];
    headers.forEach((h, i) => h === name && out.push(i));
    return out;
  };
  const c = {
    key: idx("key"),
    title: idx("title"),
    description: idx("description"),
    status: idx("status"),
    priority: idx("priority"),
    assigneeEmail: idx("assigneeEmail"),
    assigneeName: idx("assigneeName"),
    reporterEmail: idx("reporterEmail"),
    due: idx("dueDate"),
    labels: multi("labels"),
    points: idx("storyPoints"),
    issueType: idx("issueType"),
    estimate: idx("estimate"),
    remaining: idx("remaining"),
    sprint: idx("sprint"),
    epic: idx("epic"),
    parent: idx("parentKey"),
    created: idx("createdAt"),
    project: idx("project"),
  };
  const defaultProject = fileName.replace(/\.(csv|xlsx|txt)$/i, "") || "Imported tasks";
  const assigneeOf = (row: string[]): SourcePerson | undefined => {
    const email = cell(row, c.assigneeEmail).split(/[,;]/)[0]?.trim().toLowerCase();
    const name = cell(row, c.assigneeName).split(/[,;]/)[0]?.trim();
    if (!email && !name) return undefined;
    return { sourceId: email || name.toLowerCase(), name: name || email, email: email && /@/.test(email) ? email : undefined };
  };
  const reporterOf = (row: string[]): SourcePerson | undefined => {
    const email = cell(row, c.reporterEmail).toLowerCase();
    return email ? { sourceId: email, name: email, email: /@/.test(email) ? email : undefined } : undefined;
  };
  const projectOf = (row: string[]) => {
    const v = cell(row, c.project).split(/,/)[0]?.trim();
    return v || (c.project >= 0 ? "(No project)" : defaultProject);
  };
  return {
    used: usedOf(c),
    required: [{ label: "a title column", ok: c.title >= 0 }],
    head(row, i) {
      const title = cell(row, c.title);
      if (!title) return null;
      const keyValue = cell(row, c.key);
      const project = projectOf(row);
      const id = keyValue || `r${fnv(`${project}\u0000${title}\u0000${cell(row, c.created)}\u0000${cell(row, c.description).slice(0, 200)}`)}`;
      const sprint = cell(row, c.sprint);
      return {
        projectId: project,
        projectName: project,
        id,
        key: keyValue || `Row ${i + 2}`,
        title,
        status: cell(row, c.status) || undefined,
        people: [assigneeOf(row), reporterOf(row)].filter((p): p is SourcePerson => !!p),
        parentRef: cell(row, c.parent) || undefined,
        sprints: sprint ? [sprint] : [],
      };
    },
    issue(row, _i, h, index) {
      const epicName = cell(row, c.epic);
      const sprintName = h.sprints[0];
      let parentKey: string | undefined;
      if (h.parentRef) parentKey = index.titleToKey[h.parentRef] ?? h.parentRef;
      return {
        sourceId: h.id,
        key: h.key,
        projectId: h.projectId,
        title: h.title,
        description: cell(row, c.description) || undefined,
        status: h.status,
        priority: cell(row, c.priority) || undefined,
        assignee: assigneeOf(row),
        reporter: reporterOf(row),
        dueDate: dayOf(cell(row, c.due)),
        labels: cells(row, c.labels).flatMap(splitList),
        storyPoints: numberOf(cell(row, c.points)),
        issueType: cell(row, c.issueType) || undefined,
        estimateMinutes: hoursOf(cell(row, c.estimate)),
        remainingMinutes: hoursOf(cell(row, c.remaining)),
        sprint: sprintName
          ? { sourceId: `sprint:${sprintName}`, name: sprintName, state: index.sprintState[`sprint:${sprintName}`] }
          : undefined,
        epic: epicName ? { sourceId: `epic:${epicName}`, name: epicName } : undefined,
        parentKey,
        createdAt: isoOf(cell(row, c.created)),
      };
    },
  };
}

/* ─── Adapter ──────────────────────────────────────────────────────────── */

export function createCsvAdapter(config: CsvConfig, source: CsvRowSource): SourceAdapter {
  const reader =
    config.kind === "jira_csv"
      ? jiraReader(source.headers)
      : config.kind === "tuleap_csv"
        ? tuleapReader(source.headers, source.name)
        : genericReader(source.headers, config.mapping ?? {}, source.name);
  const sig = `${config.kind}|${JSON.stringify(config.kind === "csv" ? (config.mapping ?? {}) : {})}|${source.totalRows}`;
  const chunks = [...source.chunks].sort((a, b) => a.startRow - b.startRow);
  // Columns no built-in field reads (first of any repeated header name), offered as custom fields.
  const usedSet = new Set(reader.used);
  const seenHeaders = new Set<string>();
  const extraIdx = source.headers
    .map((h, i) => ({ h: h.trim(), i }))
    .filter(({ h, i }) => {
      if (!h || usedSet.has(i) || seenHeaders.has(h.toLowerCase())) return false;
      seenHeaders.add(h.toLowerCase());
      return true;
    });
  const extrasOf = (row: string[]) => {
    const out: Record<string, string> = {};
    for (const { h, i } of extraIdx) {
      const v = (row[i] ?? "").trim();
      if (v) out[h] = v.slice(0, 2000);
    }
    return Object.keys(out).length ? out : undefined;
  };
  let indexPromise: Promise<CsvIndex> | null = null;

  async function* rowsFrom(start: number): AsyncGenerator<[number, string[]]> {
    for (const ch of chunks) {
      if (ch.startRow + ch.rowCount <= start) continue;
      const rows = await source.loadChunk(ch.idx);
      for (let i = Math.max(0, start - ch.startRow); i < rows.length; i++) yield [ch.startRow + i, rows[i]];
    }
  }

  async function buildIndex(): Promise<CsvIndex> {
    const projects = new Map<string, SourceProject>();
    const statuses = new Map<string, Map<string, SourceStatus>>();
    const people = new Map<string, Map<string, SourcePerson>>();
    const idToKey = new Map<string, string>();
    const titleToKey = new Map<string, string>();
    const referenced = new Set<string>();
    const epics: CsvIndex["epics"] = {};
    const personNames: Record<string, string> = {};
    const sprints = new Map<string, { total: number; done: number; order: number }>();
    const idCount = new Map<string, number>();
    const repeats: Record<number, number> = {};
    for await (const [i, row] of rowsFrom(0)) {
      const h = reader.head(row, i);
      if (!h) continue;
      const seenN = (idCount.get(h.id) ?? 0) + 1;
      idCount.set(h.id, seenN);
      if (seenN > 1) repeats[i] = seenN;
      const p = projects.get(h.projectId) ?? { id: h.projectId, key: h.projectKey, name: h.projectName ?? h.projectId, issueCount: 0 };
      p.issueCount = (p.issueCount ?? 0) + 1;
      projects.set(h.projectId, p);
      if (h.status) {
        const s = statuses.get(h.projectId) ?? new Map();
        if (!s.has(h.status)) s.set(h.status, { name: h.status, category: guessCategory(h.status, h.statusCategory) });
        statuses.set(h.projectId, s);
      }
      const pp = people.get(h.projectId) ?? new Map();
      for (const person of h.people) {
        const prev = pp.get(person.sourceId);
        if (!prev || (!prev.email && person.email)) pp.set(person.sourceId, person);
        if (person.sourceId !== person.name) personNames[person.sourceId] = person.name;
      }
      people.set(h.projectId, pp);
      idToKey.set(h.id, h.key);
      if (config.kind === "csv" && !titleToKey.has(h.title)) titleToKey.set(h.title, h.key);
      if (h.parentRef) referenced.add(h.parentRef);
      if ((h.type ?? "").toLowerCase() === "epic") epics[h.key] = { id: h.id, name: h.title };
      const done = guessCategory(h.status ?? "", h.statusCategory) === "done";
      // Jira lists every sprint an issue was in; the last one is its current sprint.
      h.sprints.forEach((name, n) => {
        const id = `sprint:${name}`;
        const st = sprints.get(id) ?? { total: 0, done: 0, order: sprints.size };
        st.total++;
        if (done || n < h.sprints.length - 1) st.done++;
        sprints.set(id, st);
      });
    }
    // Sprints: all issues finished → closed; of the rest, the earliest seen is active, others future.
    const sprintState: CsvIndex["sprintState"] = {};
    const open = [...sprints.entries()].filter(([, s]) => s.done < s.total).sort((a, b) => a[1].order - b[1].order);
    for (const [id, s] of sprints) sprintState[id] = s.done >= s.total ? "closed" : "future";
    const openNames = open.map(([id]) => id).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (openNames[0]) sprintState[openNames[0]] = "active";

    const keepIds: Record<string, string> = {};
    for (const ref of referenced) {
      const k = idToKey.get(ref);
      if (k) keepIds[ref] = k;
    }
    const keepTitles: Record<string, string> = {};
    for (const ref of referenced) {
      const k = titleToKey.get(ref);
      if (k && !idToKey.has(ref)) keepTitles[ref] = k;
    }
    // People also include comment authors we only know by id (Jira).
    return {
      v: 3,
      sig,
      repeats,
      projects: [...projects.values()],
      statuses: Object.fromEntries([...statuses].map(([k, v]) => [k, [...v.values()]])),
      people: Object.fromEntries([...people].map(([k, v]) => [k, [...v.values()].sort((a, b) => a.name.localeCompare(b.name))])),
      idToKey: keepIds,
      epics,
      titleToKey: keepTitles,
      sprintState,
      personNames,
    };
  }

  function index(): Promise<CsvIndex> {
    if (!indexPromise) {
      const cached = source.cachedIndex as CsvIndex | undefined;
      if (cached && cached.v === 3 && cached.sig === sig) indexPromise = Promise.resolve(cached);
      else
        indexPromise = buildIndex().then(async (idx) => {
          await source.saveIndex?.(idx);
          return idx;
        });
    }
    return indexPromise;
  }

  function ensureReadable() {
    const missing = reader.required.filter((r) => !r.ok).map((r) => r.label);
    if (missing.length) throw new ImportSourceError(`This file is missing ${missing.join(" and ")}. Check you chose the right file type.`);
  }

  return {
    kind: config.kind,
    async check() {
      const missing = reader.required.filter((r) => !r.ok).map((r) => r.label);
      if (missing.length) return { ok: false, error: `This file is missing ${missing.join(" and ")}. Check you chose the right file type.` };
      if (!source.totalRows) return { ok: false, error: "This file has no rows." };
      return { ok: true, accountName: `${source.name} (${source.totalRows.toLocaleString("en-US")} rows)` };
    },
    async listProjects() {
      ensureReadable();
      return (await index()).projects;
    },
    async listStatuses(projectId) {
      return (await index()).statuses[projectId] ?? [];
    },
    async listPeople(projectId) {
      return (await index()).people[projectId] ?? [];
    },
    async fetchIssues(projectId, cursor): Promise<Page<SourceIssue>> {
      ensureReadable();
      const idx = await index();
      const start = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
      const items: SourceIssue[] = [];
      for await (const [i, row] of rowsFrom(start)) {
        if (items.length >= PAGE_SIZE) return { items, nextCursor: String(i) };
        const h = reader.head(row, i);
        if (!h || h.projectId !== projectId) continue;
        const repeat = idx.repeats[i];
        const base = reader.issue(row, i, h, idx);
        const issue = repeat ? { ...base, sourceId: `${base.sourceId}#${repeat}` } : base;
        const extra = extrasOf(row);
        items.push(extra ? { ...issue, extra } : issue);
      }
      return { items, nextCursor: null };
    },
    async downloadAttachment() {
      throw new ImportSourceError("Attachments can't be imported from a file.");
    },
    async listExtraColumns(projectId) {
      if (!extraIdx.length) return [];
      const stats = extraIdx.map(({ h }) => ({ name: h, filled: 0, samples: [] as string[], distinct: new Set<string>(), numbers: 0, dates: 0 }));
      let scanned = 0;
      for await (const [i, row] of rowsFrom(0)) {
        const head = reader.head(row, i);
        if (!head || head.projectId !== projectId) continue;
        extraIdx.forEach(({ i: col }, n) => {
          const v = (row[col] ?? "").trim();
          if (!v) return;
          const st = stats[n];
          st.filled++;
          if (st.samples.length < 3 && !st.samples.includes(v)) st.samples.push(v.slice(0, 80));
          if (st.distinct.size <= 50) st.distinct.add(v.slice(0, 200));
          if (/^-?\d+([.,]\d+)?$/.test(v)) st.numbers++;
          else if (parseLooseDate(v)) st.dates++;
        });
        if (++scanned >= 20_000) break;
      }
      return stats
        .filter((s) => s.filled > 0)
        .map((s) => ({
          name: s.name,
          filled: s.filled,
          samples: s.samples,
          distinct: [...s.distinct],
          suggestedKind:
            s.numbers === s.filled ? "number" : s.dates === s.filled ? "date" : s.distinct.size <= 12 && s.filled >= s.distinct.size * 2 ? "select" : "text",
        }));
    },
  };
}
