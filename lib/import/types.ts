/**
 * Shared contract for importing data from other tools (Jira, Tuleap, CSV).
 *
 * A *source adapter* turns an outside system into these normalized shapes,
 * one page at a time. The *import engine* (lib/import/engine.ts) maps them
 * onto Team Tracker rows. Adapters never touch the database; the engine never
 * talks to outside systems.
 *
 * Serverless limits: one engine step (one server action call) handles one
 * page and must finish well under 60 s, so adapters return small pages
 * (about 50 items) and a cursor to continue from.
 */

export type SourceKind = "jira_cloud" | "jira_csv" | "tuleap" | "tuleap_csv" | "csv";

/** What the admin typed or uploaded to start an import. Secrets are encrypted at rest by the engine. */
export type SourceConfig =
  | { kind: "jira_cloud"; siteUrl: string; email: string; apiToken: string }
  | { kind: "tuleap"; baseUrl: string; accessKey: string }
  | { kind: "jira_csv" | "tuleap_csv" | "csv"; fileId: string; mapping?: CsvColumnMapping };

/** For generic CSV: which source column feeds which field (column header names). */
export type CsvColumnMapping = Partial<
  Record<
    | "key"
    | "title"
    | "description"
    | "status"
    | "priority"
    | "assigneeEmail"
    | "assigneeName"
    | "reporterEmail"
    | "dueDate"
    | "labels"
    | "storyPoints"
    | "issueType"
    | "estimate"
    | "remaining"
    | "sprint"
    | "epic"
    | "parentKey"
    | "createdAt"
    | "project",
    string
  >
>;

/** A project (Jira project, Tuleap tracker/project, CSV "project" column value) the admin can choose. */
export type SourceProject = {
  /** Stable id in the source system. */
  id: string;
  /** Source key, e.g. "ABC" for Jira. Suggested as our project key when free. */
  key?: string;
  name: string;
  description?: string;
  /** Approximate number of work items, for the preview. */
  issueCount?: number;
};

/** A person as the source knows them. Matched to our users by email (case-insensitive). */
export type SourcePerson = {
  sourceId: string;
  name: string;
  email?: string;
};

/** Source status names, with the category the source gives (if any), to suggest a mapping. */
export type SourceStatus = {
  name: string;
  /** Jira statusCategory / Tuleap semantic: "todo" | "in_progress" | "done". */
  category?: "todo" | "in_progress" | "done";
};

export type SourceComment = {
  sourceId: string;
  author?: SourcePerson;
  /** Plain text (adapters convert Jira ADF / HTML to plain text). */
  body: string;
  createdAt?: string; // ISO
};

export type SourceAttachment = {
  sourceId: string;
  filename: string;
  size: number;
  mimeType?: string;
  /** Opaque reference the same adapter's downloadAttachment() understands. */
  ref: string;
};

export type SourceLink = {
  /** "blocks": this issue blocks the target; "blocked_by": the target blocks this one. Other link types are ignored. */
  type: "blocks" | "blocked_by";
  targetKey: string;
};

/** One work item (Jira issue, Tuleap artifact, CSV row). */
export type SourceIssue = {
  sourceId: string;
  /** Human key in the source, e.g. "ABC-123". Shown as "Imported from ABC-123". */
  key: string;
  projectId: string;
  title: string;
  /** Plain text. */
  description?: string;
  status?: string;
  /** Source priority name, mapped by the engine (e.g. "Highest" → urgent). */
  priority?: string;
  assignee?: SourcePerson;
  reporter?: SourcePerson;
  dueDate?: string; // YYYY-MM-DD
  labels?: string[];
  storyPoints?: number;
  /** Source issue type name ("Story", "Bug", "Task"…), mapped by the engine. */
  issueType?: string;
  /** Original estimate and remaining estimate, in minutes. */
  estimateMinutes?: number;
  remainingMinutes?: number;
  sprint?: { sourceId: string; name: string; startDate?: string; endDate?: string; state?: "future" | "active" | "closed" };
  /** Epic / parent feature, becomes a Goal. */
  epic?: { sourceId: string; name: string };
  /** Sub-task's parent key; the engine adds sub-tasks as checklist items on the parent when the parent is imported. */
  parentKey?: string;
  /** "Epic" issues themselves become goals rather than tasks. */
  isEpic?: boolean;
  links?: SourceLink[];
  comments?: SourceComment[];
  attachments?: SourceAttachment[];
  createdAt?: string; // ISO
  resolvedAt?: string; // ISO
  /** Other source columns (spreadsheets): column name → cell text. Imported into fields the admin picks. */
  extra?: Record<string, string>;
};

/** A source column that no built-in field reads (spreadsheets), offered for a custom field. */
export type SourceColumn = {
  name: string;
  /** Rows with a value. */
  filled: number;
  /** A few example values. */
  samples: string[];
  /** Distinct values, up to 51 (more than 50 = too many for a choice list). */
  distinct: string[];
  /** Suggested field kind from the values. */
  suggestedKind: ImportFieldKind;
};

export type ImportFieldKind = "text" | "number" | "select" | "date";

export type Page<T> = { items: T[]; nextCursor: string | null };

export type ConnectionCheck = { ok: true; accountName?: string } | { ok: false; error: string };

/**
 * Implemented by each source (lib/import/sources/*.ts).
 * All methods throw ImportSourceError with a user-readable message on failure.
 */
export interface SourceAdapter {
  kind: SourceKind;
  /** Verify credentials / file and return who we are connected as. */
  check(): Promise<ConnectionCheck>;
  listProjects(): Promise<SourceProject[]>;
  /** Statuses used in a project, for the status-mapping step. */
  listStatuses(projectId: string): Promise<SourceStatus[]>;
  /** People who appear in a project (assignees, reporters, commenters), for the people-mapping step. */
  listPeople(projectId: string): Promise<SourcePerson[]>;
  /** One page of issues, with comments, attachment metadata and links filled in. cursor null = first page. */
  fetchIssues(projectId: string, cursor: string | null): Promise<Page<SourceIssue>>;
  /** Download one attachment's bytes. Engine skips anything over 4 MB without calling this. */
  downloadAttachment(att: SourceAttachment): Promise<Uint8Array>;
  /** Columns no built-in field reads (spreadsheets only), for mapping into custom fields. */
  listExtraColumns?(projectId: string): Promise<SourceColumn[]>;
}

export class ImportSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportSourceError";
  }
}

/** Admin's choices from the mapping step, stored on the import run. */
export type ImportMapping = {
  /** Source project id → our project: an existing project id, or "new" with the key and name to create. */
  projects: Record<string, { target: "existing"; projectId: string } | { target: "new"; key: string; name: string }>;
  /**
   * Source status name → our status, or a board column (existing, matched by name, or created by the import)
   * with the status category it counts as.
   */
  statuses: Record<string, StatusTarget>;
  /** Source column → custom field (matched by name in each target project, or created). Absent = not imported. */
  fields?: Record<string, { name: string; kind: ImportFieldKind }>;
  /** Items whose title already exists in the target project (or repeats in the source): skip them or import anyway. */
  duplicates?: "skip" | "import";
  /** Source person id → our user id, or null to leave unassigned (original name is kept in the task notes). */
  people: Record<string, string | null>;
  options: {
    comments: boolean;
    attachments: boolean;
    /** Sprints → cycles. */
    sprints: boolean;
    /** Epics → goals. */
    epics: boolean;
    /** Skip issues already done in the source. */
    skipDone: boolean;
  };
};

export type BaseStatus = "todo" | "in_progress" | "blocked" | "done";
export type StatusTarget = BaseStatus | { column: string; category: BaseStatus };

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
