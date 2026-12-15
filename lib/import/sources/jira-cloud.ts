import "server-only";
import {
  ImportSourceError,
  MAX_ATTACHMENT_BYTES,
  type ConnectionCheck,
  type Page,
  type SourceAdapter,
  type SourceAttachment,
  type SourceComment,
  type SourceConfig,
  type SourceIssue,
  type SourceLink,
  type SourcePerson,
  type SourceProject,
  type SourceStatus,
} from "../types";
import { isLoopbackHost, mapLimit, safeJson, safeRequest, type SafeRequestOptions, type ServiceLabels } from "./http";
import { adfToText } from "./text";

/**
 * Jira Cloud (REST v3, Basic auth with email + API token).
 *
 * Endpoints used:
 *   GET  /rest/api/3/myself
 *   GET  /rest/api/3/project/search?expand=description,insight   (paged: startAt/maxResults/isLast)
 *   POST /rest/api/3/search/approximate-count                      (issue count fallback)
 *   GET  /rest/api/3/project/{id}/statuses
 *   GET  /rest/api/3/user/assignable/search?project=KEY            (paged by startAt)
 *   GET  /rest/api/3/field                                         (story points / sprint ids)
 *   POST /rest/api/3/search/jql                                    (nextPageToken pagination)
 *   GET  /rest/api/3/issue/{id}/comment                            (remaining comments)
 *   GET  /rest/api/3/attachment/content/{id}                       (redirects to Atlassian's media host)
 */

type JiraConfig = Extract<SourceConfig, { kind: "jira_cloud" }>;

type JiraUser = { accountId?: string; displayName?: string; emailAddress?: string; accountType?: string; active?: boolean };
type JiraIssueType = { id?: string; name?: string; subtask?: boolean; hierarchyLevel?: number };
type JiraStatus = { id?: string; name?: string; statusCategory?: { key?: string } };
type JiraComment = { id: string; author?: JiraUser; body?: unknown; created?: string };
type JiraCommentPage = { comments?: JiraComment[]; total?: number; startAt?: number; maxResults?: number };
type JiraIssueLink = {
  type?: { name?: string; inward?: string; outward?: string };
  inwardIssue?: { key?: string };
  outwardIssue?: { key?: string };
};
type JiraAttachment = { id: string | number; filename?: string; size?: number; mimeType?: string };
type JiraSprint = { id?: number | string; name?: string; state?: string; startDate?: string; endDate?: string };
type JiraIssue = {
  id: string;
  key: string;
  fields?: {
    summary?: string;
    description?: unknown;
    status?: JiraStatus;
    priority?: { name?: string } | null;
    assignee?: JiraUser | null;
    reporter?: JiraUser | null;
    duedate?: string | null;
    labels?: string[];
    created?: string;
    resolutiondate?: string | null;
    issuetype?: JiraIssueType;
    parent?: { id?: string; key?: string; fields?: { summary?: string; issuetype?: JiraIssueType } };
    subtasks?: { key?: string }[];
    issuelinks?: JiraIssueLink[];
    attachment?: JiraAttachment[];
    comment?: JiraCommentPage;
    project?: { id?: string };
    [custom: string]: unknown;
  };
};

const SERVICE: ServiceLabels = {
  name: "Jira",
  unauthorized: "Jira rejected the email or API token.",
  forbidden: "Jira says this account doesn't have permission to see that. Use an account that can browse the project.",
  notFound: "Jira couldn't find that. Check the site URL and that the project still exists.",
};

const PAGE_SIZE = 50;
/** Time a fetchIssues call may spend fetching extra comments before it stops (keeps a step well under 60 s). */
const PAGE_BUDGET_MS = 30_000;
const BASE_FIELDS = [
  "summary",
  "description",
  "status",
  "priority",
  "assignee",
  "reporter",
  "duedate",
  "labels",
  "created",
  "resolutiondate",
  "issuetype",
  "parent",
  "timeoriginalestimate",
  "timeestimate",
  "subtasks",
  "issuelinks",
  "attachment",
  "comment",
  "project",
];

/** Accepts "acme", "acme.atlassian.net", "https://acme.atlassian.net/jira/...". Returns the site origin. */
export function normalizeJiraSite(input: string): string {
  let s = (input ?? "").trim();
  if (!s) throw new ImportSourceError("Enter your Jira site, e.g. acme.atlassian.net.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (/^[a-z0-9-]+$/i.test(s) && !/^localhost$/i.test(s)) s = `${s}.atlassian.net`;
    s = `https://${s}`;
  }
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw new ImportSourceError("That doesn't look like a Jira site address. Try acme.atlassian.net.");
  }
  if (url.username || url.password) throw new ImportSourceError("Don't put a user name or password in the site URL.");
  if (url.protocol === "http:") {
    // Only local mock/dev servers may use http (http.ts enforces the loopback rule too).
    if (!isLoopbackHost(url.hostname)) throw new ImportSourceError("The Jira site must use https://.");
  } else if (url.protocol !== "https:") {
    throw new ImportSourceError("The Jira site must use https://.");
  }
  return url.origin;
}

function isoDate(v: string | null | undefined): string | undefined {
  if (!v) return undefined;
  // Jira sends "2024-01-15T10:20:30.000+0000"; make the offset ISO-compatible.
  const fixed = v.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const d = new Date(fixed);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function person(u: JiraUser | null | undefined): SourcePerson | undefined {
  if (!u?.accountId) return undefined;
  return { sourceId: u.accountId, name: u.displayName || "Unknown user", ...(u.emailAddress ? { email: u.emailAddress } : {}) };
}

const CATEGORY: Record<string, SourceStatus["category"]> = { new: "todo", indeterminate: "in_progress", done: "done" };

/** Picks the sprint an issue is in now: active, else the next future one, else the latest closed. */
export function pickSprint(value: unknown): SourceIssue["sprint"] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  const sprints = value.filter((s): s is JiraSprint => !!s && typeof s === "object" && "name" in s);
  if (!sprints.length) return undefined;
  const time = (s: JiraSprint) => Date.parse(s.startDate ?? "") || 0;
  const byState = (state: string) => sprints.filter((s) => (s.state ?? "").toLowerCase() === state);
  const active = byState("active");
  const future = byState("future");
  let chosen: JiraSprint;
  if (active.length) chosen = active.sort((a, b) => time(b) - time(a))[0];
  else if (future.length) chosen = future.sort((a, b) => (time(a) || Infinity) - (time(b) || Infinity) || Number(a.id) - Number(b.id))[0];
  else chosen = [...sprints].sort((a, b) => time(b) - time(a) || Number(b.id) - Number(a.id))[0];
  const state = (chosen.state ?? "").toLowerCase();
  return {
    sourceId: String(chosen.id ?? chosen.name),
    name: chosen.name ?? "Sprint",
    ...(chosen.startDate ? { startDate: isoDate(chosen.startDate) } : {}),
    ...(chosen.endDate ? { endDate: isoDate(chosen.endDate) } : {}),
    ...(state === "active" || state === "future" || state === "closed" ? { state } : {}),
  } as SourceIssue["sprint"];
}

function blocksLinks(links: JiraIssueLink[] | undefined): SourceLink[] {
  const out: SourceLink[] = [];
  for (const l of links ?? []) {
    const name = (l.type?.name ?? "").toLowerCase();
    const outward = (l.type?.outward ?? "").toLowerCase();
    if (name !== "blocks" && outward !== "blocks") continue;
    if (l.outwardIssue?.key) out.push({ type: "blocks", targetKey: l.outwardIssue.key });
    else if (l.inwardIssue?.key) out.push({ type: "blocked_by", targetKey: l.inwardIssue.key });
  }
  return out;
}

function isEpicType(t: JiraIssueType | undefined) {
  return !!t && (t.hierarchyLevel === 1 || (t.name ?? "").toLowerCase() === "epic");
}

function isSubtaskType(t: JiraIssueType | undefined) {
  return !!t && (t.subtask === true || t.hierarchyLevel === -1);
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

export function createJiraCloudAdapter(config: JiraConfig): SourceAdapter {
  const site = normalizeJiraSite(config.siteUrl);
  const auth = "Basic " + Buffer.from(`${(config.email ?? "").trim()}:${(config.apiToken ?? "").trim()}`).toString("base64");
  let customFields: Promise<{ storyPoints: string[]; sprint: string[] }> | null = null;
  const projectKeys = new Map<string, string>();

  const allowAtlassianRedirect = (u: URL) =>
    u.protocol === "https:" && /(^|\.)(atlassian\.com|atlassian\.net|atl-paas\.net)$/i.test(u.hostname);

  function opts(extra: Partial<SafeRequestOptions> = {}): SafeRequestOptions {
    return { service: SERVICE, secretHeaders: ["authorization"], ...extra, headers: { authorization: auth, ...(extra.headers ?? {}) } };
  }

  const api = (path: string) => `${site}/rest/api/3${path}`;

  async function get<T>(path: string, extra: Partial<SafeRequestOptions> = {}): Promise<T> {
    return (await safeJson<T>(api(path), opts(extra))).data;
  }

  async function post<T>(path: string, body: unknown, extra: Partial<SafeRequestOptions> = {}): Promise<T> {
    return (await safeJson<T>(api(path), opts({ method: "POST", body: JSON.stringify(body), ...extra }))).data;
  }

  function discoverFields() {
    if (!customFields) {
      customFields = get<{ id: string; name?: string; schema?: { custom?: string } }[]>("/field")
        .then((fields) => {
          const list = Array.isArray(fields) ? fields : [];
          const named = (names: string[]) =>
            list.filter((f) => names.includes((f.name ?? "").trim().toLowerCase())).map((f) => f.id);
          const storyPoints = named(["story points", "story point estimate"]);
          const sprint = [
            ...new Set([
              ...list.filter((f) => f.schema?.custom === "com.pyxis.greenhopper.jira:gh-sprint").map((f) => f.id),
              ...named(["sprint"]),
            ]),
          ];
          return { storyPoints, sprint };
        })
        .catch((err) => {
          customFields = null;
          throw err;
        });
    }
    return customFields;
  }

  async function projectKey(projectId: string): Promise<string> {
    const cached = projectKeys.get(projectId);
    if (cached) return cached;
    if (!/^\d+$/.test(projectId)) return projectId; // already a key
    const p = await get<{ key: string }>(`/project/${encodeURIComponent(projectId)}`);
    projectKeys.set(projectId, p.key);
    return p.key;
  }

  function jqlFor(projectId: string) {
    // Project ids are numeric; keys are quoted to be safe with reserved words.
    const ref = /^\d+$/.test(projectId) ? projectId : `"${projectId.replace(/["\\]/g, "")}"`;
    return `project = ${ref} ORDER BY created ASC`;
  }

  async function remainingComments(issueId: string, have: number, deadline: number): Promise<JiraComment[]> {
    const out: JiraComment[] = [];
    let startAt = have;
    for (let i = 0; i < 20 && Date.now() < deadline; i++) {
      const page = await get<JiraCommentPage>(
        `/issue/${encodeURIComponent(issueId)}/comment?startAt=${startAt}&maxResults=100&orderBy=created`,
        { budgetMs: Math.max(5_000, Math.min(20_000, deadline - Date.now())) },
      );
      const comments = page?.comments ?? [];
      out.push(...comments);
      startAt += comments.length;
      if (!comments.length || startAt >= (page?.total ?? 0)) break;
    }
    return out;
  }

  function mapComment(c: JiraComment): SourceComment | null {
    const body = adfToText(c.body);
    if (!body) return null;
    const author = person(c.author);
    return { sourceId: String(c.id), body, ...(author ? { author } : {}), ...(c.created ? { createdAt: isoDate(c.created) } : {}) };
  }

  function mapIssue(issue: JiraIssue, projectId: string, fieldIds: { storyPoints: string[]; sprint: string[] }, comments: JiraComment[]): SourceIssue {
    const f = issue.fields ?? {};
    const type = f.issuetype;
    const out: SourceIssue = {
      sourceId: String(issue.id),
      key: issue.key,
      projectId: f.project?.id ? String(f.project.id) : projectId,
      title: (f.summary ?? "").trim() || issue.key,
    };
    const description = adfToText(f.description);
    if (description) out.description = description;
    if (f.status?.name) out.status = f.status.name;
    if (f.priority?.name) out.priority = f.priority.name;
    const assignee = person(f.assignee);
    if (assignee) out.assignee = assignee;
    const reporter = person(f.reporter);
    if (reporter) out.reporter = reporter;
    if (f.duedate && /^\d{4}-\d{2}-\d{2}/.test(f.duedate)) out.dueDate = f.duedate.slice(0, 10);
    if (Array.isArray(f.labels) && f.labels.length) out.labels = f.labels.map(String);
    for (const id of fieldIds.storyPoints) {
      const n = toNumber(f[id]);
      if (n !== undefined) {
        out.storyPoints = n;
        break;
      }
    }
    for (const id of fieldIds.sprint) {
      const sprint = pickSprint(f[id]);
      if (sprint) {
        out.sprint = sprint;
        break;
      }
    }
    if (type?.name) out.issueType = type.name;
    // Jira keeps estimates in seconds.
    const est = toNumber(f.timeoriginalestimate);
    if (est !== undefined && est >= 0) out.estimateMinutes = Math.round(est / 60);
    const left = toNumber(f.timeestimate);
    if (left !== undefined && left >= 0) out.remainingMinutes = Math.round(left / 60);
    if (isEpicType(type)) out.isEpic = true;
    const parent = f.parent;
    if (parent?.key) {
      if (isSubtaskType(type)) out.parentKey = parent.key;
      else if (isEpicType(parent.fields?.issuetype) && parent.id) {
        out.epic = { sourceId: String(parent.id), name: parent.fields?.summary?.trim() || parent.key };
      }
    }
    const links = blocksLinks(f.issuelinks);
    if (links.length) out.links = links;
    const mapped = comments.map(mapComment).filter((c): c is SourceComment => !!c);
    if (mapped.length) out.comments = mapped;
    const attachments: SourceAttachment[] = (f.attachment ?? [])
      .filter((a) => a && a.id !== undefined)
      .map((a) => ({
        sourceId: String(a.id),
        filename: a.filename || `attachment-${a.id}`,
        size: Number(a.size) || 0,
        ...(a.mimeType ? { mimeType: a.mimeType } : {}),
        ref: String(a.id),
      }));
    if (attachments.length) out.attachments = attachments;
    const created = isoDate(f.created);
    if (created) out.createdAt = created;
    const resolved = isoDate(f.resolutiondate);
    if (resolved) out.resolvedAt = resolved;
    return out;
  }

  return {
    kind: "jira_cloud",

    async check(): Promise<ConnectionCheck> {
      if (!config.email?.trim() || !config.apiToken?.trim()) return { ok: false, error: "Enter the email and API token." };
      try {
        const me = await get<JiraUser>("/myself", {
          service: { ...SERVICE, notFound: "That site doesn't look like Jira Cloud. Check the site URL." },
          maxRetries: 1,
        });
        if (!me?.accountId) return { ok: false, error: "That site doesn't look like Jira Cloud. Check the site URL." };
        const name = me.displayName || me.emailAddress;
        return { ok: true, ...(name ? { accountName: me.emailAddress && me.displayName ? `${me.displayName} (${me.emailAddress})` : name } : {}) };
      } catch (err) {
        if (err instanceof ImportSourceError) return { ok: false, error: err.message };
        throw err;
      }
    },

    async listProjects(): Promise<SourceProject[]> {
      type ProjectPage = {
        values?: { id: string; key: string; name: string; description?: string; insight?: { totalIssueCount?: number } }[];
        isLast?: boolean;
        total?: number;
      };
      const projects: SourceProject[] = [];
      let startAt = 0;
      for (let i = 0; i < 20; i++) {
        const page = await get<ProjectPage>(`/project/search?startAt=${startAt}&maxResults=50&expand=description,insight&orderBy=name`);
        const values = page?.values ?? [];
        for (const p of values) {
          projectKeys.set(String(p.id), p.key);
          projects.push({
            id: String(p.id),
            key: p.key,
            name: p.name,
            ...(p.description?.trim() ? { description: p.description.trim() } : {}),
            ...(typeof p.insight?.totalIssueCount === "number" ? { issueCount: p.insight.totalIssueCount } : {}),
          });
        }
        startAt += values.length;
        if (page?.isLast || !values.length || (typeof page?.total === "number" && startAt >= page.total)) break;
      }
      // Fill in missing counts with the approximate-count endpoint (bounded; counts are only a preview).
      const missing = projects.filter((p) => p.issueCount === undefined).slice(0, 60);
      const deadline = Date.now() + 15_000;
      await mapLimit(missing, 5, async (p) => {
        if (Date.now() > deadline) return;
        try {
          const r = await post<{ count?: number }>("/search/approximate-count", { jql: `project = ${p.id}` }, { budgetMs: 8_000, maxRetries: 1 });
          if (typeof r?.count === "number") p.issueCount = r.count;
        } catch {
          // Count is optional.
        }
      });
      return projects;
    },

    async listStatuses(projectId: string): Promise<SourceStatus[]> {
      const types = await get<{ statuses?: JiraStatus[] }[]>(`/project/${encodeURIComponent(projectId)}/statuses`);
      const seen = new Map<string, SourceStatus>();
      for (const t of types ?? []) {
        for (const s of t.statuses ?? []) {
          if (!s.name || seen.has(s.name.toLowerCase())) continue;
          const category = CATEGORY[s.statusCategory?.key ?? ""];
          seen.set(s.name.toLowerCase(), { name: s.name, ...(category ? { category } : {}) });
        }
      }
      return [...seen.values()];
    },

    async listPeople(projectId: string): Promise<SourcePerson[]> {
      const people = new Map<string, SourcePerson>();
      const add = (u: JiraUser | null | undefined) => {
        const p = person(u);
        if (p && !people.has(p.sourceId)) people.set(p.sourceId, p);
      };
      const key = await projectKey(projectId);
      let startAt = 0;
      for (let i = 0; i < 20; i++) {
        const users = await get<JiraUser[]>(
          `/user/assignable/search?project=${encodeURIComponent(key)}&startAt=${startAt}&maxResults=100`,
        );
        const list = Array.isArray(users) ? users : [];
        for (const u of list) if (u.accountType !== "app") add(u);
        startAt += list.length;
        if (list.length < 100) break;
      }
      // Reporters / assignees / commenters on recent issues (people who left the project aren't assignable).
      let token: string | undefined;
      const deadline = Date.now() + 15_000;
      for (let i = 0; i < 5 && Date.now() < deadline; i++) {
        const page = await post<{ issues?: JiraIssue[]; nextPageToken?: string; isLast?: boolean }>("/search/jql", {
          jql: `project = ${/^\d+$/.test(projectId) ? projectId : `"${key}"`} ORDER BY updated DESC`,
          fields: ["assignee", "reporter", "comment"],
          maxResults: 100,
          ...(token ? { nextPageToken: token } : {}),
        });
        for (const issue of page?.issues ?? []) {
          add(issue.fields?.reporter);
          add(issue.fields?.assignee);
          for (const c of issue.fields?.comment?.comments ?? []) add(c.author);
        }
        token = page?.nextPageToken;
        if (!token || page?.isLast) break;
      }
      return [...people.values()];
    },

    async fetchIssues(projectId: string, cursor: string | null): Promise<Page<SourceIssue>> {
      const started = Date.now();
      const fieldIds = await discoverFields();
      const fields = [...BASE_FIELDS, ...fieldIds.storyPoints, ...fieldIds.sprint];
      const page = await post<{ issues?: JiraIssue[]; nextPageToken?: string | null; isLast?: boolean }>("/search/jql", {
        jql: jqlFor(projectId),
        fields,
        maxResults: PAGE_SIZE,
        ...(cursor ? { nextPageToken: cursor } : {}),
      });
      const issues = page?.issues ?? [];
      const deadline = started + PAGE_BUDGET_MS;
      const comments = await mapLimit(issues, 4, async (issue) => {
        const inline = issue.fields?.comment?.comments ?? [];
        const total = issue.fields?.comment?.total ?? inline.length;
        if (total <= inline.length || Date.now() > deadline) return inline;
        try {
          return [...inline, ...(await remainingComments(issue.id, inline.length, deadline))];
        } catch (err) {
          if (err instanceof ImportSourceError) return inline; // keep what we have rather than failing the page
          throw err;
        }
      });
      const items = issues.map((issue, i) => mapIssue(issue, projectId, fieldIds, comments[i]));
      const next = page?.nextPageToken && !page.isLast && issues.length ? page.nextPageToken : null;
      return { items, nextCursor: next };
    },

    async downloadAttachment(att: SourceAttachment): Promise<Uint8Array> {
      if (!/^\d+$/.test(att.ref)) throw new ImportSourceError("Unknown Jira attachment reference.");
      const res = await safeRequest(api(`/attachment/content/${att.ref}?redirect=true`), {
        ...opts({ headers: { accept: "*/*" } }),
        maxBytes: MAX_ATTACHMENT_BYTES + 1,
        allowRedirectTo: (u) => allowAtlassianRedirect(u) || (isLoopbackHost(u.hostname) && isLoopbackHost(new URL(site).hostname)),
        service: { ...SERVICE, notFound: `Jira couldn't find the attachment ${att.filename}.` },
      });
      if (res.body.length > MAX_ATTACHMENT_BYTES) throw new ImportSourceError(`${att.filename} is larger than 4 MB.`);
      return new Uint8Array(res.body.buffer, res.body.byteOffset, res.body.length);
    },
  };
}
