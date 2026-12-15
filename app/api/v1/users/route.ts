import { handleApi } from "@/lib/api/auth";
import { pageParams } from "@/lib/api/pagination";
import { visibleUsers } from "@/lib/api/resources";
import { badRequest } from "@/lib/api/errors";

/**
 * GET /api/v1/users?limit=&cursor= : people the caller can see (members of the
 * caller's projects; everyone for admins). Sorted by name; the cursor is the
 * position in that list.
 */
export function GET(req: Request) {
  return handleApi(req, { scope: "read" }, async ({ user }) => {
    const url = new URL(req.url);
    const raw = url.searchParams.get("cursor");
    url.searchParams.delete("cursor");
    const { limit } = pageParams(url);
    const people = await visibleUsers(user);
    const after = raw ? people.findIndex((p) => p.id === Buffer.from(raw, "base64url").toString("utf8")) : -1;
    if (raw && after < 0) throw badRequest("The cursor is invalid. Use the next_cursor value from the previous page.");
    const start = after + 1;
    const items = people.slice(start, start + limit);
    const hasMore = start + limit < people.length;
    return {
      data: items,
      next_cursor: hasMore ? Buffer.from(items.at(-1)!.id).toString("base64url") : null,
      has_more: hasMore,
    };
  });
}
