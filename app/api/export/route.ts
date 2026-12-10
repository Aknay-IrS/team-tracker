import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildReport, renderReport, type ExportOptions } from "@/lib/export";
import { EXPORT_FORMATS, CADENCES, STATUSES, type ExportFormat } from "@/lib/constants";
import { currentPeriods, addDays } from "@/lib/periods";
import { audit } from "@/lib/audit";

const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const format = sp.get("format") as ExportFormat;
  const meta = EXPORT_FORMATS.find((f) => f.id === format);
  if (!meta) return NextResponse.json({ error: "Unknown format" }, { status: 400 });

  const { today } = currentPeriods(user.timezone);
  const list = (key: string) => (sp.get(key) ?? "").split(",").filter(Boolean);
  const projects = sp.get("projects") ?? "all";

  const options: ExportOptions = {
    format,
    projectIds: projects === "all" ? "all" : list("projects").filter((id) => UUID.test(id)),
    includePersonal: sp.get("personal") !== "0",
    cadence: list("cadence").filter((c): c is (typeof CADENCES)[number] => (CADENCES as readonly string[]).includes(c)),
    status: list("status").filter((s): s is (typeof STATUSES)[number] => (STATUSES as readonly string[]).includes(s)),
    assigneeId: sp.get("assignee") === "me" ? "me" : UUID.test(sp.get("assignee") ?? "") ? sp.get("assignee")! : undefined,
    from: isDay(sp.get("from")) ? sp.get("from")! : addDays(today, -29),
    to: isDay(sp.get("to")) ? sp.get("to")! : today,
    dataset: sp.get("dataset") === "checkins" ? "checkins" : "tasks",
  };

  const report = await buildReport(user, options);
  const { body, mime } = await renderReport(report);
  await audit(user.id, "export", undefined, `${format}: ${report.tasks.length} tasks`);

  const filename = `team-tracker-${today}${options.dataset === "checkins" && format === "csv" ? "-checkins" : ""}.${meta.ext}`;
  return new NextResponse(typeof body === "string" ? body : new Uint8Array(body), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
