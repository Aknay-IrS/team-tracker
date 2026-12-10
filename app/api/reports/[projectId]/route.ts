import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildWeeklyReport, renderWeeklyReportPdf } from "@/lib/reports";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET /api/reports/<projectId>?week=YYYY-MM-DD → weekly report PDF (attachment). */
export async function GET(req: NextRequest, { params }: RouteContext<"/api/reports/[projectId]">) {
  const noStore = { "Cache-Control": "private, no-store" };
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401, headers: noStore });

  const { projectId } = await params;
  if (!UUID.test(projectId)) return NextResponse.json({ error: "Not found" }, { status: 404, headers: noStore });

  // buildWeeklyReport re-checks project access and validates the week.
  const report = await buildWeeklyReport(user, projectId, req.nextUrl.searchParams.get("week"));
  if (!report) return NextResponse.json({ error: "Not found" }, { status: 404, headers: noStore });

  const pdf = await renderWeeklyReportPdf(report);
  const filename = `report-${report.project.key.toLowerCase()}-${report.week.from}.pdf`;
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      ...noStore,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
