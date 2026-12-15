import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { GUID, loadTeamsConfig } from "@/lib/chat/teams/config";
import { buildTeamsPackage } from "@/lib/chat/teams/manifest";

// GET /api/chat/teams/manifest: the Teams app package (zip) for the saved bot.
// Admins only. Contains no secrets: just the app ID, names and icons.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (user.role !== "admin") return NextResponse.json({ error: "Admins only" }, { status: 403 });
  const c = await loadTeamsConfig({ fresh: true });
  if (!c || !GUID.test(c.appId)) return NextResponse.json({ error: "Save the bot's app ID first." }, { status: 409 });
  const zip = await buildTeamsPackage(c);
  await audit(user.id, "admin.chat_teams_package", { type: "chat", id: "teams" });
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="team-tracker-teams-app.zip"',
      "Cache-Control": "no-store",
    },
  });
}
