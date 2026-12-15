import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt } from "../crypto";
import { ctx } from "../data";
import { appUrl } from "../env";
import { formatTaskKey } from "../key-format";
import { STATUS_LABEL } from "../constants";
import type { ActivityEvent } from "../activity";
import { anyActiveChannel, channelsFor, deliverToChannel } from "./channels";
import type { ChannelEvent } from "./constants";
import type { ChatMessage } from "./types";

/** Which channel events an activity row stands for. */
function eventsOf(a: ActivityEvent): ChannelEvent[] {
  switch (a.kind) {
    case "created":
      return ["task_created"];
    case "status": {
      const out: ChannelEvent[] = ["status_changed"];
      if (a.data.to === "done") out.push("task_done");
      if (a.data.to === "blocked") out.push("task_blocked");
      return out;
    }
    case "assignee":
      return typeof a.data.to === "string" && a.data.to ? ["task_assigned"] : [];
    case "comment":
      // Edits that only add mentions are not new comments.
      return a.data.action === "edit" || a.data.edited ? [] : ["comment_added"];
    default:
      return [];
  }
}

const statusText = (v: unknown) => (typeof v === "string" && v in STATUS_LABEL ? STATUS_LABEL[v as keyof typeof STATUS_LABEL] : null);

async function nameOf(id: string | null): Promise<string | null> {
  if (!id) return null;
  const [u] = await db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, id));
  return u?.name ?? null;
}

/**
 * Builds the channel message. Only the task key, title, project name, status,
 * people's names and a link: never notes, comment text or anything else.
 */
function messageFor(
  a: ActivityEvent,
  primary: ChannelEvent,
  t: { key: string; title: string; status: string; projectName: string; assigneeName: string | null },
  actor: string,
): ChatMessage {
  const subject = `${t.key} ${t.title}`;
  let title: string;
  switch (primary) {
    case "task_created":
      title = `${actor} created ${subject}`;
      break;
    case "task_done":
      title = `${actor} completed ${subject}`;
      break;
    case "task_blocked":
      title = `${actor} marked ${subject} as blocked`;
      break;
    case "status_changed":
      title = `${actor} moved ${subject} to ${statusText(a.data.to) ?? "a new status"}`;
      break;
    case "task_assigned":
      title = `${actor} assigned ${subject} to ${t.assigneeName ?? "someone"}`;
      break;
    default:
      title = `${actor} commented on ${subject}`;
  }
  const facts: [string, string][] = [
    ["Project", t.projectName],
    ["Status", statusText(t.status) ?? t.status],
  ];
  if (t.assigneeName) facts.push(["Assignee", t.assigneeName]);
  return { title, facts, url: `${appUrl()}/t/${encodeURIComponent(t.key)}`, linkLabel: "Open task" };
}

/** Priority when one activity matches several of a channel's events: the most specific wins. */
const PRIORITY: ChannelEvent[] = ["task_done", "task_blocked", "status_changed", "task_created", "task_assigned", "comment_added"];

/** Posts an activity to the chat channels that want it. Called after the response; never throws. */
export async function postActivityToChannels(a: ActivityEvent): Promise<void> {
  try {
    const events = eventsOf(a);
    if (!events.length || !(await anyActiveChannel())) return;
    const [row] = await db
      .select({
        title: schema.tasks.title,
        number: schema.tasks.number,
        status: schema.tasks.status,
        projectId: schema.tasks.projectId,
        assigneeId: schema.tasks.assigneeId,
        projectKey: schema.projects.key,
        projectName: schema.projects.name,
      })
      .from(schema.tasks)
      .innerJoin(schema.projects, eq(schema.tasks.projectId, schema.projects.id))
      .where(eq(schema.tasks.id, a.taskId));
    if (!row?.projectId) return; // personal tasks never go to channels
    const channels = await channelsFor(events, row.projectId);
    if (!channels.length) return;
    const t = {
      key: formatTaskKey(row.projectKey, row.number),
      title: decrypt(row.title, ctx.taskTitle(a.taskId)),
      status: row.status,
      projectName: decrypt(row.projectName, ctx.projectName(row.projectId)),
      assigneeName: await nameOf(row.assigneeId),
    };
    const actor = (await nameOf(a.actorId)) ?? "Someone";
    await Promise.all(
      channels.map((c) => {
        const primary = PRIORITY.find((e) => c.matched.includes(e)) ?? c.matched[0];
        return deliverToChannel(c, messageFor(a, primary, t, actor));
      }),
    );
  } catch (err) {
    console.error("[chat] channel fan-out failed", a.kind, err instanceof Error ? err.message : err);
  }
}
