import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon, ScrollTextIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AuditFilter } from "@/components/admin/audit-filter";
import { LocalTime } from "@/components/admin/local-time";
import { requireAdmin } from "@/lib/auth";
import { AUDIT_FILTERS, auditEntries } from "@/lib/admin-data";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Audit log" };

const PAGE_SIZE = 50;
const ALLOWED_ACTIONS = new Set<string>(AUDIT_FILTERS.map((f) => f.value));

export default function AuditPage(props: PageProps<"/admin/audit">) {
  return (
    <>
      <PageHeader
        title="Audit log"
        description="A record of sign-ins, account changes, admin actions and exports."
      />
      <Suspense fallback={<Skeleton className="h-[32rem] rounded-xl" />}>
        <AuditContent searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function tone(action: string) {
  if (action.startsWith("auth.failed") || action.startsWith("auth.locked") || action.includes("delete")) {
    return "border-destructive/40 text-destructive";
  }
  if (action.startsWith("admin.")) return "border-primary/40 text-primary";
  return "";
}

async function AuditContent({ searchParams }: { searchParams: PageProps<"/admin/audit">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const rawAction = first(sp.action);
  const action = rawAction && ALLOWED_ACTIONS.has(rawAction) ? rawAction : undefined;
  const rawPage = Number.parseInt(first(sp.page) ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 10_000) : 1;

  const { entries, total } = await auditEntries({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, action });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (p: number) => {
    const q = new URLSearchParams();
    if (action) q.set("action", action);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `/admin/audit?${s}` : "/admin/audit";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AuditFilter value={action ?? "all"} options={AUDIT_FILTERS.map((f) => ({ value: f.value, label: f.label }))} />
        <p className="text-sm text-muted-foreground tabular-nums">
          {total.toLocaleString("en-US")} event{total === 1 ? "" : "s"}
        </p>
      </div>

      {entries.length === 0 ? (
        <EmptyState icon={ScrollTextIcon} title="No events yet" description="Activity will appear here as your team works." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">When</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Action</TableHead>
                <TableHead className="hidden md:table-cell">Target</TableHead>
                <TableHead className="hidden lg:table-cell">Detail</TableHead>
                <TableHead className="hidden pr-4 sm:table-cell">IP</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="pl-4 text-sm whitespace-nowrap text-muted-foreground">
                    <LocalTime iso={e.createdAt} />
                  </TableCell>
                  <TableCell className="text-sm">{e.actorName ?? <span className="text-muted-foreground">System</span>}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("font-mono text-[11px]", tone(e.action))}>
                      {e.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden max-w-48 truncate text-sm md:table-cell">
                    {e.targetName ?? (e.targetType ? <span className="text-muted-foreground">{e.targetType}</span> : "—")}
                  </TableCell>
                  <TableCell className="hidden max-w-72 truncate text-xs text-muted-foreground lg:table-cell" title={e.detail ?? undefined}>
                    {e.detail ?? "—"}
                  </TableCell>
                  <TableCell className="hidden pr-4 font-mono text-xs text-muted-foreground sm:table-cell">{e.ip ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {pages > 1 && (
        <nav className="flex items-center justify-between" aria-label="Pagination">
          <p className="text-sm text-muted-foreground tabular-nums">
            Page {Math.min(page, pages)} of {pages}
          </p>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={href(page - 1)}>
                  <ChevronLeftIcon data-icon="inline-start" /> Newer
                </Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>
                <ChevronLeftIcon data-icon="inline-start" /> Newer
              </Button>
            )}
            {page < pages ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={href(page + 1)}>
                  Older <ChevronRightIcon data-icon="inline-end" />
                </Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>
                Older <ChevronRightIcon data-icon="inline-end" />
              </Button>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
