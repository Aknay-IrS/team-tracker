import { handleApi, readJson } from "@/lib/api/auth";
import { serializeTasks } from "@/lib/api/serializers";
import { resolveTask } from "@/lib/api/resources";
import { removeTask, updateTask } from "@/lib/api/task-writes";

type Ctx = RouteContext<"/api/v1/tasks/[idOrKey]">;

/** GET /api/v1/tasks/{id or key} */
export function GET(req: Request, ctx: Ctx) {
  return handleApi(req, { scope: "read" }, async ({ user }) => {
    const task = await resolveTask(user, (await ctx.params).idOrKey);
    const [data] = await serializeTasks([task]);
    return { data };
  });
}

/** PATCH /api/v1/tasks/{id or key} : change some fields (write scope). */
export function PATCH(req: Request, ctx: Ctx) {
  return handleApi(req, { scope: "write" }, async ({ user }) => {
    const task = await resolveTask(user, (await ctx.params).idOrKey);
    const updated = await updateTask(user, task, await readJson(req));
    const [data] = await serializeTasks([updated]);
    return { data };
  });
}

/** DELETE /api/v1/tasks/{id or key} : same rule as the app (creator, project owner or admin). */
export function DELETE(req: Request, ctx: Ctx) {
  return handleApi(req, { scope: "write" }, async ({ user }) => {
    const task = await resolveTask(user, (await ctx.params).idOrKey);
    await removeTask(task);
    return null;
  });
}
