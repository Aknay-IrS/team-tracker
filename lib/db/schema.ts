import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  date,
  pgEnum,
  primaryKey,
  index,
  uniqueIndex,
  boolean,
  doublePrecision,
  customType,
  jsonb,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/** Raw binary column (encrypted bytes for attachments). */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v)),
});

export const roleEnum = pgEnum("role", ["admin", "member"]);
export const userStatusEnum = pgEnum("user_status", ["active", "disabled"]);
export const codePurposeEnum = pgEnum("code_purpose", ["verify_email", "reset_password"]);
export const cadenceEnum = pgEnum("cadence", ["once", "daily", "weekly"]);
export const taskStatusEnum = pgEnum("task_status", ["todo", "in_progress", "blocked", "done"]);
export const priorityEnum = pgEnum("priority", ["low", "medium", "high", "urgent"]);
export const projectStatusEnum = pgEnum("project_status", ["active", "on_hold", "completed", "archived"]);
export const taskSizeEnum = pgEnum("task_size", ["s", "m", "l"]);
export const taskTypeEnum = pgEnum("task_type", ["epic", "story", "task", "bug", "subtask"]);
export const burndownUnitEnum = pgEnum("burndown_unit", ["points", "hours"]);
export const cycleStatusEnum = pgEnum("cycle_status", ["planned", "active", "completed"]);
export const goalStatusEnum = pgEnum("goal_status", ["active", "done"]);
export const retroKindEnum = pgEnum("retro_kind", ["went_well", "to_improve", "action"]);
export const fieldKindEnum = pgEnum("field_kind", ["text", "number", "select", "date", "checkbox"]);
export const releaseStatusEnum = pgEnum("release_status", ["planned", "in_progress", "released"]);

/* ─── Identity ─────────────────────────────────────────────────────────────── */

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(), // stored lower-cased
  name: text("name").notNull(),
  passwordHash: text("password_hash"), // null until an invited user sets one
  role: roleEnum("role").notNull().default("member"),
  status: userStatusEnum("status").notNull().default("active"),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  timezone: text("timezone").notNull().default("UTC"),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  // SHA-256 of a nonce held in an HttpOnly cookie by the browser that set the
  // current (unverified) password. Verification only succeeds from that browser,
  // which blocks "pre-account takeover" (attacker registers your email first).
  pendingNonceHash: text("pending_nonce_hash"),
  /** Instant email for mentions & assignments. */
  emailMentions: boolean("email_mentions").notNull().default(true),
  /** Daily digest of unread notifications. */
  emailDigest: boolean("email_digest").notNull().default(true),
  /** Reminders (due soon, overdue, check-in nudges) by email. */
  emailReminders: boolean("email_reminders").notNull().default(true),
  /** Phone/browser push notifications (when the person has subscribed a device). */
  notifyPush: boolean("notify_push").notNull().default(true),
  /** Personal chat messages (Slack / Teams / Google Chat) when the workspace has a chat app set up. */
  notifyChat: boolean("notify_chat").notNull().default(true),
  /** Local hour (0-23, in the person's time zone) for daily reminders. */
  reminderHour: integer("reminder_hour").notNull().default(9),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Fixed-window counters for IP / account rate limiting. Keys are hashed. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    // SHA-256 of the random session token; the raw token only lives in the cookie.
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const verificationCodes = pgTable(
  "verification_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: codePurposeEnum("purpose").notNull(),
    codeHash: text("code_hash").notNull(), // HMAC-SHA-256, never the code itself
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("codes_user_purpose_idx").on(t.userId, t.purpose)],
);

/* ─── Work ─────────────────────────────────────────────────────────────────── */

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Short uppercase prefix for task keys, e.g. "WEB" → WEB-12. */
  key: text("key").notNull().unique(),
  /** Next per-project task number (allocated atomically, see lib/keys.ts). */
  nextNumber: integer("next_number").notNull().default(1),
  name: text("name").notNull(), // encrypted
  description: text("description"), // encrypted
  color: text("color").notNull().default("indigo"),
  status: projectStatusEnum("status").notNull().default("active"),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  startDate: date("start_date"),
  targetDate: date("target_date"),
  /** What burndown charts count for this project. */
  burndownUnit: burndownUnitEnum("burndown_unit").notNull().default("points"),
    /** The project Dashboard's widgets have been chosen by an admin (else: the default, Project milestones). */
    dashboardSet: boolean("dashboard_set").notNull().default(false),
  /** Scrum: the long-term objective the product backlog serves (encrypted). */
  productGoal: text("product_goal"),
  /** Scrum: Definition of Done, one item per line (encrypted). */
  definitionOfDone: text("definition_of_done"),
  productOwnerId: uuid("product_owner_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  scrumMasterId: uuid("scrum_master_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    /** Block "Done" until every Definition of Done item is ticked on the task. */
    enforceDod: boolean("enforce_dod").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
    /** false = only here because a group assigned to the project includes them. */
    direct: boolean("direct").notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index("members_user_idx").on(t.userId)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    /** Per-project sequence; personal tasks use the workspace sequence (key T-n). */
    number: integer("number").notNull(),
    title: text("title").notNull(), // encrypted
    notes: text("notes"), // encrypted
    cadence: cadenceEnum("cadence").notNull().default("once"),
    status: taskStatusEnum("status").notNull().default("todo"),
    priority: priorityEnum("priority").notNull().default("medium"),
    assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    dueDate: date("due_date"),
    // Recurring tasks: paused tasks stop appearing in Today / This week.
    paused: boolean("paused").notNull().default(false),
    /** Legacy S/M/L size (kept for old data and integrations); points supersede it. */
    size: taskSizeEnum("size"),
    type: taskTypeEnum("type").notNull().default("task"),
    /** Story points (0–100); null = not estimated. */
    points: integer("points"),
    /** Original effort estimate, in minutes; null = not estimated. */
    estimateMinutes: integer("estimate_minutes"),
    /** Remaining effort set by hand, in minutes; null = estimate minus time logged. */
    remainingMinutes: integer("remaining_minutes"),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "set null" }),
    cycleId: uuid("cycle_id").references(() => cycles.id, { onDelete: "set null" }),
    /** Release (version) this item ships in; children without one inherit their parent's. */
    releaseId: uuid("release_id").references((): AnyPgColumn => releases.id, { onDelete: "set null" }),
    customStatusId: uuid("custom_status_id").references(() => projectStatuses.id, { onDelete: "set null" }),
    /** Order within a board column. */
    position: doublePrecision("position").notNull().default(0),
    /** Product backlog order (lower = higher up); null = not ranked yet (after ranked ones, oldest first). */
    rank: doublePrecision("rank"),
    /** Task promoted from a checklist item. */
    parentId: uuid("parent_id").references((): AnyPgColumn => tasks.id, { onDelete: "set null" }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tasks_project_idx").on(t.projectId),
    index("tasks_assignee_idx").on(t.assigneeId),
    index("tasks_creator_idx").on(t.createdById),
    index("tasks_release_idx").on(t.releaseId),
    uniqueIndex("tasks_project_number_uq").on(t.projectId, t.number),
  ],
);

/** One row per completed period of a recurring (daily/weekly) task. */
export const taskCheckins = pgTable(
  "task_checkins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    periodKey: text("period_key").notNull(), // "2026-12-10" or "2026-W50"
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    note: text("note"), // encrypted
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("checkins_task_period_uq").on(t.taskId, t.periodKey)],
);

/* ─── Collaboration ────────────────────────────────────────────────────────── */

export const taskComments = pgTable(
  "task_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(), // encrypted
    editedAt: timestamp("edited_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comments_task_idx").on(t.taskId, t.createdAt)],
);

export const taskActivity = pgTable(
  "task_activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    data: text("data"), // encrypted JSON
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("activity_task_idx").on(t.taskId, t.createdAt),
    index("activity_created_idx").on(t.createdAt),
    index("activity_actor_idx").on(t.actorId, t.createdAt),
  ],
);

export const checklistItems = pgTable(
  "checklist_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    text: text("text").notNull(), // encrypted
    done: boolean("done").notNull().default(false),
    position: doublePrecision("position").notNull().default(0),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneById: uuid("done_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("checklist_task_idx").on(t.taskId)],
);

export const labels = pgTable("labels", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(), // encrypted
  color: text("color").notNull().default("slate"), // one of PROJECT_COLORS
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taskLabels = pgTable(
  "task_labels",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    labelId: uuid("label_id")
      .notNull()
      .references(() => labels.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.labelId] }), index("task_labels_label_idx").on(t.labelId)],
);

export const taskWatchers = pgTable(
  "task_watchers",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.userId] }), index("watchers_user_idx").on(t.userId)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    data: text("data"), // encrypted JSON
    readAt: timestamp("read_at", { withTimezone: true }),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt, t.createdAt)],
);

/* ─── Planning ─────────────────────────────────────────────────────────────── */

export const cycles = pgTable(
  "cycles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // encrypted
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    status: cycleStatusEnum("status").notNull().default("planned"),
    /** The release this sprint belongs to (Tuleap: Release > Sprint). Null = a sprint outside any release. */
    releaseId: uuid("release_id").references((): AnyPgColumn => releases.id, { onDelete: "set null" }),
    /** Set when the Product Owner cancelled the sprint (Scrum Guide); status is then "completed". */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** Scrum: why this sprint is valuable (encrypted). */
    goal: text("goal"),
    /** Scrum: was the sprint goal met? Set at the sprint review. */
    goalMet: boolean("goal_met"),
    /** Sprint review notes (encrypted). */
    reviewNotes: text("review_notes"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cycles_project_idx").on(t.projectId)],
);

export const goals = pgTable(
  "goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // encrypted
    description: text("description"), // encrypted
    color: text("color").notNull().default("indigo"),
    targetDate: date("target_date"),
    status: goalStatusEnum("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("goals_project_idx").on(t.projectId)],
);

/** A version the team ships (Tuleap/Jira "release"): epics, stories and bugs go into it. */
export const releases = pgTable(
  "releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // encrypted, e.g. "v1.4"
    description: text("description"), // encrypted
    startDate: date("start_date"),
    releaseDate: date("release_date"),
    status: releaseStatusEnum("status").notNull().default("planned"),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    /** Release notes (encrypted); drafted from finished work when released, editable. */
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("releases_project_idx").on(t.projectId)],
);

/** Custom board columns per project, each mapped to a base status category. */
export const projectStatuses = pgTable(
  "project_statuses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // encrypted
    category: taskStatusEnum("category").notNull(),
    position: doublePrecision("position").notNull().default(0),
    /** Shown as a column on sprint and release taskboards (Tuleap: taskboard column mapping). */
    onTaskboard: boolean("on_taskboard").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("project_statuses_project_idx").on(t.projectId)],
);

/** `taskId` waits on `dependsOnId`. */
export const taskDependencies = pgTable(
  "task_dependencies",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    dependsOnId: uuid("depends_on_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.dependsOnId] }), index("deps_depends_on_idx").on(t.dependsOnId)],
);

export const timeEntries = pgTable(
  "time_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    minutes: integer("minutes").notNull(),
    day: date("day").notNull(),
    note: text("note"), // encrypted
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("time_user_day_idx").on(t.userId, t.day), index("time_task_idx").on(t.taskId)],
);

export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    uploaderId: uuid("uploader_id").references(() => users.id, { onDelete: "set null" }),
    filename: text("filename").notNull(), // encrypted
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(), // encrypted bytes (encryptBytes)
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("attachments_task_idx").on(t.taskId)],
);

/* ─── Administration ───────────────────────────────────────────────────────── */

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    detail: text("detail"),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_created_idx").on(t.createdAt)],
);

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ─── Import from other tools ──────────────────────────────────────────────── */

/**
 * One import (Jira, Tuleap, CSV/Excel). `config` holds the source settings incl.
 * secrets (encrypted, context "import_run:<id>:config"; secrets are blanked when
 * the run ends). `mapping` is the admin's ImportMapping (encrypted).
 */
export const importRuns = pgTable(
  "import_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    sourceKind: text("source_kind").notNull(),
    /** Identity of the source system (e.g. "jira_cloud:https://acme.atlassian.net"), for de-duplication across runs. */
    sourceIdent: text("source_ident").notNull(),
    /** draft | mapping | running | paused | done | failed | undone */
    status: text("status").notNull().default("draft"),
    config: text("config").notNull(), // encrypted JSON
    mapping: text("mapping"), // encrypted JSON
    /** Selected source project ids, in import order. */
    projectIds: jsonb("project_ids").$type<string[]>().notNull().default([]),
    progress: jsonb("progress").$type<Record<string, unknown>>().notNull().default({}),
    error: text("error"),
    /** Only one step runs at a time: a step holds the lease until it finishes (or it expires). */
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("import_runs_created_idx").on(t.createdAt)],
);

/** What an import created (or skipped as already imported). Unique per source system + entity + source id. */
export const importItems = pgTable(
  "import_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => importRuns.id, { onDelete: "cascade" }),
    sourceIdent: text("source_ident").notNull(),
    /** task | goal | cycle | label | project | comment | attachment | checklist | member */
    entity: text("entity").notNull(),
    sourceId: text("source_id").notNull(),
    sourceKey: text("source_key"),
    targetId: text("target_id").notNull(),
    /** Our project the row belongs to, when there is one. */
    projectId: uuid("project_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("import_items_source_uq").on(t.sourceIdent, t.entity, t.sourceId),
    index("import_items_run_idx").on(t.runId, t.entity),
    index("import_items_key_idx").on(t.sourceIdent, t.entity, t.sourceKey),
  ],
);

/** Sub-tasks waiting for their parent, and links waiting for both ends (encrypted JSON). */
export const importPending = pgTable(
  "import_pending",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => importRuns.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // subtask | link
    data: text("data").notNull(), // encrypted JSON, context "import_pending:<id>:data"
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("import_pending_run_idx").on(t.runId, t.kind)],
);

/** An uploaded CSV / Excel file, stored as parsed rows in encrypted chunks until its import ends. */
export const importFiles = pgTable("import_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdById: uuid("created_by_id").references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(), // encrypted
  headers: text("headers").notNull(), // encrypted JSON string[]
  totalRows: integer("total_rows").notNull(),
  /** uploading | ready */
  status: text("status").notNull().default("uploading"),
  /** Cached row index for the adapter (encrypted JSON). */
  meta: text("meta"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const importFileChunks = pgTable(
  "import_file_chunks",
  {
    fileId: uuid("file_id")
      .notNull()
      .references(() => importFiles.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    startRow: integer("start_row").notNull(),
    rowCount: integer("row_count").notNull(),
    data: bytea("data").notNull(), // encryptBytes(JSON rows), context "import_file:<fileId>:data:<idx>"
  },
  (t) => [primaryKey({ columns: [t.fileId, t.idx] })],
);


/* ─── Platform: push, chat, reminders, API, webhooks (0004) ──────────────── */

/** Web Push subscriptions, one per browser/device. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(), // encrypted, context "push:<id>:auth"
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("push_endpoint_uq").on(t.endpoint), index("push_user_idx").on(t.userId)],
);

/** Channel posts to Slack / Microsoft Teams (Workflows) / Google Chat via incoming webhooks. */
export const chatChannels = pgTable(
  "chat_channels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(), // "slack" | "teams" | "gchat"
    name: text("name").notNull(), // encrypted, context "chat_channel:<id>:name"
    url: text("url").notNull(), // encrypted, context "chat_channel:<id>:url"
    /** null = whole workspace. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    /** JSON array of event names this channel receives. */
    events: text("events").notNull().default("[]"),
    active: boolean("active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    lastStatus: integer("last_status"),
    lastError: text("last_error"),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("chat_channels_project_idx").on(t.projectId)],
);

/** A person's identity in a chat app, for personal messages (Slack user id, Teams conversation reference, Google Chat DM space). */
export const chatUserLinks = pgTable(
  "chat_user_links",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(), // "slack" | "teams" | "gchat"
    /** Encrypted JSON with whatever the provider needs to reach the person; context "chat_link:<userId>:<provider>". */
    ref: text("ref").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] })],
);

/** Dedupe log so each reminder is sent once per period. */
export const remindersSent = pgTable(
  "reminders_sent",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // "due_tomorrow" | "due_today" | "overdue" | "checkin" | "standup"
    periodKey: text("period_key").notNull(), // e.g. "2026-12-15" or "2026-W51"
    /** taskId, or "" for reminders not about one task (stand-up). Part of the dedupe key (NULLs would never collide). */
    subject: text("subject").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reminders_sent_uq").on(t.userId, t.kind, t.periodKey, t.subject)],
);

/** Personal API tokens for the public REST API. Only a hash is stored. */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // encrypted, context "api_token:<id>:name"
    /** Shown to help identify a token, e.g. "tt_ab12". */
    prefix: text("prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    /** JSON array, e.g. ["read","write"]. */
    scopes: text("scopes").notNull().default('["read"]'),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_tokens_hash_uq").on(t.tokenHash), index("api_tokens_user_idx").on(t.userId)],
);

/** Outgoing webhooks (admin-configured), signed with HMAC. */
export const webhooks = pgTable(
  "webhooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(), // encrypted, context "webhook:<id>:name"
    url: text("url").notNull(), // encrypted, context "webhook:<id>:url"
    secret: text("secret").notNull(), // encrypted, context "webhook:<id>:secret"
    /** JSON array of event names, e.g. ["task.created","task.updated"]. */
    events: text("events").notNull().default("[]"),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    active: boolean("active").notNull().default(true),
    failureCount: integer("failure_count").notNull().default(0),
    lastStatus: integer("last_status"),
    lastDeliveryAt: timestamp("last_delivery_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("webhooks_project_idx").on(t.projectId)],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    webhookId: uuid("webhook_id")
      .notNull()
      .references(() => webhooks.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    payload: text("payload").notNull(), // encrypted JSON, context "webhook_delivery:<id>:payload"
    status: text("status").notNull().default("pending"), // pending | delivered | failed
    attempts: integer("attempts").notNull().default(0),
    responseStatus: integer("response_status"),
    error: text("error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("webhook_deliveries_due_idx").on(t.status, t.nextAttemptAt), index("webhook_deliveries_hook_idx").on(t.webhookId, t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type TaskCheckin = typeof taskCheckins.$inferSelect;
export type Role = (typeof roleEnum.enumValues)[number];
export type Cadence = (typeof cadenceEnum.enumValues)[number];
export type TaskStatus = (typeof taskStatusEnum.enumValues)[number];
export type Priority = (typeof priorityEnum.enumValues)[number];
export type ProjectStatus = (typeof projectStatusEnum.enumValues)[number];
export type TaskSize = (typeof taskSizeEnum.enumValues)[number];
export type TaskType = (typeof taskTypeEnum.enumValues)[number];
export type BurndownUnit = (typeof burndownUnitEnum.enumValues)[number];
export type CycleStatus = (typeof cycleStatusEnum.enumValues)[number];
export type GoalStatus = (typeof goalStatusEnum.enumValues)[number];
export type ReleaseStatus = (typeof releaseStatusEnum.enumValues)[number];
export type TaskComment = typeof taskComments.$inferSelect;
export type TaskActivityRow = typeof taskActivity.$inferSelect;
export type ChecklistItem = typeof checklistItems.$inferSelect;
export type Label = typeof labels.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Cycle = typeof cycles.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type ProjectStatusRow = typeof projectStatuses.$inferSelect;
export type TimeEntry = typeof timeEntries.$inferSelect;
export type Attachment = typeof attachments.$inferSelect;
export type ImportRun = typeof importRuns.$inferSelect;
export type ImportItem = typeof importItems.$inferSelect;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type ChatChannel = typeof chatChannels.$inferSelect;
export type ApiToken = typeof apiTokens.$inferSelect;
export type Webhook = typeof webhooks.$inferSelect;

/* ─── Scrum ────────────────────────────────────────────────────────────────── */

/** Who is available in a sprint: days off and focus hours per day. */
export const sprintCapacity = pgTable(
  "sprint_capacity",
  {
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    daysOff: integer("days_off").notNull().default(0),
    hoursPerDay: doublePrecision("hours_per_day").notNull().default(6),
  },
  (t) => [primaryKey({ columns: [t.cycleId, t.userId] })],
);

/** Retrospective cards. Actions can become tasks. */
export const retroItems = pgTable(
  "retro_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cycles.id, { onDelete: "cascade" }),
    kind: retroKindEnum("kind").notNull(),
    text: text("text").notNull(), // encrypted
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("retro_items_cycle_idx").on(t.cycleId)],
);

export const retroVotes = pgTable(
  "retro_votes",
  {
    itemId: uuid("item_id")
      .notNull()
      .references(() => retroItems.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.userId] })],
);

/** Definition of Done ticks on a task; `itemKey` is a hash of the item's text. */
export const taskDodChecks = pgTable(
  "task_dod_checks",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    itemKey: text("item_key").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.itemKey] })],
);

/** Planning poker: one open round per task. */
export const pokerRounds = pgTable("poker_rounds", {
  taskId: uuid("task_id")
    .primaryKey()
    .references(() => tasks.id, { onDelete: "cascade" }),
  round: integer("round").notNull().default(1),
  revealed: boolean("revealed").notNull().default(false),
  startedById: uuid("started_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pokerVotes = pgTable(
  "poker_votes",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    /** A point value, "?" or "coffee". */
    value: text("value").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.userId, t.round] })],
);

/* ─── Custom fields and workflow ───────────────────────────────────────────── */

export const projectFields = pgTable(
  "project_fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // encrypted
    kind: fieldKindEnum("kind").notNull(),
    /** Select options as an encrypted JSON array of strings. */
    options: text("options"),
    /** Must be filled before the task can be marked done. */
    requiredForDone: boolean("required_for_done").notNull().default(false),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("project_fields_project_idx").on(t.projectId)],
);

export const taskFieldValues = pgTable(
  "task_field_values",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    fieldId: uuid("field_id")
      .notNull()
      .references(() => projectFields.id, { onDelete: "cascade" }),
    value: text("value").notNull(), // encrypted
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.fieldId] }), index("task_field_values_field_idx").on(t.fieldId)],
);

/** Allowed status moves per project. No rows for a project = any move is allowed. */
export const projectTransitions = pgTable(
  "project_transitions",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    fromStatus: taskStatusEnum("from_status").notNull(),
    toStatus: taskStatusEnum("to_status").notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.fromStatus, t.toStatus] })],
);

export type RetroKind = (typeof retroKindEnum.enumValues)[number];
export type FieldKind = (typeof fieldKindEnum.enumValues)[number];

/* ─── Groups and menu / section access ─────────────────────────────────────── */

/** Named sets of people an admin builds ("QA team"), used for project access and menu rules. */
export const userGroups = pgTable("user_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userGroupMembers = pgTable(
  "user_group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => userGroups.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index("user_group_members_user_idx").on(t.userId)],
);

/** A group assigned to a project: everyone in the group can see the project, like a member. */
export const projectGroups = pgTable(
  "project_groups",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => userGroups.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.groupId] }), index("project_groups_group_idx").on(t.groupId)],
);

/**
 * On/off switch for a menu item or a project section.
 * `scope` is "app" for the sidebar menus, or a project id for that project's sections. No row = on.
 */
export const navSettings = pgTable(
  "nav_settings",
  {
    scope: text("scope").notNull(),
    item: text("item").notNull(),
    enabled: boolean("enabled").notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.scope, t.item] })],
);

/**
 * Who may see a menu item or section. "allow" rows make it visible only to those people and groups;
 * "deny" rows hide it from them. No rows = everyone who can reach it.
 */
export const navGrants = pgTable(
  "nav_grants",
  {
    scope: text("scope").notNull(),
    item: text("item").notNull(),
    subjectKind: text("subject_kind").notNull(), // "user" | "group"
    subjectId: uuid("subject_id").notNull(),
    effect: text("effect").notNull(), // "allow" | "deny"
  },
  (t) => [primaryKey({ columns: [t.scope, t.item, t.subjectKind, t.subjectId] })],
);

/** Kanban work-in-progress limit per board column; `columnKey` is a base status or a custom column id. */
export const boardWipLimits = pgTable(
  "board_wip_limits",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    columnKey: text("column_key").notNull(),
    wip: integer("wip").notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.columnKey] })],
);

/* ─── Tracker charts and the project dashboard (Tuleap: charts renderer, project dashboard widgets) ─── */

export type ChartTracker = "bugs" | "stories";
export type ChartType = "pie" | "bar" | "gantt" | "burndown";
/** What a chart plots, plus the view's search criteria saved with it (used on the dashboard). */
export type ChartConfig = {
  /** Pie and bar: the list field to count by. */
  field?: string;
  /** Bar: a second list field that splits each bar. */
  groupBy?: string | null;
  /** Gantt: start and end date fields, and the time scale. */
  start?: string;
  end?: string;
  scale?: "week" | "month" | "year";
  /** Burndown: "current" (the running sprint), "sprint:<id>" or "release:<id>". */
  milestone?: string;
  /** The view's criteria when the chart was saved: open / done / all, and a release filter (bugs). */
  criteria?: { show?: "open" | "done" | "all"; release?: string | null };
};

export const trackerCharts = pgTable(
  "tracker_charts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    tracker: text("tracker").$type<ChartTracker>().notNull(),
    type: text("type").$type<ChartType>().notNull(),
    title: text("title").notNull(), // encrypted
    config: jsonb("config").$type<ChartConfig>().notNull().default({}),
    /** Null = a project chart everyone on the project sees (made by an admin); else a personal chart. */
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    position: doublePrecision("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tracker_charts_project_idx").on(t.projectId)],
);

export const projectDashboardWidgets = pgTable(
  "project_dashboard_widgets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"milestones" | "chart">().notNull(),
    chartId: uuid("chart_id").references(() => trackerCharts.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("project_dashboard_widgets_project_idx").on(t.projectId)],
);
