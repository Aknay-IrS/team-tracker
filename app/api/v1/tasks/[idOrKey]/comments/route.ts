import { handleApi, readJson } from "@/lib/api/auth";
import { pageParams, paginate } from "@/lib/api/pagination";
import { serializeComment } from "@/lib/api/serializers";
import { badRequest, fromActionError } from "@/lib/api/errors";
import { resolveTask } from "@/lib/api/resources";
import { addComment, listComments } from "@/app/actions/comments";

type Ctx = RouteContext<"/api/v1/tasks/[idOrKey]/comments">;

/** GET /api/v1/tasks/{id or key}/comments?limit=&cursor= : newest first. */
export function GET(req: Request, ctx: Ctx) {
  return handleApi(req, { scope: "read" }, async ({ user }) => {
    const page = pageParams(new URL(req.url));
    const task = await resolveTask(user, (await ctx.params).idOrKey);
    const res = await listComments(task.id);
    if (!res.ok) throw fromActionError(res.error);
    const p = paginate(res.comments, (c) => ({ at: c.createdAt, id: c.id }), page);
    return { data: p.items.map((c) => serializeComment(c, task.id)), next_cursor: p.next_cursor, has_more: p.has_more };
  });
}

/** POST /api/v1/tasks/{id or key}/comments  { "body": "…" } (write scope). Mentions: @[Name](userId). */
export function POST(req: Request, ctx: Ctx) {
  return handleApi(req, { scope: "write", status: 201 }, async ({ user }) => {
    const task = await resolveTask(user, (await ctx.params).idOrKey);
    const body = await readJson(req);
    const extra = Object.keys(body).filter((k) => k !== "body");
    if (extra.length) throw badRequest(`Unknown field(s): ${extra.join(", ")}.`);
    if (typeof body.body !== "string") throw badRequest("body: write the comment text as a string.");
    const res = await addComment(task.id, body.body);
    if (!res.ok) throw fromActionError(res.error);
    return { data: serializeComment(res.comment, task.id) };
  });
}
