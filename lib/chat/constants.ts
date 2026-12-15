// Client-safe constants for chat channels (Admin → Chat & reminders).

export const CHANNEL_KINDS = ["slack", "teams", "gchat"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export const CHANNEL_KIND_LABEL: Record<ChannelKind, string> = {
  slack: "Slack",
  teams: "Microsoft Teams",
  gchat: "Google Chat",
};

/** Events a channel can subscribe to. Instant ones follow task activity; the rest are daily/weekly summaries. */
export const CHANNEL_EVENTS = [
  { id: "task_created", label: "Task created", group: "instant" },
  { id: "status_changed", label: "Status changed", group: "instant" },
  { id: "task_done", label: "Moved to done", group: "instant" },
  { id: "task_assigned", label: "Assigned", group: "instant" },
  { id: "comment_added", label: "Comment added", group: "instant" },
  { id: "task_blocked", label: "Task blocked", group: "instant" },
  { id: "due_summary", label: "Due-date reminders (daily list)", group: "summary" },
  { id: "daily_summary", label: "Daily summary (counts)", group: "summary" },
  { id: "standup_summary", label: "Stand-up summary (weekdays)", group: "summary" },
  { id: "friday_report", label: "Friday report", group: "summary" },
] as const;

export type ChannelEvent = (typeof CHANNEL_EVENTS)[number]["id"];
export const CHANNEL_EVENT_IDS = CHANNEL_EVENTS.map((e) => e.id) as ChannelEvent[];
export const isChannelEvent = (v: unknown): v is ChannelEvent => typeof v === "string" && (CHANNEL_EVENT_IDS as string[]).includes(v);

export const DEFAULT_CHANNEL_EVENTS: ChannelEvent[] = ["task_created", "task_done", "task_blocked", "daily_summary"];

/** What the admin sees about a channel. The webhook URL itself is never sent to the browser. */
export type ChannelView = {
  id: string;
  kind: ChannelKind;
  name: string;
  projectId: string | null;
  projectName: string | null;
  events: ChannelEvent[];
  active: boolean;
  /** Host only, e.g. "hooks.slack.com". */
  urlHost: string;
  lastStatus: number | null;
  lastError: string | null;
  lastSentAt: string | null;
};

/** Workspace reminder settings (not secret). */
export type ReminderSettings = {
  /** Weekday stand-up prompt at each person's reminder hour. Off by default. */
  standupPrompt: boolean;
};
