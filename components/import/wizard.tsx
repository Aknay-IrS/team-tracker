"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CircleAlertIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  PauseIcon,
  PlayIcon,
  PlugIcon,
  Undo2Icon,
  UploadIcon,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePasswordConfirm } from "@/components/integrations/password-confirm";
import { PRIORITY_LABEL, STATUS_LABEL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import {
  createConnectedImport,
  getColumnSetup,
  getImportMappingData,
  getImportPreview,
  getImportProjects,
  getImportRun,
  pauseImport,
  resumeImport,
  runImportStep,
  saveImportColumns,
  saveImportMapping,
  setImportDuplicates,
  startImport,
  testImportConnection,
  undoImport,
  type ColumnSetup,
  type ImportOverview,
} from "@/app/actions/import";
import type { ImportCounts, ImportProgress, MappingData, PreviewResult, RunStatus, SetupProject } from "@/lib/import/engine";
import type { CsvColumnMapping, ImportMapping, SourceKind } from "@/lib/import/types";
import { uploadImportFile, type FileKind } from "./upload";
import { KIND_TITLE, Lozenge, StatusLozenge, countsLine } from "./bits";
import { UndoDialog } from "./undo-dialog";
import { Clash, columnClash, fieldClash, FieldDestination, StatusDestination, type FieldTarget } from "./destinations";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Step = "source" | "connect" | "columns" | "projects" | "map" | "preview" | "progress" | "done";
type Target = ImportMapping["projects"][string];
type Status = ImportMapping["statuses"][string];

const SOURCES: { kind: SourceKind; title: string; blurb: string; help: React.ReactNode; icon: typeof PlugIcon }[] = [
  {
    kind: "jira_cloud",
    title: "Jira Cloud",
    blurb: "Connect with an API token.",
    help: (
      <>
        Get a token at <span className="font-medium text-foreground">id.atlassian.com → Security → API tokens</span>.
      </>
    ),
    icon: PlugIcon,
  },
  {
    kind: "jira_csv",
    title: "Jira file",
    blurb: "CSV export. Works for Server and Data Center.",
    help: (
      <>
        In Jira: <span className="font-medium text-foreground">Filters → Export → CSV (all fields)</span>.
      </>
    ),
    icon: FileTextIcon,
  },
  {
    kind: "tuleap",
    title: "Tuleap",
    blurb: "Connect with an access key.",
    help: (
      <>
        In Tuleap: <span className="font-medium text-foreground">avatar → Preferences → Access keys</span>, scope REST.
      </>
    ),
    icon: PlugIcon,
  },
  {
    kind: "tuleap_csv",
    title: "Tuleap file",
    blurb: "CSV export of a tracker.",
    help: (
      <>
        Open the tracker, then <span className="font-medium text-foreground">Export</span>.
      </>
    ),
    icon: FileTextIcon,
  },
  {
    kind: "csv",
    title: "Other tools",
    blurb: "CSV or Excel. Trello, Asana, Monday, spreadsheets.",
    help: <>Export to CSV or .xlsx. You pick which column is which.</>,
    icon: FileSpreadsheetIcon,
  },
];

const COLUMN_FIELDS: { field: keyof CsvColumnMapping; label: string; required?: boolean }[] = [
  { field: "title", label: "Title", required: true },
  { field: "key", label: "ID or key" },
  { field: "description", label: "Description" },
  { field: "status", label: "Status" },
  { field: "priority", label: "Priority" },
  { field: "assigneeEmail", label: "Assignee email" },
  { field: "assigneeName", label: "Assignee name" },
  { field: "reporterEmail", label: "Reporter email" },
  { field: "dueDate", label: "Due date" },
  { field: "labels", label: "Labels / tags" },
  { field: "storyPoints", label: "Story points" },
  { field: "issueType", label: "Type (story, bug, task)" },
  { field: "estimate", label: "Estimate (hours)" },
  { field: "remaining", label: "Remaining (hours)" },
  { field: "sprint", label: "Sprint" },
  { field: "epic", label: "Epic / group (becomes a goal)" },
  { field: "parentKey", label: "Parent (becomes a checklist item)" },
  { field: "createdAt", label: "Created date" },
  { field: "project", label: "Project" },
];

const DEFAULT_OPTIONS: ImportMapping["options"] = { comments: true, attachments: true, sprints: true, epics: true, skipDone: false };
const isFileKind = (k: SourceKind | null): k is FileKind => k === "jira_csv" || k === "tuleap_csv" || k === "csv";
const NONE = "__none__";

export function ImportWizard({
  initialRunId,
  projects,
  users,
  onRunChange,
  onNew,
}: {
  initialRunId: string | null;
  projects: ImportOverview["projects"];
  users: ImportOverview["users"];
  onRunChange: (id: string | null) => void;
  onNew: () => void;
}) {
  const [step, setStep] = useState<Step>(initialRunId ? "progress" : "source");
  const [loading, setLoading] = useState(!!initialRunId);
  const [kind, setKind] = useState<SourceKind | null>(null);
  const [runId, setRunId] = useState<string | null>(initialRunId);
  const [connectedAs, setConnectedAs] = useState<string | null>(null);
  const [sourceProjects, setSourceProjects] = useState<SetupProject[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [targets, setTargets] = useState<Record<string, Target>>({});
  const [mappingData, setMappingData] = useState<MappingData | null>(null);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [people, setPeople] = useState<Record<string, string | null>>({});
  const [fields, setFields] = useState<Record<string, FieldTarget>>({});
  const [clashes, setClashes] = useState<string[] | null>(null);
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [runStatus, setRunStatus] = useState<RunStatus>("draft");
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const savedMapping = useRef<ImportMapping | null>(null);

  const go = (s: Step) => {
    setError(null);
    setStep(s);
  };

  const loadProjects = useCallback(async (id: string, saved?: { projectIds: string[]; mapping: ImportMapping | null }) => {
    const r = await getImportProjects(id);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    setSourceProjects(r.projects);
    const t: Record<string, Target> = {};
    for (const p of r.projects) t[p.id] = saved?.mapping?.projects[p.id] ?? p.suggestion;
    setTargets(t);
    setSelected(saved?.projectIds.length ? saved.projectIds : r.projects.length === 1 ? [r.projects[0].id] : []);
    return true;
  }, []);

  // Re-open an existing import (page reload, "Continue" in the list).
  useEffect(() => {
    if (!initialRunId) return;
    let cancelled = false;
    (async () => {
      const r = await getImportRun(initialRunId);
      if (cancelled) return;
      if (!r.ok) {
        setError(r.error);
        setStep("source");
        setRunId(null);
        setLoading(false);
        return;
      }
      const run = r.run;
      setKind(run.kind);
      setRunStatus(run.status);
      setProgress({ ...emptyProgress(), counts: run.summary.counts, processed: run.summary.processed, total: run.summary.total, targets: run.summary.targets });
      if (run.status === "draft" || run.status === "mapping") {
        savedMapping.current = run.mapping;
        if (run.mapping) {
          setStatuses(run.mapping.statuses);
          setPeople(run.mapping.people);
          setFields(run.mapping.fields ?? {});
          setOptions(run.mapping.options);
        }
        if (run.kind === "csv" && run.status === "draft") setStep("columns");
        else {
          await loadProjects(initialRunId, { projectIds: run.projectIds, mapping: run.mapping });
          setStep("projects");
        }
      } else if (run.status === "running" || run.status === "paused" || run.summary.undoing) {
        setStep("progress");
      } else {
        setStep("done");
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [initialRunId, loadProjects]);

  function chooseSource(k: SourceKind) {
    setKind(k);
    go("connect");
  }

  function afterConnected(id: string, account?: string) {
    setRunId(id);
    setConnectedAs(account ?? null);
    onRunChange(id);
    if (kind === "csv") {
      go("columns");
      return;
    }
    start(async () => {
      if (await loadProjects(id)) go("projects");
    });
  }

  function toMapping() {
    if (!runId) return;
    if (!selected.length) return setError("Choose at least one project.");
    start(async () => {
      const existingTargets = selected.map((id) => targets[id]).flatMap((t) => (t?.target === "existing" ? [t.projectId] : []));
      const r = await getImportMappingData(runId, selected, existingTargets);
      if (!r.ok) return setError(r.error);
      setMappingData(r.data);
      const saved = savedMapping.current;
      setStatuses(Object.fromEntries(r.data.statuses.map((s) => [s.name, saved?.statuses[s.name] ?? statuses[s.name] ?? s.suggested])));
      setPeople(
        Object.fromEntries(
          r.data.people.map((p) => [
            p.sourceId,
            saved && p.sourceId in saved.people ? saved.people[p.sourceId] : p.sourceId in people ? people[p.sourceId] : p.suggested,
          ]),
        ),
      );
      const names = new Set(r.data.columns.map((c) => c.name));
      const keep = saved?.fields ?? fields;
      setFields(Object.fromEntries(Object.entries(keep).filter(([c]) => names.has(c))));
      go("map");
    });
  }

  /** Names typed for new columns and fields that already exist: asked about once before the preview. */
  function nameClashes(): string[] {
    if (!mappingData) return [];
    const out: string[] = [];
    for (const [source, t] of Object.entries(statuses)) {
      const c = typeof t !== "string" ? columnClash(t, mappingData.existing.columns) : null;
      if (c && typeof t !== "string" && t.column !== c.name) out.push(`Board column "${t.column}" (for ${source}) already exists in ${c.projects.join(", ")}.`);
    }
    for (const [column, f] of Object.entries(fields)) {
      const msg = fieldClash(column, f, fields, mappingData.existing.fields);
      if (msg) out.push(`${column}: ${msg}`);
    }
    return out;
  }

  function toPreview(confirmed = false) {
    if (!runId) return;
    if (!confirmed) {
      const found = nameClashes();
      if (found.length) return setClashes(found);
    }
    setClashes(null);
    const mapping: ImportMapping = {
      projects: Object.fromEntries(selected.map((id) => [id, targets[id]])),
      statuses,
      people,
      options,
      fields: Object.fromEntries(Object.entries(fields).map(([c, f]) => [c, { name: f.name, kind: f.kind }])),
    };
    start(async () => {
      const saved = await saveImportMapping(runId, selected, mapping);
      if (!saved.ok) return setError(saved.error);
      savedMapping.current = mapping;
      const r = await getImportPreview(runId);
      if (!r.ok) return setError(r.error);
      setPreview(r.preview);
      go("preview");
    });
  }

  function begin(duplicates?: "skip" | "import") {
    if (!runId) return;
    start(async () => {
      if (duplicates) {
        const d = await setImportDuplicates(runId, duplicates);
        if (!d.ok) return setError(d.error);
      }
      const r = await startImport(runId);
      if (!r.ok) return setError(r.error);
      setRunStatus("running");
      setProgress({ ...emptyProgress(), total: preview?.total ?? null });
      go("progress");
    });
  }

  const steps = stepList(kind);
  const idx = steps.findIndex((s) => s.id === step);

  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{kind ? `Import from ${KIND_TITLE[kind]}` : "New import"}</CardTitle>
          {connectedAs && step !== "done" && <span className="text-xs text-muted-foreground">Connected: {connectedAs}</span>}
        </div>
        <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Steps">
          {steps.map((s, i) => (
            <li
              key={s.id}
              aria-current={i === idx ? "step" : undefined}
              className={cn("flex items-center gap-1.5", i === idx ? "font-medium text-foreground" : "text-muted-foreground")}
            >
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-full border text-[10px]",
                  i < idx && "border-primary bg-primary text-primary-foreground",
                  i === idx && "border-primary text-primary",
                )}
              >
                {i < idx ? <CheckIcon className="size-3" aria-hidden /> : i + 1}
              </span>
              {s.label}
            </li>
          ))}
        </ol>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            {step === "source" && <SourceStep onPick={chooseSource} />}
            {step === "connect" && kind && (
              <ConnectStep kind={kind} onBack={() => go("source")} onDone={afterConnected} busy={pending} />
            )}
            {step === "columns" && runId && (
              <ColumnsStep
                runId={runId}
                onDone={() =>
                  start(async () => {
                    if (await loadProjects(runId, savedMapping.current ? { projectIds: [], mapping: savedMapping.current } : undefined)) go("projects");
                  })
                }
                busy={pending}
              />
            )}
            {step === "projects" && (
              <ProjectsStep
                projects={sourceProjects}
                ourProjects={projects}
                selected={selected}
                setSelected={setSelected}
                targets={targets}
                setTargets={setTargets}
                onBack={kind === "csv" ? () => go("columns") : undefined}
                onNext={toMapping}
                busy={pending}
              />
            )}
            {step === "map" && mappingData && (
              <MapStep
                kind={kind}
                data={mappingData}
                users={users}
                statuses={statuses}
                setStatuses={setStatuses}
                people={people}
                setPeople={setPeople}
                fields={fields}
                setFields={setFields}
                options={options}
                setOptions={setOptions}
                onBack={() => go("projects")}
                onNext={() => toPreview()}
                busy={pending}
              />
            )}
            <AlertDialog open={!!clashes} onOpenChange={(o) => !o && setClashes(null)}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Some names already exist</AlertDialogTitle>
                  <AlertDialogDescription asChild>
                    <div className="space-y-2">
                      <p>Nothing new is made for these: the items go into what is already there.</p>
                      <ul className="list-disc space-y-1 pl-5">
                        {clashes?.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Change names</AlertDialogCancel>
                  <AlertDialogAction onClick={() => toPreview(true)}>Continue anyway</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            {step === "preview" && preview && (
              <PreviewStep preview={preview} onBack={() => go("map")} onStart={begin} busy={pending} />
            )}
            {step === "progress" && runId && (
              <ProgressStep
                runId={runId}
                status={runStatus}
                setStatus={setRunStatus}
                progress={progress}
                setProgress={setProgress}
                onFinished={() => {
                  go("done");
                  onRunChange(runId);
                }}
              />
            )}
            {step === "done" && runId && (
              <DoneStep
                runId={runId}
                status={runStatus}
                progress={progress}
                ourProjects={projects}
                onUndone={() => {
                  setRunStatus("undone");
                  onRunChange(runId);
                }}
                onNew={onNew}
              />
            )}
            {error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function emptyProgress(): ImportProgress {
  return {
    phase: "projects",
    projectIndex: 0,
    cursor: null,
    targets: {},
    prepared: {},
    counts: {
      projects: 0,
      tasks: 0,
      goals: 0,
      cycles: 0,
      labels: 0,
      comments: 0,
      attachments: 0,
      checklist: 0,
      dependencies: 0,
      members: 0,
      skipped: 0,
      failed: 0,
      attachmentsTooBig: 0,
    },
    processed: 0,
    total: null,
    retries: 0,
    errors: [],
  };
}

function stepList(kind: SourceKind | null) {
  const connect = isFileKind(kind) ? "Upload" : "Connect";
  const list: { id: Step; label: string }[] = [
    { id: "source", label: "Source" },
    { id: "connect", label: connect },
  ];
  if (kind === "csv") list.push({ id: "columns", label: "Columns" });
  list.push(
    { id: "projects", label: "Projects" },
    { id: "map", label: "Map" },
    { id: "preview", label: "Preview" },
    { id: "progress", label: "Import" },
    { id: "done", label: "Done" },
  );
  return list;
}

function Nav({ onBack, children }: { onBack?: () => void; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
      {onBack ? (
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeftIcon data-icon="inline-start" />
          Back
        </Button>
      ) : (
        <span />
      )}
      <div className="flex gap-2">{children}</div>
    </div>
  );
}

/* ─── 1. Source ────────────────────────────────────────────────────────── */

function SourceStep({ onPick }: { onPick: (k: SourceKind) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {SOURCES.map((s) => (
        <button
          key={s.kind}
          type="button"
          onClick={() => onPick(s.kind)}
          className="group flex flex-col items-start gap-2 rounded-lg border bg-card p-4 text-left transition-colors outline-none hover:border-primary/50 hover:bg-muted/30 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="flex items-center gap-2 text-sm font-medium">
            <s.icon className="size-4 text-muted-foreground group-hover:text-primary" aria-hidden />
            {s.title}
          </span>
          <span className="text-sm text-muted-foreground">{s.blurb}</span>
          <span className="text-xs text-muted-foreground">{s.help}</span>
        </button>
      ))}
    </div>
  );
}

/* ─── 2. Connect / upload ──────────────────────────────────────────────── */

function ConnectStep({
  kind,
  onBack,
  onDone,
  busy,
}: {
  kind: SourceKind;
  onBack: () => void;
  onDone: (runId: string, accountName?: string) => void;
  busy: boolean;
}) {
  if (isFileKind(kind)) return <UploadForm kind={kind} onBack={onBack} onDone={onDone} busy={busy} />;
  return <ConnectForm kind={kind as "jira_cloud" | "tuleap"} onBack={onBack} onDone={onDone} busy={busy} />;
}

function ConnectForm({
  kind,
  onBack,
  onDone,
  busy,
}: {
  kind: "jira_cloud" | "tuleap";
  onBack: () => void;
  onDone: (runId: string, accountName?: string) => void;
  busy: boolean;
}) {
  const [site, setSite] = useState("");
  const [email, setEmail] = useState("");
  const [secret, setSecret] = useState("");
  const [tested, setTested] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { confirm, dialog } = usePasswordConfirm();
  const jira = kind === "jira_cloud";
  const input = () =>
    jira ? { kind: "jira_cloud" as const, siteUrl: site, email, apiToken: secret } : { kind: "tuleap" as const, baseUrl: site, accessKey: secret };

  function test() {
    setError(null);
    setTested(null);
    start(async () => {
      const r = await testImportConnection(input());
      if (r.ok) setTested(r.accountName ?? "OK");
      else setError(r.error);
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    confirm({
      title: "Save the connection",
      description: `The ${jira ? "API token" : "access key"} is stored encrypted and deleted when the import ends.`,
      confirmLabel: "Continue",
      run: async (password) => {
        const r = await createConnectedImport(input(), password);
        if (!r.ok) return { ok: false, error: r.error };
        onDone(r.runId, r.accountName ?? tested ?? undefined);
        return { ok: true };
      },
    });
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <FieldGroup className="max-w-xl">
        <Field>
          <FieldLabel htmlFor="import-site">{jira ? "Jira site" : "Tuleap address"}</FieldLabel>
          <Input
            id="import-site"
            value={site}
            onChange={(e) => setSite(e.target.value)}
            placeholder={jira ? "acme.atlassian.net" : "https://tuleap.example.com"}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </Field>
        {jira && (
          <Field>
            <FieldLabel htmlFor="import-email">Your Jira email</FieldLabel>
            <Input id="import-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="import-secret">{jira ? "API token" : "Access key"}</FieldLabel>
          <Input
            id="import-secret"
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
          />
          <FieldDescription className="text-xs">
            {jira ? (
              <>Create one at id.atlassian.com → Security → API tokens. It needs read access only.</>
            ) : (
              <>In Tuleap: avatar → Preferences → Access keys. Choose the REST scope.</>
            )}
          </FieldDescription>
        </Field>
        {tested && (
          <p className="flex items-center gap-1.5 text-sm text-success">
            <CheckIcon className="size-4" aria-hidden /> Connected as {tested}
          </p>
        )}
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <Nav onBack={onBack}>
        <Button type="button" variant="outline" onClick={test} disabled={pending || !site || !secret}>
          {pending ? "Testing…" : "Test connection"}
        </Button>
        <Button type="submit" disabled={busy || pending || !site || !secret || (jira && !email)}>
          Continue
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </Nav>
      {dialog}
    </form>
  );
}

function UploadForm({
  kind,
  onBack,
  onDone,
  busy,
}: {
  kind: FileKind;
  onBack: () => void;
  onDone: (runId: string, accountName?: string) => void;
  busy: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [fraction, setFraction] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const accept = kind === "csv" ? ".csv,.txt,.xlsx" : ".csv,.txt,.xlsx";

  function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setFraction(0);
    start(async () => {
      try {
        const r = await uploadImportFile(file, kind, setFraction);
        if (!r.ok) {
          setError(r.error);
          setFraction(null);
          return;
        }
        onDone(r.runId, r.accountName);
      } catch {
        setError("The upload failed. Check your connection and try again.");
        setFraction(null);
      }
    });
  }

  return (
    <form onSubmit={upload} className="space-y-5">
      <FieldGroup className="max-w-xl">
        <Field>
          <FieldLabel htmlFor="import-file">File</FieldLabel>
          <Input id="import-file" type="file" accept={accept} onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
          <FieldDescription className="text-xs">
            {kind === "jira_csv"
              ? "In Jira: Filters → Export → CSV (all fields). Any size."
              : kind === "tuleap_csv"
                ? "In Tuleap: open the tracker, then Export. Any size."
                : "CSV of any size, or Excel (.xlsx) up to 4 MB. The first row must hold the column names."}
          </FieldDescription>
        </Field>
        {fraction !== null && (
          <div className="space-y-1.5">
            <Progress value={Math.round(fraction * 100)} aria-label="Upload progress" />
            <p className="text-xs text-muted-foreground">Uploading… {Math.round(fraction * 100)}%</p>
          </div>
        )}
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <Nav onBack={onBack}>
        <Button type="submit" disabled={!file || pending || busy}>
          <UploadIcon data-icon="inline-start" />
          {pending ? "Uploading…" : "Upload"}
        </Button>
      </Nav>
    </form>
  );
}

/* ─── Columns (generic spreadsheet) ────────────────────────────────────── */

function ColumnsStep({ runId, onDone, busy }: { runId: string; onDone: () => void; busy: boolean }) {
  const [setup, setSetup] = useState<ColumnSetup | null>(null);
  const [mapping, setMapping] = useState<CsvColumnMapping>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let cancelled = false;
    getColumnSetup(runId).then((r) => {
      if (cancelled) return;
      if (!r.ok) return setError(r.error);
      setSetup(r.setup);
      setMapping(r.setup.mapping);
    });
    return () => {
      cancelled = true;
    };
  }, [runId]);

  function save() {
    setError(null);
    start(async () => {
      const r = await saveImportColumns(runId, mapping as Record<string, string>);
      if (!r.ok) return setError(r.error);
      onDone();
    });
  }

  if (!setup) return error ? <FieldError>{error}</FieldError> : <p className="py-6 text-sm text-muted-foreground">Reading the file…</p>;
  const col = (name: string | undefined) => (name ? setup.headers.indexOf(name) : -1);
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {setup.totalRows.toLocaleString("en-US")} rows. Tell us which column holds what. We guessed from the column names.
      </p>
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {COLUMN_FIELDS.map(({ field, label, required }) => {
          const value = mapping[field] ?? NONE;
          const sample = setup.sample.map((r) => r[col(mapping[field])]).find((v) => v?.trim());
          return (
            <div key={field} className="grid gap-1">
              <label htmlFor={`col-${field}`} className="text-sm font-medium">
                {label}
                {required && <span className="text-destructive"> *</span>}
              </label>
              <Select
                value={value}
                onValueChange={(v) => setMapping((m) => ({ ...m, [field]: v === NONE ? undefined : v }))}
              >
                <SelectTrigger id={`col-${field}`} size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not in this file</SelectItem>
                  {[...new Set(setup.headers)].filter(Boolean).map((h) => (
                    <SelectItem key={h} value={h}>
                      {h}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {sample && <p className="truncate text-xs text-muted-foreground">e.g. {sample.slice(0, 80)}</p>}
            </div>
          );
        })}
      </div>
      {error && <FieldError>{error}</FieldError>}
      <Nav>
        <Button onClick={save} disabled={pending || busy || !mapping.title}>
          {pending || busy ? "Reading…" : "Continue"}
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </Nav>
    </div>
  );
}

/* ─── 3. Projects ──────────────────────────────────────────────────────── */

function ProjectsStep({
  projects,
  ourProjects,
  selected,
  setSelected,
  targets,
  setTargets,
  onBack,
  onNext,
  busy,
}: {
  projects: SetupProject[];
  ourProjects: ImportOverview["projects"];
  selected: string[];
  setSelected: (v: string[]) => void;
  targets: Record<string, Target>;
  setTargets: React.Dispatch<React.SetStateAction<Record<string, Target>>>;
  onBack?: () => void;
  onNext: () => void;
  busy: boolean;
}) {
  const toggle = (id: string, on: boolean) => setSelected(on ? [...selected, id] : selected.filter((x) => x !== id));
  if (!projects.length) {
    return (
      <div className="space-y-4">
        <p className="py-6 text-center text-sm text-muted-foreground">No projects found. Check the account can see them.</p>
        <Nav onBack={onBack} />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">Pick what to import and where it goes.</p>
      <ul className="divide-y rounded-lg border">
        {projects.map((p) => {
          const on = selected.includes(p.id);
          const t = targets[p.id] ?? p.suggestion;
          return (
            <li key={p.id} className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center">
              <label className="flex min-w-0 items-start gap-3">
                <Checkbox checked={on} onCheckedChange={(v) => toggle(p.id, v === true)} aria-label={`Import ${p.name}`} className="mt-0.5" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">
                    {p.name}
                    {p.key && <span className="ml-1.5 font-mono text-xs text-muted-foreground">{p.key}</span>}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {typeof p.issueCount === "number" ? `${p.issueCount.toLocaleString("en-US")} items` : "Items: unknown"}
                    {p.previouslyImported && " · imported before"}
                  </span>
                </span>
              </label>
              <div className={cn("flex flex-wrap items-center gap-2", !on && "pointer-events-none opacity-50")} aria-disabled={!on}>
                <Select
                  value={t.target === "new" ? "new" : t.projectId}
                  onValueChange={(v) =>
                    setTargets((all) => ({
                      ...all,
                      [p.id]:
                        v === "new"
                          ? p.suggestion.target === "new"
                            ? p.suggestion
                            : { target: "new", key: "", name: p.name.slice(0, 120) }
                          : { target: "existing", projectId: v },
                    }))
                  }
                >
                  <SelectTrigger size="sm" className="w-48" aria-label={`Destination for ${p.name}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="new">New project</SelectItem>
                    {ourProjects.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.name} ({o.key})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {t.target === "new" && (
                  <>
                    <Input
                      aria-label="New project name"
                      className="h-8 min-w-0 flex-1"
                      value={t.name}
                      maxLength={120}
                      onChange={(e) => setTargets((all) => ({ ...all, [p.id]: { ...t, name: e.target.value } }))}
                    />
                    <Input
                      aria-label="New project key"
                      className="h-8 w-20 font-mono uppercase"
                      value={t.key}
                      maxLength={6}
                      onChange={(e) =>
                        setTargets((all) => ({ ...all, [p.id]: { ...t, key: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") } }))
                      }
                    />
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Nav onBack={onBack}>
        <Button onClick={onNext} disabled={busy || !selected.length}>
          {busy ? "Loading…" : "Continue"}
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </Nav>
    </div>
  );
}

/* ─── 4. Map statuses, people, options ─────────────────────────────────── */

function MapStep({
  kind,
  data,
  users,
  statuses,
  setStatuses,
  people,
  setPeople,
  fields,
  setFields,
  options,
  setOptions,
  onBack,
  onNext,
  busy,
}: {
  kind: SourceKind | null;
  data: MappingData;
  fields: Record<string, FieldTarget>;
  setFields: React.Dispatch<React.SetStateAction<Record<string, FieldTarget>>>;
  users: ImportOverview["users"];
  statuses: Record<string, Status>;
  setStatuses: React.Dispatch<React.SetStateAction<Record<string, Status>>>;
  people: Record<string, string | null>;
  setPeople: React.Dispatch<React.SetStateAction<Record<string, string | null>>>;
  options: ImportMapping["options"];
  setOptions: React.Dispatch<React.SetStateAction<ImportMapping["options"]>>;
  onBack: () => void;
  onNext: () => void;
  busy: boolean;
}) {
  const fromFile = isFileKind(kind);
  const opts: { id: keyof ImportMapping["options"]; label: string; hidden?: boolean }[] = [
    { id: "comments", label: "Comments", hidden: kind === "tuleap_csv" || kind === "csv" },
    { id: "attachments", label: "Attachments (up to 4 MB each)", hidden: fromFile },
    { id: "sprints", label: "Sprints" },
    { id: "epics", label: "Epics as goals" },
    { id: "skipDone", label: "Skip items that are already done" },
  ];
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Statuses</h3>
        <p className="text-xs text-muted-foreground">Send each status to a status, a board column, or a new board column made for it.</p>
        {data.statuses.length === 0 ? (
          <p className="text-sm text-muted-foreground">No statuses found. Everything starts as To do.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {data.statuses.map((s) => (
              <div key={s.name} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                <span className="min-w-0 truncate text-sm">{s.name}</span>
                <StatusDestination
                  source={s.name}
                  value={statuses[s.name] ?? s.suggested}
                  onChange={(v) => setStatuses((m) => ({ ...m, [s.name]: v }))}
                  existing={data.existing.columns}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {data.columns.length > 0 && (
        <section className="space-y-2" aria-labelledby="other-cols-h">
          <h3 id="other-cols-h" className="text-sm font-medium">
            Other columns
          </h3>
          <p className="text-xs text-muted-foreground">
            Columns no built-in field takes. Put each into an existing field, or make a new one right here.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {data.columns.map((c) => (
              <FieldDestination
                key={c.name}
                column={c}
                value={fields[c.name]}
                all={fields}
                existing={data.existing.fields}
                onChange={(v) =>
                  setFields((m) => {
                    const next = { ...m };
                    if (v) next[c.name] = v;
                    else delete next[c.name];
                    return next;
                  })
                }
              />
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-medium">People</h3>
        <p className="text-xs text-muted-foreground">Matched by email where we could. Unassigned items keep the original name in their notes.</p>
        {data.people.length === 0 ? (
          <p className="text-sm text-muted-foreground">No people found.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {data.people.map((p) => (
              <div key={p.sourceId} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm">{p.name}</span>
                  {p.email && <span className="block truncate text-xs text-muted-foreground">{p.email}</span>}
                </span>
                <Select
                  value={people[p.sourceId] ?? NONE}
                  onValueChange={(v) => setPeople((m) => ({ ...m, [p.sourceId]: v === NONE ? null : v }))}
                >
                  <SelectTrigger size="sm" className="w-44" aria-label={`Team Tracker user for ${p.name}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Leave unassigned</SelectItem>
                    {users.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Include</h3>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {opts
            .filter((o) => !o.hidden)
            .map((o) => (
              <label key={o.id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={options[o.id]} onCheckedChange={(v) => setOptions((m) => ({ ...m, [o.id]: v === true }))} />
                {o.label}
              </label>
            ))}
        </div>
      </section>

      <Nav onBack={onBack}>
        <Button onClick={onNext} disabled={busy}>
          {busy ? "Checking…" : "Preview"}
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </Nav>
    </div>
  );
}

/* ─── 5. Preview ───────────────────────────────────────────────────────── */

function PreviewStep({
  preview,
  onBack,
  onStart,
  busy,
}: {
  preview: PreviewResult;
  onBack: () => void;
  onStart: (duplicates?: "skip" | "import") => void;
  busy: boolean;
}) {
  const d = preview.duplicates;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Items">{preview.total !== null ? preview.total.toLocaleString("en-US") : "Unknown"}</Stat>
        <Stat label="Projects">{preview.projects.length}</Stat>
        <Stat label="People matched">
          {preview.peopleMapped}
          {preview.peopleUnassigned ? <span className="text-muted-foreground"> · {preview.peopleUnassigned} unassigned</span> : null}
        </Stat>
      </div>
      <ul className="space-y-1 text-sm">
        {preview.projects.map((p) => (
          <li key={p.id} className="flex flex-wrap gap-1">
            <span className="font-medium">{p.name}</span>
            <span className="text-muted-foreground">→ {p.target}</span>
          </li>
        ))}
      </ul>
      <div>
        <h3 className="mb-2 text-sm font-medium">First items, as they will look</h3>
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-8 text-xs">Item</TableHead>
                <TableHead className="h-8 text-xs">Becomes</TableHead>
                <TableHead className="h-8 text-xs">Status</TableHead>
                <TableHead className="h-8 text-xs">Priority</TableHead>
                <TableHead className="h-8 text-xs">Assignee</TableHead>
                <TableHead className="h-8 text-xs">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.sample.map((it) => (
                <TableRow key={it.key}>
                  <TableCell className="max-w-72 py-1.5">
                    <span className="font-mono text-xs text-muted-foreground">{it.key}</span>
                    <span className="block truncate text-sm">{it.title}</span>
                  </TableCell>
                  <TableCell className="py-1.5 text-xs">
                    {it.alreadyImported ? (
                      <Lozenge tone="muted">Skipped (imported before)</Lozenge>
                    ) : it.becomes === "goal" ? (
                      "Goal"
                    ) : it.becomes === "checklist" ? (
                      "Checklist item"
                    ) : (
                      "Task"
                    )}
                  </TableCell>
                  <TableCell className="py-1.5 text-xs">{STATUS_LABEL[it.status]}</TableCell>
                  <TableCell className="py-1.5 text-xs">{PRIORITY_LABEL[it.priority]}</TableCell>
                  <TableCell className="max-w-44 truncate py-1.5 text-xs">{it.assignee}</TableCell>
                  <TableCell className="max-w-64 py-1.5 text-xs whitespace-normal text-muted-foreground">
                    {[
                      it.size && `Size ${it.size.toUpperCase()}`,
                      it.dueDate && `Due ${it.dueDate}`,
                      it.goal && `Goal: ${it.goal}`,
                      it.cycle && `Sprint: ${it.cycle}`,
                      it.labels.length ? `Labels: ${it.labels.join(", ")}` : null,
                      it.comments ? `${it.comments} comments` : null,
                      it.attachments ? `${it.attachments} files` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </TableCell>
                </TableRow>
              ))}
              {!preview.sample.length && (
                <TableRow>
                  <TableCell colSpan={6} className="py-4 text-center text-xs text-muted-foreground">
                    Nothing to show.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>
      {d.count > 0 && (
        <div className="space-y-2 rounded-lg border border-warning/50 bg-warning/8 p-3.5" data-testid="duplicate-warning" role="alert">
          <Clash>
            {d.partial ? "At least " : ""}
            {d.count.toLocaleString("en-US")} {d.count === 1 ? "item looks like a duplicate" : "items look like duplicates"}: the same title is
            already in the destination project, or appears more than once
            {d.partial ? ` (checked the first ${d.scanned.toLocaleString("en-US")} items)` : ""}.
          </Clash>
          <ul className="space-y-0.5 pl-5 text-xs text-muted-foreground">
            {d.examples.map((e) => (
              <li key={e.key} className="truncate">
                <span className="font-mono">{e.key}</span> {e.title} ·{" "}
                {e.reason === "exists" ? `already in ${e.project}` : "repeats in the source"}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">No one gets notifications or emails for imported items. Items imported before are skipped.</p>
      <Nav onBack={onBack}>
        {d.count > 0 ? (
          <>
            <Button variant="outline" onClick={() => onStart("skip")} disabled={busy}>
              Skip duplicates and start
            </Button>
            <Button onClick={() => onStart("import")} disabled={busy}>
              <PlayIcon data-icon="inline-start" />
              {busy ? "Starting…" : "Import anyway"}
            </Button>
          </>
        ) : (
          <Button onClick={() => onStart()} disabled={busy}>
            <PlayIcon data-icon="inline-start" />
            {busy ? "Starting…" : "Start import"}
          </Button>
        )}
      </Nav>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-3.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-medium tabular-nums">{children}</p>
    </div>
  );
}

/* ─── 6. Progress ──────────────────────────────────────────────────────── */

function ProgressStep({
  runId,
  status,
  setStatus,
  progress,
  setProgress,
  onFinished,
}: {
  runId: string;
  status: RunStatus;
  setStatus: (s: RunStatus) => void;
  progress: ImportProgress | null;
  setProgress: (p: ImportProgress) => void;
  onFinished: () => void;
}) {
  const [warning, setWarning] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** Set by Pause so the loop stops before its next call. */
  const stopRef = useRef(false);
  // Kept in a ref so a new callback from the parent doesn't restart the loop.
  const finishedRef = useRef(onFinished);
  useEffect(() => {
    finishedRef.current = onFinished;
  }, [onFinished]);

  // Exactly one loop per "running" period: each effect run has its own cancel flag.
  useEffect(() => {
    if (status !== "running") return;
    stopRef.current = false;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (cancelled || stopRef.current) return;
      const r = await runImportStep(runId).catch(() => null);
      if (cancelled || stopRef.current) return;
      if (!r || !r.ok) {
        setWarning(r && !r.ok ? r.error : "Lost the connection. Retrying…");
        timer = setTimeout(tick, 3000);
        return;
      }
      setProgress(r.progress);
      setWarning(r.warning ?? null);
      if (r.status !== "running") {
        setStatus(r.status);
        if (r.status === "done" || r.status === "failed") finishedRef.current();
        return;
      }
      timer = setTimeout(tick, r.busy || r.warning ? 2000 : 50);
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId, status, setProgress, setStatus]);

  function pause() {
    stopRef.current = true;
    start(async () => {
      await pauseImport(runId);
      setStatus("paused");
    });
  }
  function resume() {
    start(async () => {
      const r = await resumeImport(runId);
      if (!r.ok) return setWarning(r.error);
      setStatus("running");
    });
  }

  const p = progress;
  const pct = p?.total ? Math.min(100, Math.round((p.processed / Math.max(1, p.total)) * 100)) : null;
  const finalizing = p?.phase === "finalize";
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <StatusLozenge status={status} />
        <span className="text-sm text-muted-foreground">
          {status === "paused"
            ? "Paused. You can leave this page and resume later."
            : finalizing
              ? "Linking sub-tasks and dependencies…"
              : "Importing. Keep this page open; you can come back to it if you close it."}
        </span>
      </div>
      <div className="space-y-1.5">
        <Progress value={pct ?? (status === "running" ? 15 : 0)} aria-label="Import progress" className={cn(pct === null && status === "running" && "animate-pulse")} />
        <p className="text-xs text-muted-foreground tabular-nums">
          {(p?.processed ?? 0).toLocaleString("en-US")}
          {p?.total ? ` of about ${p.total.toLocaleString("en-US")}` : ""} items
          {pct !== null ? ` · ${pct}%` : ""}
        </p>
      </div>
      {p && <CountsGrid counts={p.counts} />}
      {warning && (
        <Alert>
          <CircleAlertIcon />
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      )}
      <Nav>
        {status === "running" ? (
          <Button variant="outline" onClick={pause} disabled={pending}>
            <PauseIcon data-icon="inline-start" />
            Pause
          </Button>
        ) : status === "paused" ? (
          <Button onClick={resume} disabled={pending}>
            <PlayIcon data-icon="inline-start" />
            Resume
          </Button>
        ) : null}
      </Nav>
    </div>
  );
}

function CountsGrid({ counts }: { counts: ImportCounts }) {
  const items: [string, number][] = [
    ["Tasks", counts.tasks],
    ["Goals", counts.goals],
    ["Sprints", counts.cycles],
    ["Checklist items", counts.checklist],
    ["Comments", counts.comments],
    ["Files", counts.attachments],
    ["Labels", counts.labels],
    ["Dependencies", counts.dependencies],
    ["New board columns", counts.columns ?? 0],
    ["New fields", counts.fields ?? 0],
    ["Duplicates skipped", counts.duplicates ?? 0],
    ["Skipped", counts.skipped],
    ["Failed", counts.failed],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
      {items.map(([label, n]) => (
        <div key={label} className="rounded-md border px-3 py-2">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className={cn("text-sm font-medium tabular-nums", label === "Failed" && n > 0 && "text-destructive")}>{n.toLocaleString("en-US")}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ─── 7. Done ──────────────────────────────────────────────────────────── */

function DoneStep({
  runId,
  status,
  progress,
  ourProjects,
  onUndone,
  onNew,
}: {
  runId: string;
  status: RunStatus;
  progress: ImportProgress | null;
  ourProjects: ImportOverview["projects"];
  onUndone: () => void;
  onNew: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const counts = progress?.counts;
  const targets = [...new Set(Object.values(progress?.targets ?? {}))];

  function undo() {
    start(async () => {
      for (let i = 0; i < 2000; i++) {
        const r = await undoImport(runId);
        if (!r.ok) {
          toast.error(r.error);
          break;
        }
        if (r.done) {
          toast.success(r.keptProjects ? "Import undone. Projects with other people's tasks were kept." : "Import undone.");
          onUndone();
          break;
        }
      }
      setConfirming(false);
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <StatusLozenge status={status} />
        <span className="text-sm">
          {status === "done"
            ? "Import finished."
            : status === "failed"
              ? "The import stopped after repeated errors. What was imported so far is kept."
              : status === "undone"
                ? "This import was undone."
                : ""}
        </span>
      </div>
      {counts && status !== "undone" && (
        <>
          <CountsGrid counts={counts} />
          {counts.attachmentsTooBig > 0 && (
            <p className="text-xs text-muted-foreground">{counts.attachmentsTooBig} files were over 4 MB and were left out.</p>
          )}
          {progress?.errors.length ? (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Problems ({progress.errors.length})</summary>
              <ul className="mt-1 list-disc pl-5">
                {progress.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {targets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {targets.map((id) => {
                const p = ourProjects.find((o) => o.id === id);
                return (
                  <Button key={id} variant="outline" size="sm" asChild>
                    <Link href={`/projects/${id}`}>
                      Open {p ? p.name : "project"}
                      <ArrowRightIcon data-icon="inline-end" />
                    </Link>
                  </Button>
                );
              })}
            </div>
          )}
          <p className="sr-only">{countsLine(counts, { withSkipped: true })}</p>
        </>
      )}
      <Nav>
        {(status === "done" || status === "failed") && (
          <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirming(true)} disabled={pending}>
            <Undo2Icon data-icon="inline-start" />
            Undo this import
          </Button>
        )}
        <Button variant="outline" onClick={onNew}>
          New import
        </Button>
      </Nav>
      <UndoDialog run={confirming && counts ? { counts } : null} pending={pending} onCancel={() => setConfirming(false)} onConfirm={undo} />
    </div>
  );
}
