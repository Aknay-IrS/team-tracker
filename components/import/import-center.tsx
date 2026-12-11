"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { HistoryIcon, PlusIcon, Undo2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LocalTime } from "@/components/admin/local-time";
import { discardImport, undoImport, type ImportOverview } from "@/app/actions/import";
import type { RunSummary } from "@/lib/import/engine";
import { ImportWizard } from "./wizard";
import { KIND_TITLE, StatusLozenge, countsLine } from "./bits";
import { UndoDialog } from "./undo-dialog";

export function ImportCenter({ overview, initialRunId }: { overview: ImportOverview; initialRunId: string | null }) {
  const router = useRouter();
  const active = overview.runs.find((r) => r.status === "running" || r.status === "paused" || r.undoing);
  const [runId, setRunId] = useState<string | null>(initialRunId ?? active?.id ?? null);
  const [wizardKey, setWizardKey] = useState(0);
  /** The run shown in the wizard right now (it changes as the wizard creates one). */
  const [currentId, setCurrentId] = useState<string | null>(runId);

  const open = (id: string | null) => {
    setRunId(id);
    setCurrentId(id);
    setWizardKey((k) => k + 1);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("run", id);
    else url.searchParams.delete("run");
    window.history.replaceState(null, "", url);
  };

  return (
    <div className="grid max-w-5xl gap-6">
      <ImportWizard
        key={wizardKey}
        initialRunId={runId}
        projects={overview.projects}
        users={overview.users}
        onRunChange={(id) => {
          setCurrentId(id);
          const url = new URL(window.location.href);
          if (id) url.searchParams.set("run", id);
          else url.searchParams.delete("run");
          window.history.replaceState(null, "", url);
          router.refresh();
        }}
        onNew={() => open(null)}
      />
      <PastImports runs={overview.runs} projects={overview.projects} onOpen={open} currentRunId={currentId} />
    </div>
  );
}

function PastImports({
  runs,
  projects,
  onOpen,
  currentRunId,
}: {
  runs: RunSummary[];
  projects: ImportOverview["projects"];
  onOpen: (id: string | null) => void;
  currentRunId: string | null;
}) {
  const router = useRouter();
  const [undoing, setUndoing] = useState<RunSummary | null>(null);
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  function undo(run: RunSummary) {
    setBusyId(run.id);
    start(async () => {
      for (let i = 0; i < 2000; i++) {
        const r = await undoImport(run.id);
        if (!r.ok) {
          toast.error(r.error);
          break;
        }
        if (r.done) {
          toast.success(r.keptProjects ? "Import undone. Projects with other people's tasks were kept." : "Import undone.");
          break;
        }
      }
      setBusyId(null);
      setUndoing(null);
      router.refresh();
    });
  }

  function discard(run: RunSummary) {
    setBusyId(run.id);
    start(async () => {
      const r = await discardImport(run.id);
      if (!r.ok) toast.error(r.error);
      if (currentRunId === run.id) onOpen(null);
      setBusyId(null);
      router.refresh();
    });
  }

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <HistoryIcon className="size-4 text-muted-foreground" aria-hidden />
          Past imports
        </CardTitle>
        <CardDescription>Undo removes everything an import created.</CardDescription>
      </CardHeader>
      <CardContent>
        {runs.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No imports yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-9 text-xs">Source</TableHead>
                  <TableHead className="h-9 text-xs">Status</TableHead>
                  <TableHead className="h-9 text-xs">Result</TableHead>
                  <TableHead className="h-9 text-xs">Started</TableHead>
                  <TableHead className="h-9 text-right text-xs">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((run) => {
                  const into = Object.values(run.targets)
                    .map(projectName)
                    .filter(Boolean)
                    .join(", ");
                  const canUndo = (run.status === "done" || run.status === "failed" || run.status === "paused") && !run.undoing;
                  const unfinished = run.status === "draft" || run.status === "mapping";
                  return (
                    <TableRow key={run.id}>
                      <TableCell className="max-w-64 py-2">
                        <p className="truncate text-sm font-medium">{KIND_TITLE[run.kind]}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {run.label}
                          {into ? ` → ${into}` : ""}
                        </p>
                      </TableCell>
                      <TableCell className="py-2">
                        <StatusLozenge status={run.undoing ? "undoing" : run.status} />
                      </TableCell>
                      <TableCell className="py-2 text-xs text-muted-foreground">{countsLine(run.counts, { withSkipped: true }) || "—"}</TableCell>
                      <TableCell className="py-2 text-xs whitespace-nowrap text-muted-foreground">
                        <LocalTime iso={run.createdAt} />
                        {run.createdByName ? <span className="block">{run.createdByName}</span> : null}
                      </TableCell>
                      <TableCell className="py-2 text-right whitespace-nowrap">
                        <div className="flex justify-end gap-1">
                          {(unfinished || run.status === "running" || run.status === "paused" || run.undoing) && run.id !== currentRunId && (
                            <Button size="sm" variant="outline" onClick={() => onOpen(run.id)}>
                              {unfinished ? "Continue" : "Open"}
                            </Button>
                          )}
                          {(run.status === "done" || run.status === "failed") && run.id !== currentRunId && (
                            <Button size="sm" variant="ghost" onClick={() => onOpen(run.id)}>
                              Details
                            </Button>
                          )}
                          {unfinished && (
                            <Button size="sm" variant="ghost" disabled={pending && busyId === run.id} onClick={() => discard(run)}>
                              Discard
                            </Button>
                          )}
                          {(canUndo || run.undoing) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              disabled={pending && busyId === run.id}
                              onClick={() => (run.undoing ? undo(run) : setUndoing(run))}
                            >
                              <Undo2Icon data-icon="inline-start" />
                              {pending && busyId === run.id ? "Undoing…" : run.undoing ? "Finish undo" : "Undo"}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        <div className="mt-4">
          <Button variant="outline" size="sm" onClick={() => onOpen(null)}>
            <PlusIcon data-icon="inline-start" />
            New import
          </Button>
        </div>
      </CardContent>
      <UndoDialog run={undoing} pending={pending} onCancel={() => setUndoing(null)} onConfirm={() => undoing && undo(undoing)} />
    </Card>
  );
}
