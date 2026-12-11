import "server-only";
import { PROJECT_KEY_RE } from "@/lib/key-format";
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
import { isLoopbackHost, mapLimit, safeJson, type SafeRequestOptions, type ServiceLabels } from "./http";
import { htmlToText } from "./text";

/**
 * Tuleap (REST API at <base>/api, header X-Auth-AccessKey).
 *
 * Each tracker is exposed as one SourceProject ("Project › Tracker").
 *
 * Endpoints used:
 *   GET /api/users/self
 *   GET /api/projects                         (limit/offset, X-PAGINATION-SIZE)
 *   GET /api/projects/{id}/trackers           (limit/offset, X-PAGINATION-SIZE)
 *   GET /api/trackers/{id}                    (fields + semantics)
 *   GET /api/trackers/{id}/artifacts?values=all   (limit/offset, X-PAGINATION-SIZE)
 *   GET /api/artifacts/{id}/changesets?fields=comments  (limit/offset)
 *   GET /api/user_groups/{projectId}_3/users  (project members)
 *   GET /api/artifact_files/{id}?offset&limit (base64 chunks, max 1 MB per call)
 */

type TuleapConfig = Extract<SourceConfig, { kind: "tuleap" }>;

type TuleapUser = {
  id?: number | string | null;
  real_name?: string;
  display_name?: string;
  username?: string;
  email?: string;
  is_anonymous?: boolean;
};
type TuleapFieldDef = {
  field_id: number;
  name?: string;
  label?: string;
  type?: string;
  values?: { id: number | string; label?: string }[] | null;
};
type TuleapTracker = {
  id: number;
  label?: string;
  item_name?: string;
  description?: string;
  project?: { id: number; label?: string };
  fields?: TuleapFieldDef[];
  semantics?: {
    title?: { field_id?: number };
    description?: { field_id?: number };
    status?: { field_id?: number; value_ids?: (number | string)[] };
    contributor?: { field_id?: number };
    initial_effort?: { field_id?: number };
    timeframe?: { start_date_field_id?: number; end_date_field_id?: number };
  };
};
type TuleapFile = { id: number | string; name?: string; size?: number; type?: string; description?: string };
type TuleapLink = { id: number | string; type?: string | null; tracker?: { id?: number } };
type TuleapValue = {
  field_id: number;
  type?: string;
  label?: string;
  value?: unknown;
  format?: string;
  commonmark?: string;
  values?: (TuleapUser & { label?: string })[];
  bind_value_ids?: (number | string)[];
  bind_value_objects?: { id?: number | string; label?: string }[];
  file_descriptions?: TuleapFile[];
  links?: TuleapLink[];
  reverse_links?: TuleapLink[];
};
type TuleapArtifact = {
  id: number;
  xref?: string;
  tracker?: { id: number };
  submitted_by_user?: TuleapUser;
  submitted_on?: string;
  last_modified_date?: string;
  status?: string;
  title?: string;
  assignees?: TuleapUser[];
  values?: TuleapValue[];
};
type TuleapChangeset = {
  id: number | string;
  submitted_by_details?: TuleapUser;
  submitted_on?: string;
  last_comment?: { body?: string; post_processed_body?: string; format?: string };
};

const SERVICE: ServiceLabels = {
  name: "Tuleap",
  unauthorized: "Tuleap rejected the access key.",
  forbidden: "Tuleap says this access key doesn't have permission to see that. Check the key's scope (REST API) and the user's project access.",
  notFound: "Tuleap couldn't find that. Check the server address.",
};

const PAGE_SIZE = 50;
const PAGE_BUDGET_MS = 25_000;
const FILE_CHUNK = 1024 * 1024; // Tuleap's max per artifact_files call

/** Accepts "tuleap.example.com", "https://tuleap.example.com/", "https://tuleap.example.com/api". Returns the origin. */
export function normalizeTuleapBase(input: string): string {
  let s = (input ?? "").trim();
  if (!s) throw new ImportSourceError("Enter your Tuleap server address, e.g. https://tuleap.example.com.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw new ImportSourceError("That doesn't look like a Tuleap server address.");
  }
  if (url.username || url.password) throw new ImportSourceError("Don't put a user name or password in the address.");
  if (url.protocol === "http:") {
    if (!isLoopbackHost(url.hostname)) throw new ImportSourceError("The Tuleap address must use https://.");
  } else if (url.protocol !== "https:") {
    throw new ImportSourceError("The Tuleap address must use https://.");
  }
  return url.origin;
}

function person(u: TuleapUser | null | undefined): SourcePerson | undefined {
  if (!u || u.id === null || u.id === undefined || u.is_anonymous || String(u.id) === "0") return undefined;
  const name = u.real_name?.trim() || u.display_name?.trim() || u.username || `User ${u.id}`;
  return { sourceId: String(u.id), name, ...(u.email ? { email: u.email } : {}) };
}

function isoDate(v: unknown): string | undefined {
  if (typeof v !== "string" || !v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

const IN_PROGRESS_RE = /progress|review|doing|develop|ongoing|started|testing|verif|qa\b|implement|working|wip/i;

function norm(s: string | undefined) {
  return (s ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

function findField(tracker: TuleapTracker, test: (f: TuleapFieldDef) => boolean, types?: string[]) {
  return tracker.fields?.find((f) => (!types || types.includes(f.type ?? "")) && test(f));
}

function textValue(v: TuleapValue | undefined): string | undefined {
  if (!v) return undefined;
  if (v.format === "commonmark" && typeof v.commonmark === "string") return v.commonmark.trim() || undefined;
  if (typeof v.value !== "string") return v.value === null || v.value === undefined ? undefined : String(v.value);
  const t = v.format === "html" ? htmlToText(v.value) : v.value.replace(/\r\n?/g, "\n").trim();
  return t || undefined;
}

function listLabels(v: TuleapValue | undefined): string[] {
  if (!v) return [];
  const labels: string[] = [];
  for (const x of v.values ?? []) {
    const l = x.label ?? x.real_name ?? x.display_name;
    if (l) labels.push(l);
  }
  for (const x of v.bind_value_objects ?? []) if (x.label) labels.push(x.label);
  if (!labels.length) for (const x of v.bind_value_ids ?? []) if (typeof x === "string" && !/^\d+$/.test(x)) labels.push(x);
  return labels.filter((l) => l && l !== "None");
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

export function createTuleapAdapter(config: TuleapConfig): SourceAdapter {
  const base = normalizeTuleapBase(config.baseUrl);
  const key = (config.accessKey ?? "").trim();
  const trackers = new Map<string, Promise<TuleapTracker>>();

  function opts(extra: Partial<SafeRequestOptions> = {}): SafeRequestOptions {
    return { service: SERVICE, secretHeaders: ["x-auth-accesskey"], ...extra, headers: { "x-auth-accesskey": key, ...(extra.headers ?? {}) } };
  }

  async function get<T>(path: string, extra: Partial<SafeRequestOptions> = {}) {
    const r = await safeJson<T>(`${base}/api${path}`, opts(extra));
    const total = Number(r.headers["x-pagination-size"]);
    return { data: r.data, total: Number.isFinite(total) ? total : undefined };
  }

  /** Paged GET over limit/offset using X-PAGINATION-SIZE. */
  async function getAll<T>(path: string, limit = 50, maxPages = 20): Promise<T[]> {
    const out: T[] = [];
    const sep = path.includes("?") ? "&" : "?";
    let offset = 0;
    for (let i = 0; i < maxPages; i++) {
      const { data, total } = await get<T[]>(`${path}${sep}limit=${limit}&offset=${offset}`);
      const list = Array.isArray(data) ? data : [];
      out.push(...list);
      offset += list.length;
      if (!list.length || (total !== undefined ? offset >= total : list.length < limit)) break;
    }
    return out;
  }

  function tracker(id: string): Promise<TuleapTracker> {
    if (!/^\d+$/.test(id)) return Promise.reject(new ImportSourceError("Unknown Tuleap tracker."));
    let t = trackers.get(id);
    if (!t) {
      t = get<TuleapTracker>(`/trackers/${id}`).then((r) => r.data);
      t.catch(() => trackers.delete(id));
      trackers.set(id, t);
    }
    return t;
  }

  /** Field ids the mapping uses, from semantics first, then common names. */
  function fieldMap(t: TuleapTracker) {
    const s = t.semantics ?? {};
    const byName = (re: RegExp, types?: string[]) => findField(t, (f) => re.test(norm(f.name)) || re.test(norm(f.label)), types)?.field_id;
    const dateTypes = ["date"];
    return {
      title: s.title?.field_id ?? byName(/^(title|summary)$/, ["string"]),
      description: s.description?.field_id ?? byName(/^(description|details)$/, ["text"]),
      status: s.status?.field_id ?? byName(/^status$/, ["sb", "rb"]),
      contributor: s.contributor?.field_id ?? byName(/^(assigned to|assignee|assigned)$/, ["sb", "msb", "rb"]),
      priority: byName(/^(priority|severity)$/, ["sb", "rb"]),
      dueDate: byName(/^(due date|due|deadline|end date|target date)$/, dateTypes) ?? s.timeframe?.end_date_field_id,
      storyPoints: byName(/^(story points?|points|sp)$/, ["int", "float", "computed"]) ?? s.initial_effort?.field_id,
      labels: byName(/^(tags?|labels?)$/, ["tbl", "msb", "cb"]),
      openIds: new Set((s.status?.value_ids ?? []).map(String)),
    };
  }

  function issueKey(t: TuleapTracker, id: number | string) {
    return `${t.item_name || "art"} #${id}`;
  }

  async function comments(artifactId: number, deadline: number): Promise<SourceComment[]> {
    const out: SourceComment[] = [];
    let offset = 0;
    for (let i = 0; i < 10 && Date.now() < deadline; i++) {
      const { data, total } = await get<TuleapChangeset[]>(
        `/artifacts/${artifactId}/changesets?fields=comments&limit=50&offset=${offset}`,
        { budgetMs: Math.max(5_000, Math.min(20_000, deadline - Date.now() + 5_000)) },
      );
      const list = Array.isArray(data) ? data : [];
      for (const c of list) {
        const lc = c.last_comment;
        const raw = lc?.body ?? "";
        const body = lc?.format === "html" ? htmlToText(raw) : raw.replace(/\r\n?/g, "\n").trim();
        if (!body) continue;
        const author = person(c.submitted_by_details);
        out.push({ sourceId: String(c.id), body, ...(author ? { author } : {}), ...(c.submitted_on ? { createdAt: isoDate(c.submitted_on) } : {}) });
      }
      offset += list.length;
      if (!list.length || (total !== undefined ? offset >= total : list.length < 50)) break;
    }
    return out;
  }

  function mapArtifact(t: TuleapTracker, a: TuleapArtifact, comm: SourceComment[]): SourceIssue {
    const fm = fieldMap(t);
    const values = new Map<number, TuleapValue>((a.values ?? []).map((v) => [v.field_id, v]));
    const val = (id: number | undefined) => (id === undefined ? undefined : values.get(id));
    const out: SourceIssue = {
      sourceId: String(a.id),
      key: issueKey(t, a.id),
      projectId: String(t.id),
      title: textValue(val(fm.title)) ?? a.title?.trim() ?? issueKey(t, a.id),
    };
    if (!out.title) out.title = issueKey(t, a.id);
    const description = textValue(val(fm.description));
    if (description) out.description = description;

    const statusVal = val(fm.status);
    const statusLabel = listLabels(statusVal)[0] ?? a.status;
    if (statusLabel) out.status = statusLabel;
    const statusIds = (statusVal?.bind_value_ids ?? statusVal?.values?.map((v) => v.id) ?? []).map(String);
    const closed = fm.openIds.size > 0 && statusIds.length > 0 && !statusIds.some((id) => fm.openIds.has(id));

    const priority = listLabels(val(fm.priority))[0];
    if (priority) out.priority = priority;

    const contributors = val(fm.contributor)?.values ?? a.assignees ?? [];
    const assignee = contributors.map(person).find(Boolean);
    if (assignee) out.assignee = assignee;
    const reporter = person(a.submitted_by_user);
    if (reporter) out.reporter = reporter;

    const due = val(fm.dueDate)?.value;
    if (typeof due === "string" && /^\d{4}-\d{2}-\d{2}/.test(due)) out.dueDate = due.slice(0, 10);

    const labels = listLabels(val(fm.labels));
    if (labels.length) out.labels = labels;

    const spVal = val(fm.storyPoints);
    const sp = toNumber(spVal?.value) ?? toNumber((spVal as { manual_value?: unknown } | undefined)?.manual_value);
    if (sp !== undefined) out.storyPoints = sp;

    // Links: parent (reverse "_is_child") in the same tracker; blocking natures if any.
    const links: SourceLink[] = [];
    const attachments: SourceAttachment[] = [];
    for (const v of a.values ?? []) {
      if (v.type === "art_link") {
        for (const l of v.reverse_links ?? []) {
          if (l.type === "_is_child" && (!l.tracker?.id || String(l.tracker.id) === String(t.id)) && !out.parentKey) {
            out.parentKey = issueKey(t, l.id);
          }
        }
        const sameTracker = (l: TuleapLink) => !l.tracker?.id || String(l.tracker.id) === String(t.id);
        for (const l of v.links ?? []) {
          if (!l.type || !sameTracker(l)) continue;
          if (/^_?block(s|ing)?$/i.test(l.type)) links.push({ type: "blocks", targetKey: issueKey(t, l.id) });
          else if (/^_?(blocked_by|depends_on|depends)$/i.test(l.type)) links.push({ type: "blocked_by", targetKey: issueKey(t, l.id) });
        }
      } else if (v.type === "file") {
        for (const f of v.file_descriptions ?? []) {
          attachments.push({
            sourceId: String(f.id),
            filename: f.name || `file-${f.id}`,
            size: Number(f.size) || 0,
            ...(f.type ? { mimeType: f.type } : {}),
            ref: String(f.id),
          });
        }
      }
    }
    if (links.length) out.links = links;
    if (attachments.length) out.attachments = attachments;
    if (comm.length) out.comments = comm;
    const created = isoDate(a.submitted_on);
    if (created) out.createdAt = created;
    // Tuleap has no resolution date; the last change of a closed artifact is the closest thing.
    if (closed) {
      const resolved = isoDate(a.last_modified_date);
      if (resolved) out.resolvedAt = resolved;
    }
    return out;
  }

  return {
    kind: "tuleap",

    async check(): Promise<ConnectionCheck> {
      if (!key) return { ok: false, error: "Enter the access key." };
      try {
        const { data: me } = await get<TuleapUser>("/users/self", {
          service: { ...SERVICE, notFound: "That server doesn't look like Tuleap (no REST API at /api). Check the address." },
          maxRetries: 1,
        });
        if (!me || me.id === undefined || me.id === null) {
          return { ok: false, error: "That server doesn't look like Tuleap. Check the address." };
        }
        const p = person(me);
        const name = p ? (me.username && p.name !== me.username ? `${p.name} (${me.username})` : p.name) : undefined;
        return { ok: true, ...(name ? { accountName: name } : {}) };
      } catch (err) {
        if (err instanceof ImportSourceError) return { ok: false, error: err.message };
        throw err;
      }
    },

    async listProjects(): Promise<SourceProject[]> {
      const projects = await getAll<{ id: number; label?: string; shortname?: string }>("/projects", 50, 10);
      const out: SourceProject[] = [];
      const deadline = Date.now() + 25_000;
      const perProject = await mapLimit(projects, 4, async (p) => {
        if (Date.now() > deadline) return [];
        try {
          return await getAll<TuleapTracker>(`/projects/${p.id}/trackers`, 50, 5);
        } catch (err) {
          if (err instanceof ImportSourceError && /permission|couldn't find/.test(err.message)) return [];
          throw err;
        }
      });
      projects.forEach((p, i) => {
        for (const t of perProject[i]) {
          const itemKey = (t.item_name ?? "").toUpperCase();
          out.push({
            id: String(t.id),
            ...(PROJECT_KEY_RE.test(itemKey) ? { key: itemKey } : {}),
            name: `${p.label ?? p.shortname ?? `Project ${p.id}`} › ${t.label ?? `Tracker ${t.id}`}`,
            ...(t.description?.trim() ? { description: t.description.trim() } : {}),
          });
        }
      });
      // Issue counts from the pagination header of a 1-item page (bounded; preview only).
      const countDeadline = Date.now() + 12_000;
      await mapLimit(out.slice(0, 100), 5, async (sp) => {
        if (Date.now() > countDeadline) return;
        try {
          const { total } = await get<unknown[]>(`/trackers/${sp.id}/artifacts?limit=1&offset=0`, { budgetMs: 8_000, maxRetries: 1 });
          if (total !== undefined) sp.issueCount = total;
        } catch {
          // Optional.
        }
      });
      return out;
    },

    async listStatuses(projectId: string): Promise<SourceStatus[]> {
      const t = await tracker(projectId);
      const fm = fieldMap(t);
      const field = t.fields?.find((f) => f.field_id === fm.status);
      if (!field) return [];
      const out: SourceStatus[] = [];
      for (const v of field.values ?? []) {
        if (!v.label) continue;
        const open = fm.openIds.size ? fm.openIds.has(String(v.id)) : !/^(done|closed|resolved|fixed|cancel+ed|won'?t fix|rejected)$/i.test(v.label);
        out.push({ name: v.label, category: open ? (IN_PROGRESS_RE.test(v.label) ? "in_progress" : "todo") : "done" });
      }
      return out;
    },

    async listPeople(projectId: string): Promise<SourcePerson[]> {
      const t = await tracker(projectId);
      const people = new Map<string, SourcePerson>();
      const add = (u: TuleapUser | null | undefined) => {
        const p = person(u);
        if (p && !people.has(p.sourceId)) people.set(p.sourceId, p);
      };
      if (t.project?.id) {
        try {
          for (const u of await getAll<TuleapUser>(`/user_groups/${t.project.id}_3/users`, 50, 20)) add(u);
        } catch (err) {
          if (!(err instanceof ImportSourceError)) throw err;
          // Members list can be restricted; fall back to people seen on artifacts.
        }
      }
      const fm = fieldMap(t);
      let offset = 0;
      const deadline = Date.now() + 15_000;
      for (let i = 0; i < 5 && Date.now() < deadline; i++) {
        const { data, total } = await get<TuleapArtifact[]>(`/trackers/${t.id}/artifacts?values=all&limit=100&offset=${offset}`);
        const list = Array.isArray(data) ? data : [];
        for (const a of list) {
          add(a.submitted_by_user);
          for (const u of a.assignees ?? []) add(u);
          for (const v of a.values ?? []) if (v.field_id === fm.contributor) for (const u of v.values ?? []) add(u);
        }
        offset += list.length;
        if (!list.length || (total !== undefined && offset >= total)) break;
      }
      return [...people.values()];
    },

    async fetchIssues(projectId: string, cursor: string | null): Promise<Page<SourceIssue>> {
      const started = Date.now();
      const t = await tracker(projectId);
      const offset = cursor ? Number(cursor) : 0;
      if (!Number.isSafeInteger(offset) || offset < 0) throw new ImportSourceError("Invalid import position.");
      const { data, total } = await get<TuleapArtifact[]>(`/trackers/${t.id}/artifacts?values=all&limit=${PAGE_SIZE}&offset=${offset}&order=asc`);
      const list = Array.isArray(data) ? data : [];
      const deadline = started + PAGE_BUDGET_MS;
      // Comments need one call per artifact. If time runs out, return the artifacts done so far and continue from there next step.
      const done: (SourceComment[] | null)[] = await mapLimit(list, 6, async (a, i) => {
        if (i > 0 && Date.now() > deadline) return null;
        return comments(a.id, deadline + 5_000);
      });
      let processed = done.findIndex((c) => c === null);
      if (processed === -1) processed = list.length;
      const items = list.slice(0, processed).map((a, i) => mapArtifact(t, a, done[i] ?? []));
      const nextOffset = offset + processed;
      const more = processed < list.length || (total !== undefined ? nextOffset < total : list.length === PAGE_SIZE);
      return { items, nextCursor: more && processed > 0 ? String(nextOffset) : null };
    },

    async downloadAttachment(att: SourceAttachment): Promise<Uint8Array> {
      if (!/^\d+$/.test(att.ref)) throw new ImportSourceError("Unknown Tuleap attachment reference.");
      const chunks: Buffer[] = [];
      let offset = 0;
      let size = att.size > 0 ? att.size : undefined;
      for (let i = 0; i < Math.ceil(MAX_ATTACHMENT_BYTES / FILE_CHUNK) + 2; i++) {
        const { data, total } = await get<{ data?: string }>(`/artifact_files/${att.ref}?offset=${offset}&limit=${FILE_CHUNK}`, {
          maxBytes: Math.ceil(FILE_CHUNK * 1.4) + 4096,
          service: { ...SERVICE, notFound: `Tuleap couldn't find the file ${att.filename}.` },
        });
        if (total !== undefined) size = total;
        if (size !== undefined && size > MAX_ATTACHMENT_BYTES) throw new ImportSourceError(`${att.filename} is larger than 4 MB.`);
        const buf = Buffer.from(data?.data ?? "", "base64");
        chunks.push(buf);
        offset += buf.length;
        if (offset > MAX_ATTACHMENT_BYTES) throw new ImportSourceError(`${att.filename} is larger than 4 MB.`);
        if (!buf.length || (size !== undefined ? offset >= size : buf.length < FILE_CHUNK)) break;
      }
      const all = Buffer.concat(chunks);
      return new Uint8Array(all.buffer, all.byteOffset, all.length);
    },
  };
}
