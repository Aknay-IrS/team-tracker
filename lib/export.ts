import { TASK_TYPE_LABEL, remainingOf, toHours } from "./effort";
import { loggedMinutesByTask } from "./effort-data";
import { planCtx, safeDecrypt } from "./planning";
import { effectiveRelease } from "./releases";
import "server-only";
import { and, gte, inArray, lte, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { decryptOpt } from "./crypto";
import { ctx, listProjects, listTasks, type ProjectView, type TaskFilters, type TaskView } from "./data";
import type { CurrentUser } from "./auth";
import { CADENCE_LABEL, PRIORITY_LABEL, PROJECT_STATUS_LABEL, STATUS_LABEL, type ExportFormat } from "./constants";
import { periodsBetween } from "./periods";
import { appName } from "./env";
import { brandLogoForPdf, getBrand } from "./brand";

export type ExportOptions = {
  format: ExportFormat;
  projectIds: string[] | "all";
  includePersonal: boolean;
  cadence: TaskFilters["cadence"];
  status: TaskFilters["status"];
  assigneeId?: TaskFilters["assigneeId"];
  from: string; // check-in history window
  to: string;
  dataset: "tasks" | "checkins";
};

type CheckinRow = { taskId: string; task: string; project: string; cadence: string; period: string; completedAt: Date; by: string; note: string };

export type Report = {
  generatedAt: Date;
  generatedBy: string;
  options: ExportOptions;
  projects: ProjectView[];
  tasks: (TaskView & { loggedMinutes: number; periodsDone: number; periodsTotal: number; releaseName: string })[];
  checkins: CheckinRow[];
};

/* ─── Gather ──────────────────────────────────────────────────────────────── */

export async function buildReport(user: CurrentUser, o: ExportOptions): Promise<Report> {
  const allProjects = await listProjects(user, { includeArchived: true });
  const projects = o.projectIds === "all" ? allProjects : allProjects.filter((p) => o.projectIds.includes(p.id));
  const base = { cadence: o.cadence, status: o.status, assigneeId: o.assigneeId, includePaused: true };

  let tasks: TaskView[] = [];
  if (projects.length) tasks = await listTasks(user, { ...base, projectIds: projects.map((p) => p.id) });
  if (o.includePersonal) tasks = tasks.concat(await listTasks(user, { ...base, personalOnly: true }));

  const recurring = tasks.filter((t) => t.cadence !== "once");
  const rows = recurring.length
    ? await db
        .select({ c: schema.taskCheckins, by: schema.users.name })
        .from(schema.taskCheckins)
        .leftJoin(schema.users, eq(schema.taskCheckins.userId, schema.users.id))
        .where(
          and(
            inArray(
              schema.taskCheckins.taskId,
              recurring.map((t) => t.id),
            ),
            gte(schema.taskCheckins.completedAt, new Date(`${o.from}T00:00:00Z`)),
            lte(schema.taskCheckins.completedAt, new Date(`${o.to}T23:59:59Z`)),
          ),
        )
    : [];

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const checkins: CheckinRow[] = rows
    .map(({ c, by }) => {
      const t = byId.get(c.taskId)!;
      return {
        taskId: c.taskId,
        task: t.title,
        project: t.projectName ?? "Personal",
        cadence: CADENCE_LABEL[t.cadence],
        period: c.periodKey,
        completedAt: c.completedAt,
        by: by ?? "",
        note: decryptOpt(c.note, ctx.checkinNote(c.id)) ?? "",
      };
    })
    .sort((a, b) => a.completedAt.getTime() - b.completedAt.getTime());

  const doneByTask = new Map<string, number>();
  for (const c of checkins) doneByTask.set(c.taskId, (doneByTask.get(c.taskId) ?? 0) + 1);

  const logged = await loggedMinutesByTask(tasks.map((t) => t.id));
  const releaseRows = projects.length
    ? await db
        .select({ id: schema.releases.id, name: schema.releases.name })
        .from(schema.releases)
        .where(inArray(schema.releases.projectId, projects.map((p) => p.id)))
    : [];
  const releaseName = new Map(releaseRows.map((r) => [r.id, safeDecrypt(r.name, planCtx.releaseName(r.id))]));
  const releaseOf = (t: TaskView) => {
    const r = effectiveRelease(t, byId);
    return r ? (releaseName.get(r) ?? "") : "";
  };
  const enriched = tasks.map((t) => {
    if (t.cadence === "once") return { ...t, loggedMinutes: logged.get(t.id) ?? 0, periodsDone: 0, periodsTotal: 0, releaseName: releaseOf(t) };
    const created = t.createdAt.toISOString().slice(0, 10);
    const start = created > o.from ? created : o.from;
    return {
      ...t,
      loggedMinutes: logged.get(t.id) ?? 0,
      periodsDone: doneByTask.get(t.id) ?? 0,
      periodsTotal: start <= o.to ? periodsBetween(t.cadence, start, o.to).length : 0,
      releaseName: "",
    };
  });

  return { generatedAt: new Date(), generatedBy: user.name, options: o, projects, tasks: enriched, checkins };
}

/* ─── Row shaping ─────────────────────────────────────────────────────────── */

const d = (v: Date | null | undefined) => (v ? v.toISOString().slice(0, 10) : "");

const TASK_COLUMNS = [
  "Project",
  "Task",
  "Type",
  "Status",
  "Priority",
  "Assignee",
  "Due",
  "Completed",
  "Check-ins",
  "Created",
  "Notes",
  "Key",
  "Work type",
  "Story points",
  "Estimate (h)",
  "Logged (h)",
  "Remaining (h)",
  "Release",
] as const;

const hoursCell = (m: number | null) => (m === null ? "" : String(toHours(m)));

function taskRow(t: Report["tasks"][number]): string[] {
  const recurring = t.cadence !== "once";
  return [
    t.projectName ?? "Personal",
    t.title,
    CADENCE_LABEL[t.cadence],
    recurring ? (t.paused ? "Paused" : "Active") : STATUS_LABEL[t.status],
    PRIORITY_LABEL[t.priority],
    t.assigneeName ?? "",
    t.dueDate ?? "",
    d(t.completedAt),
    recurring ? `${t.periodsDone}/${t.periodsTotal}` : "",
    d(t.createdAt),
    t.notes ?? "",
    t.key,
    TASK_TYPE_LABEL[t.type],
    t.points === null ? "" : String(t.points),
    hoursCell(t.estimateMinutes),
    hoursCell(t.loggedMinutes),
    recurring ? "" : hoursCell(remainingOf(t, t.loggedMinutes)),
    t.releaseName,
  ];
}

const CHECKIN_COLUMNS = ["Project", "Task", "Type", "Period", "Completed at", "By", "Note"] as const;
const checkinRow = (c: CheckinRow) => [c.project, c.task, c.cadence, c.period, c.completedAt.toISOString(), c.by, c.note];

const PROJECT_COLUMNS = ["Project", "Status", "Tasks", "Done", "Progress", "Start", "Target", "Description"] as const;
const projectRow = (p: ProjectView) => [
  p.name,
  PROJECT_STATUS_LABEL[p.status],
  String(p.taskCount),
  String(p.doneCount),
  p.taskCount ? `${Math.round((p.doneCount / p.taskCount) * 100)}%` : "",
  p.startDate ?? "",
  p.targetDate ?? "",
  p.description ?? "",
];

/** Neutralise spreadsheet formula injection (=, +, -, @, tab, CR at the start of a cell). */
const safeCell = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

/* ─── Writers ─────────────────────────────────────────────────────────────── */

function toCsv(r: Report): string {
  const esc = (v: string) => {
    const s = safeCell(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const [head, body] =
    r.options.dataset === "checkins"
      ? [CHECKIN_COLUMNS as readonly string[], r.checkins.map(checkinRow)]
      : [TASK_COLUMNS as readonly string[], r.tasks.map(taskRow)];
  // BOM so Excel opens UTF-8 correctly.
  return "\uFEFF" + [head, ...body].map((row) => row.map(esc).join(",")).join("\r\n");
}

async function toXlsx(r: Report): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = appName();
  wb.created = r.generatedAt;

  const addSheet = (name: string, columns: readonly string[], rows: string[][], widths: number[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = columns.map((header, i) => ({ header, key: String(i), width: widths[i] ?? 16 }));
    rows.forEach((row) => ws.addRow(row.map(safeCell)));
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3B2FA6" } };
    header.alignment = { vertical: "middle" };
    header.height = 22;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
    ws.eachRow((row, i) => {
      if (i > 1 && i % 2 === 0) row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6F5FC" } };
    });
  };

  addSheet("Tasks", TASK_COLUMNS, r.tasks.map(taskRow), [22, 44, 10, 12, 10, 18, 12, 12, 10, 12, 50, 12, 12, 12, 12, 12, 14, 14]);
  addSheet("Check-ins", CHECKIN_COLUMNS, r.checkins.map(checkinRow), [22, 44, 10, 12, 24, 18, 40]);
  addSheet("Projects", PROJECT_COLUMNS, r.projects.map(projectRow), [28, 12, 8, 8, 10, 12, 12, 50]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function toPdf(r: Report): Promise<Buffer> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const brand: [number, number, number] = [59, 47, 166];

  const [workspace, logo] = await Promise.all([getBrand(), brandLogoForPdf()]);
  if (logo) doc.addImage(logo.dataUrl, "PNG", W - 40 - logo.w, 30, logo.w, logo.h);
  doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(28, 28, 36);
  doc.text(`${workspace.name} report`, 40, 52);
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(110, 110, 128);
  doc.text(
    `Generated ${r.generatedAt.toUTCString()} by ${r.generatedBy}  ·  Check-in window ${r.options.from} → ${r.options.to}`,
    40,
    70,
  );

  // Summary tiles
  const open = r.tasks.filter((t) => t.cadence === "once" && t.status !== "done").length;
  const done = r.tasks.filter((t) => t.cadence === "once" && t.status === "done").length;
  const recurring = r.tasks.filter((t) => t.cadence !== "once");
  const rate = recurring.reduce((a, t) => a + t.periodsTotal, 0)
    ? Math.round((recurring.reduce((a, t) => a + t.periodsDone, 0) / recurring.reduce((a, t) => a + t.periodsTotal, 0)) * 100)
    : 0;
  const tiles = [
    ["Projects", String(r.projects.length)],
    ["Open tasks", String(open)],
    ["Completed", String(done)],
    ["Recurring completion", `${rate}%`],
  ];
  const tileW = (W - 80 - 3 * 12) / 4;
  tiles.forEach(([label, value], i) => {
    const x = 40 + i * (tileW + 12);
    doc.setFillColor(246, 245, 252).roundedRect(x, 88, tileW, 54, 6, 6, "F");
    doc.setFontSize(9).setTextColor(110, 110, 128).text(label.toUpperCase(), x + 12, 106);
    doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(28, 28, 36).text(value, x + 12, 130);
    doc.setFont("helvetica", "normal");
  });

  const groups = new Map<string, Report["tasks"]>();
  for (const t of r.tasks) {
    const key = t.projectName ?? "Personal";
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  let y = 166;
  for (const [name, list] of groups) {
    if (y > doc.internal.pageSize.getHeight() - 100) {
      doc.addPage();
      y = 50;
    }
    doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(28, 28, 36).text(name, 40, y);
    autoTable(doc, {
      startY: y + 8,
      head: [["Task", "Type", "Status", "Priority", "Assignee", "Due", "Check-ins"]],
      body: list.map((t) => {
        const row = taskRow(t);
        return [row[1], row[2], row[3], row[4], row[5], row[6], row[8]];
      }),
      styles: { font: "helvetica", fontSize: 9, cellPadding: 5, overflow: "linebreak" },
      headStyles: { fillColor: brand, textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 248, 252] },
      columnStyles: { 0: { cellWidth: 260 } },
      margin: { left: 40, right: 40 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 28;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8).setTextColor(150, 150, 165);
    doc.text(`Page ${i} of ${pages}`, W - 40, doc.internal.pageSize.getHeight() - 20, { align: "right" });
  }
  return Buffer.from(doc.output("arraybuffer"));
}

function toJson(r: Report): string {
  return JSON.stringify(
    {
      generatedAt: r.generatedAt.toISOString(),
      generatedBy: r.generatedBy,
      window: { from: r.options.from, to: r.options.to },
      projects: r.projects.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        status: p.status,
        color: p.color,
        startDate: p.startDate,
        targetDate: p.targetDate,
        taskCount: p.taskCount,
        doneCount: p.doneCount,
      })),
      tasks: r.tasks.map((t) => ({
        id: t.id,
        key: t.key,
        project: t.projectName,
        projectId: t.projectId,
        title: t.title,
        notes: t.notes,
        cadence: t.cadence,
        status: t.cadence === "once" ? t.status : t.paused ? "paused" : "active",
        priority: t.priority,
        assignee: t.assigneeName,
        dueDate: t.dueDate,
        completedAt: t.completedAt?.toISOString() ?? null,
        createdAt: t.createdAt.toISOString(),
        checkins:
          t.cadence === "once"
            ? undefined
            : r.checkins.filter((c) => c.taskId === t.id).map((c) => ({ period: c.period, completedAt: c.completedAt.toISOString(), by: c.by, note: c.note || undefined })),
      })),
    },
    null,
    2,
  );
}

function toMarkdown(r: Report): string {
  const mdEsc = (s: string) => s.replace(/([\\`*_[\]#|<>])/g, "\\$1");
  const out = [
    `# ${appName()} report`,
    "",
    `_Generated ${r.generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC by ${mdEsc(r.generatedBy)} · check-ins ${r.options.from} → ${r.options.to}_`,
    "",
  ];
  const groups = new Map<string, Report["tasks"]>();
  for (const t of r.tasks) groups.set(t.projectName ?? "Personal", [...(groups.get(t.projectName ?? "Personal") ?? []), t]);
  for (const [name, list] of groups) {
    out.push(`## ${mdEsc(name)}`, "");
    for (const cadence of ["daily", "weekly", "once"] as const) {
      const items = list.filter((t) => t.cadence === cadence);
      if (!items.length) continue;
      out.push(`### ${cadence === "once" ? "Tasks" : CADENCE_LABEL[cadence]}`, "");
      for (const t of items) {
        const checked = cadence === "once" ? t.status === "done" : t.doneThisPeriod;
        const meta = [
          cadence === "once" ? STATUS_LABEL[t.status] : `${t.periodsDone}/${t.periodsTotal} periods`,
          PRIORITY_LABEL[t.priority],
          t.assigneeName && `@${t.assigneeName}`,
          t.dueDate && `due ${t.dueDate}`,
        ].filter(Boolean);
        out.push(`- [${checked ? "x" : " "}] ${mdEsc(t.title)} — ${meta.map((m) => mdEsc(String(m))).join(" · ")}`);
        if (t.notes) out.push(...t.notes.split("\n").map((l) => `  > ${mdEsc(l)}`));
      }
      out.push("");
    }
  }
  return out.join("\n");
}

function toIcs(r: Report): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const fold = (line: string) => line.match(/.{1,73}/g)!.join("\r\n ");
  const stamp = r.generatedAt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const ymd = (s: string) => s.replace(/-/g, "");
  const next = (s: string) => {
    const dt = new Date(`${s}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + 1);
    return dt.toISOString().slice(0, 10).replace(/-/g, "");
  };
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${esc(appName())}//Tracker//EN`, "CALSCALE:GREGORIAN", `X-WR-CALNAME:${esc(appName())}`];
  for (const t of r.tasks) {
    let start: string | null = null;
    let rrule: string | null = null;
    if (t.cadence === "once" && t.dueDate) start = t.dueDate;
    if (t.cadence !== "once" && !t.paused) {
      start = t.createdAt.toISOString().slice(0, 10);
      rrule = `RRULE:FREQ=${t.cadence === "daily" ? "DAILY" : "WEEKLY"}`;
    }
    if (!start) continue;
    const desc = [t.projectName && `Project: ${t.projectName}`, `Priority: ${PRIORITY_LABEL[t.priority]}`, t.assigneeName && `Assignee: ${t.assigneeName}`, t.notes]
      .filter(Boolean)
      .join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${t.id}@team-tracker`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(start)}`,
      `DTEND;VALUE=DATE:${next(start)}`,
      ...(rrule ? [rrule] : []),
      fold(`SUMMARY:${esc((t.status === "done" && t.cadence === "once" ? "✓ " : "") + t.title)}`),
      fold(`DESCRIPTION:${esc(desc)}`),
      ...(t.projectName ? [fold(`CATEGORIES:${esc(t.projectName)}`)] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

function toHtml(r: Report): string {
  const h = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const groups = new Map<string, Report["tasks"]>();
  for (const t of r.tasks) groups.set(t.projectName ?? "Personal", [...(groups.get(t.projectName ?? "Personal") ?? []), t]);
  const sections = [...groups]
    .map(
      ([name, list]) => `<section><h2>${h(name)}</h2><table><thead><tr>${["Task", "Type", "Status", "Priority", "Assignee", "Due", "Check-ins"]
        .map((c) => `<th>${c}</th>`)
        .join("")}</tr></thead><tbody>${list
        .map((t) => {
          const row = taskRow(t);
          return `<tr><td><strong>${h(row[1])}</strong>${t.notes ? `<div class="n">${h(t.notes)}</div>` : ""}</td><td>${h(row[2])}</td><td><span class="pill">${h(row[3])}</span></td><td>${h(row[4])}</td><td>${h(row[5])}</td><td>${h(row[6])}</td><td>${h(row[8])}</td></tr>`;
        })
        .join("")}</tbody></table></section>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(appName())} report</title>
<style>:root{color-scheme:light dark;--fg:#1c1c24;--mut:#6e6e80;--bd:#e7e7ee;--bg:#fff;--soft:#f6f5fc;--brand:#3b2fa6}@media(prefers-color-scheme:dark){:root{--fg:#ececf3;--mut:#9a9aae;--bd:#2a2a36;--bg:#121218;--soft:#1b1a26;--brand:#a59cf5}}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif}main{max-width:1080px;margin:0 auto;padding:48px 24px}h1{font-size:28px;margin:0;letter-spacing:-.02em}p.m{color:var(--mut);margin:6px 0 32px}h2{font-size:17px;margin:36px 0 12px}table{width:100%;border-collapse:collapse;border:1px solid var(--bd);border-radius:12px;overflow:hidden}th{background:var(--soft);text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut);padding:10px 12px}td{border-top:1px solid var(--bd);padding:10px 12px;vertical-align:top}.n{color:var(--mut);font-size:12.5px;white-space:pre-wrap;margin-top:4px}.pill{background:var(--soft);color:var(--brand);border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;white-space:nowrap}</style></head>
<body><main><h1>${h(appName())} report</h1><p class="m">Generated ${h(r.generatedAt.toUTCString())} by ${h(r.generatedBy)} · check-ins ${h(r.options.from)} → ${h(r.options.to)} · ${r.tasks.length} tasks across ${groups.size} group(s)</p>${sections || "<p>No tasks match these filters.</p>"}</main></body></html>`;
}

/* ─── Entry ───────────────────────────────────────────────────────────────── */

const MIME: Record<ExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  json: "application/json; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  ics: "text/calendar; charset=utf-8",
  html: "text/html; charset=utf-8",
};

export async function renderReport(r: Report): Promise<{ body: Buffer | string; mime: string }> {
  const f = r.options.format;
  const body =
    f === "csv" ? toCsv(r)
    : f === "xlsx" ? await toXlsx(r)
    : f === "pdf" ? await toPdf(r)
    : f === "json" ? toJson(r)
    : f === "md" ? toMarkdown(r)
    : f === "ics" ? toIcs(r)
    : toHtml(r);
  return { body, mime: MIME[f] };
}
