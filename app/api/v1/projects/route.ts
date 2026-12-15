import { handleApi } from "@/lib/api/auth";
import { pageParams, paginate } from "@/lib/api/pagination";
import { serializeProject } from "@/lib/api/serializers";
import { badRequest } from "@/lib/api/errors";
import { listProjects } from "@/lib/data";

const STATUSES = ["active", "on_hold", "completed", "archived"];

/** GET /api/v1/projects?status=&limit=&cursor= : projects the caller can see (archived included). */
export function GET(req: Request) {
  return handleApi(req, { scope: "read" }, async ({ user }) => {
    const url = new URL(req.url);
    const page = pageParams(url);
    const status = url.searchParams.get("status")?.split(",").filter(Boolean) ?? [];
    if (status.some((s) => !STATUSES.includes(s))) throw badRequest(`status must be one of: ${STATUSES.join(", ")}.`);
    const all = await listProjects(user, { includeArchived: true });
    const filtered = status.length ? all.filter((p) => status.includes(p.status)) : all;
    const res = paginate(filtered, (p) => ({ at: p.createdAt, id: p.id }), page);
    return { data: res.items.map(serializeProject), next_cursor: res.next_cursor, has_more: res.has_more };
  });
}
