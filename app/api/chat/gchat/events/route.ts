import { NextResponse } from "next/server";
import { incomingAllowed, readJsonBody, recordError } from "@/lib/chat/app-shared";
import { isGchatUsable, loadGchatConfig } from "@/lib/chat/gchat/config";
import { GchatAuthError, verifyGchatRequest } from "@/lib/chat/gchat/auth";
import { handleGchatEvent, type GchatEvent } from "@/lib/chat/gchat/incoming";

// POST /api/chat/gchat/events: the Google Chat app's HTTP endpoint. Every
// request must carry a valid Google token for our project (or endpoint URL);
// see lib/chat/gchat/auth.ts. Replies are returned synchronously.

const reply = (status: number, body: unknown) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!(await incomingAllowed("gchat"))) return reply(429, { error: "Too many requests" });
  const c = await loadGchatConfig();
  if (!isGchatUsable(c)) return reply(503, { error: "Not configured" });

  try {
    await verifyGchatRequest(req.headers.get("authorization"), c);
  } catch (err) {
    if (err instanceof GchatAuthError) {
      console.warn("[gchat] rejected incoming request:", err.message);
      return reply(401, { error: "Unauthorized" });
    }
    console.error("[gchat] could not verify incoming request:", err instanceof Error ? err.message : err);
    return reply(503, { error: "Unavailable" });
  }

  let event: GchatEvent;
  try {
    const body = await readJsonBody(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    event = body as GchatEvent;
  } catch {
    return reply(400, { error: "Bad request" });
  }

  try {
    const outcome = await handleGchatEvent(event, c);
    return reply(200, outcome.reply ?? {});
  } catch (err) {
    console.error("[gchat] could not handle event:", err instanceof Error ? err.message : err);
    await recordError("gchat", "Couldn't handle a Google Chat event (see the server log).");
    return reply(200, { text: "Sorry, something went wrong. Please try again later." });
  }
}
