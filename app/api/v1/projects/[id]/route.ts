import { handleApi } from "@/lib/api/auth";
import { serializeProject } from "@/lib/api/serializers";
import { notFound } from "@/lib/api/errors";
import { resolveProject } from "@/lib/api/resources";

/** GET /api/v1/projects/{id or key} */
export function GET(req: Request, ctx: RouteContext<"/api/v1/projects/[id]">) {
  return handleApi(req, { scope: "read" }, async ({ user }) => {
    const { id } = await ctx.params;
    const project = await resolveProject(user, id);
    if (!project) throw notFound("Project");
    return { data: serializeProject(project) };
  });
}
