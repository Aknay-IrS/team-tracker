import { NextResponse } from "next/server";
import { incomingAllowed, readJsonBody } from "@/lib/chat/app-shared";
import { isTeamsUsable, loadTeamsConfig } from "@/lib/chat/teams/config";
import { TeamsAuthError, verifyTeamsRequest } from "@/lib/chat/teams/auth";
import { activityTenant, handleTeamsActivity, type TeamsActivity } from "@/lib/chat/teams/incoming";

// POST /api/chat/teams/messages: the bot's messaging endpoint, called by the
// Microsoft Bot Connector service. Every request must carry a valid Bot
// Framework (or tenant) token for our app ID; see lib/chat/teams/auth.ts.

const reply = (status: number, body?: unknown) =>
  body === undefined
    ? new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } })
    : NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!(await incomingAllowed("teams"))) return reply(429, { error: "Too many requests" });
  const c = await loadTeamsConfig();
  if (!isTeamsUsable(c)) return reply(503, { error: "Not configured" });

  let activity: TeamsActivity;
  try {
    const body = await readJsonBody(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    activity = body as TeamsActivity;
  } catch {
    return reply(400, { error: "Bad request" });
  }

  try {
    await verifyTeamsRequest(req.headers.get("authorization"), activity, c);
  } catch (err) {
    if (err instanceof TeamsAuthError) {
      console.warn("[teams] rejected incoming request:", err.message);
      return reply(401, { error: "Unauthorized" });
    }
    console.error("[teams] could not verify incoming request:", err instanceof Error ? err.message : err);
    return reply(503, { error: "Unavailable" });
  }
  if (activityTenant(activity) !== c.tenantId.toLowerCase()) return reply(403, { error: "Wrong tenant" });

  const outcome = await handleTeamsActivity(activity, c);
  if (outcome.status === "wrong_tenant") return reply(403, { error: "Wrong tenant" });
  return reply(200);
}
