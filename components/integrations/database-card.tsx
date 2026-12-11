"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  ActivityIcon,
  ArrowLeftRightIcon,
  CheckIcon,
  CircleAlertIcon,
  DatabaseIcon,
  InfoIcon,
  RefreshCwIcon,
  ServerIcon,
  Trash2Icon,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  checkDatabaseHealth,
  clearDatabaseConnection,
  copyDatabaseData,
  deleteOldDatabaseCopy,
  prepareDatabase,
  runDatabaseMigrations,
  saveDatabaseConnection,
  switchBackDatabase,
  switchDatabase,
  testDatabaseConnection,
  type DbOverview,
  type TestResult,
} from "@/app/actions/integrations";
import type { DbHealth, TableCount, TlsMode } from "@/lib/db/external";
import { usePasswordConfirm, type ConfirmOutcome } from "./password-confirm";

const TLS_LABEL: Record<TlsMode, string> = {
  "verify-full": "Require TLS, verify certificate (recommended)",
  require: "Require TLS, accept self-signed certificate",
  disable: "No TLS (private network only)",
};

const BUILT_IN_LABEL: Record<DbHealth["builtIn"], string> = {
  neon: "Neon Postgres",
  pglite: "PGlite (local development)",
  postgres: "PostgreSQL (DATABASE_URL)",
};

function Lozenge({ tone, children }: { tone: "ok" | "warn" | "bad" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium",
        tone === "ok" && "bg-success/10 text-success",
        tone === "warn" && "bg-warning/15 text-foreground",
        tone === "bad" && "bg-destructive/10 text-destructive",
        tone === "muted" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function StatusItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1 rounded-lg border bg-muted/30 p-3.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  );
}

function CountsTable({ counts }: { counts: TableCount[] }) {
  const rows = counts.filter((c) => c.source || c.target);
  return (
    <div className="max-h-64 overflow-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="h-8 text-xs">Table</TableHead>
            <TableHead className="h-8 text-right text-xs">Source</TableHead>
            <TableHead className="h-8 text-right text-xs">Copied</TableHead>
            <TableHead className="h-8 w-8 text-xs">
              <span className="sr-only">Match</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c) => (
            <TableRow key={c.table}>
              <TableCell className="py-1.5 font-mono text-xs">{c.table}</TableCell>
              <TableCell className="py-1.5 text-right text-xs tabular-nums">{c.source}</TableCell>
              <TableCell className="py-1.5 text-right text-xs tabular-nums">{c.target}</TableCell>
              <TableCell className="py-1.5">
                {c.source === c.target ? (
                  <CheckIcon className="size-3.5 text-success" aria-label="Counts match" role="img" />
                ) : (
                  <CircleAlertIcon className="size-3.5 text-destructive" aria-label="Counts differ" role="img" />
                )}
              </TableCell>
            </TableRow>
          ))}
          {!rows.length && (
            <TableRow>
              <TableCell colSpan={4} className="py-3 text-center text-xs text-muted-foreground">
                No rows to copy.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

function Step({
  n,
  title,
  done,
  current,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  current: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="relative flex gap-4 pb-7 last:pb-0">
      <span aria-hidden className="absolute top-8 bottom-1 left-[13px] w-px bg-border group-last/steps:hidden" />
      <span
        className={cn(
          "relative z-10 grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums",
          done && "border-success bg-success text-white",
          !done && current && "border-primary bg-primary text-primary-foreground",
          !done && !current && "bg-card text-muted-foreground",
        )}
      >
        {done ? <CheckIcon className="size-3.5" aria-hidden /> : n}
      </span>
      <div className={cn("min-w-0 flex-1 space-y-3 pt-0.5", !done && !current && "opacity-70")}>
        <h3 className="text-sm font-semibold">
          {title}
          <span className="sr-only">{done ? " (done)" : current ? " (next step)" : ""}</span>
        </h3>
        {children}
      </div>
    </li>
  );
}

const asOutcome = (r: { ok: boolean; error?: string }): ConfirmOutcome =>
  r.ok ? { ok: true } : { ok: false, error: r.error ?? "Something went wrong." };

export function DatabaseCard({ overview }: { overview: DbOverview }) {
  const { confirm, dialog } = usePasswordConfirm();
  const [health, setHealth] = useState<DbHealth>(overview.health);
  const [checking, startCheck] = useTransition();
  const [testing, startTest] = useTransition();
  const [test, setTest] = useState<TestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [counts, setCounts] = useState<TableCount[] | null>(overview.wizard.counts ?? null);
  const [applied, setApplied] = useState<string[] | null>(overview.wizard.applied ?? null);

  // Connect form
  const [url, setUrl] = useState("");
  const [tls, setTls] = useState<TlsMode>(overview.pending?.tls ?? "verify-full");
  const [allowInsecure, setAllowInsecure] = useState(overview.pending?.tls === "disable");
  const [editing, setEditing] = useState(!overview.pending);
  const [formError, setFormError] = useState<string | null>(null);

  // Health shown is the server's latest unless the admin re-checked here.
  const shownHealth = health.checkedAt >= overview.health.checkedAt ? health : overview.health;
  const external = overview.mode === "external";
  const w = overview.wizard;

  function recheck() {
    startCheck(async () => {
      const r = await checkDatabaseHealth();
      if (r.ok) setHealth(r.health);
    });
  }

  function runTest() {
    setTestError(null);
    startTest(async () => {
      const r = await testDatabaseConnection();
      if (r.ok) {
        setTest(r);
        toast.success("Connection works");
      } else {
        setTest(null);
        setTestError(r.error);
      }
    });
  }

  function saveConnection(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!url.trim()) return setFormError("Paste a connection URL.");
    if (!/^postgres(ql)?:\/\//i.test(url.trim())) return setFormError("Only postgres:// or postgresql:// URLs are supported.");
    confirm({
      title: "Save database connection",
      description: "The URL is stored encrypted. Nothing is switched yet: you'll test, prepare and copy first.",
      confirmLabel: "Save connection",
      run: async (password) => {
        const r = await saveDatabaseConnection({ url, tls, allowInsecure, password });
        if (r.ok) {
          setUrl("");
          setEditing(false);
          setTest(null);
          setCounts(null);
          setApplied(null);
          toast.success("Connection saved", { description: r.masked });
        }
        return asOutcome(r);
      },
    });
  }

  function forget() {
    confirm({
      title: "Forget this connection?",
      description: "Removes the saved URL. The external database itself is not touched.",
      confirmLabel: "Forget connection",
      destructive: true,
      run: async (password) => {
        const r = await clearDatabaseConnection({ password });
        if (r.ok) {
          setEditing(true);
          setTest(null);
          setCounts(null);
          toast.success("Connection removed");
        }
        return asOutcome(r);
      },
    });
  }

  function prepare() {
    confirm({
      title: "Prepare the database",
      description: "Creates Team Tracker's tables by running all migrations on the target database.",
      confirmLabel: "Run migrations",
      run: async (password) => {
        const r = await prepareDatabase({ password });
        if (r.ok) {
          setApplied(r.applied);
          toast.success(r.applied.length ? `Applied ${r.applied.length} migration(s)` : "Already up to date");
        }
        return asOutcome(r);
      },
    });
  }

  function copy(overwrite = false) {
    confirm({
      title: overwrite ? "Replace the target's data?" : "Copy your data",
      description: overwrite ? (
        <p>
          The target already holds Team Tracker data. <strong>All of it will be replaced</strong> with a fresh copy of the
          built-in database.
        </p>
      ) : (
        <p>
          Copies every table to the target in one transaction, then checks the row count of each table. Data stays encrypted
          exactly as it is now.
        </p>
      ),
      confirmLabel: overwrite ? "Replace and copy" : "Copy data",
      destructive: overwrite,
      run: async (password) => {
        const r = await copyDatabaseData({ password, overwrite });
        if (r.ok) {
          setCounts(r.counts);
          toast.success("Data copied and verified");
          return { ok: true };
        }
        if (r.code === "not_empty") {
          setTimeout(() => copy(true), 0);
          return { ok: true };
        }
        return asOutcome(r);
      },
    });
  }

  function doSwitch(acceptDifferences = false) {
    confirm({
      title: acceptDifferences ? "Switch anyway?" : "Switch to your database",
      description: acceptDifferences ? (
        <p>Row counts differ from the built-in database. Changes made since the copy will not be in your database.</p>
      ) : (
        <>
          <p>All reads and writes move to your database. Other app servers follow within 30 seconds.</p>
          <p>The built-in database keeps the old data as a backup until you delete it.</p>
        </>
      ),
      confirmLabel: "Switch database",
      destructive: acceptDifferences,
      run: async (password) => {
        const r = await switchDatabase({ password, acceptDifferences });
        if (r.ok) {
          toast.success("Now using your database");
          return { ok: true };
        }
        if (r.code === "counts_differ") {
          setTimeout(() => doSwitch(true), 0);
          return { ok: true };
        }
        return asOutcome(r);
      },
    });
  }

  function switchBack() {
    const deleted = !!w.oldCopyDeletedAt;
    confirm({
      title: "Switch back to the built-in database",
      description: deleted ? (
        <p>The old copy was deleted, so your data will be copied back from your database first.</p>
      ) : (
        <p>
          Copy the data back to keep everything created since the switch. Without copying, the app returns to the old copy
          from before the switch, and you may need to sign in again.
        </p>
      ),
      options: [
        {
          id: "copyBack",
          label: "Copy data back (recommended)",
          description: "Replaces the old copy in the built-in database with your database's current data.",
          defaultChecked: true,
        },
      ],
      confirmLabel: "Switch back",
      run: async (password, opts) => {
        const r = await switchBackDatabase({ password, copyBack: deleted || opts.copyBack === true });
        if (r.ok) toast.success("Back on the built-in database");
        return asOutcome(r);
      },
    });
  }

  function deleteOldCopy() {
    confirm({
      title: "Delete the old copy?",
      description: (
        <p>
          Permanently empties every table in the built-in database except its settings. Your database is not affected. To
          switch back later you&apos;ll need to copy the data back.
        </p>
      ),
      confirmLabel: "Delete old copy",
      destructive: true,
      typeToConfirm: "DELETE",
      run: async (password) => {
        const r = await deleteOldDatabaseCopy({ password, confirm: "DELETE" });
        if (r.ok) toast.success("Old copy deleted");
        return asOutcome(r);
      },
    });
  }

  function migrateNow() {
    confirm({
      title: "Run migrations",
      description: `Applies ${shownHealth.pending.length} pending migration(s) to the ${external ? "external" : "built-in"} database.`,
      confirmLabel: "Run migrations",
      run: async (password) => {
        const r = await runDatabaseMigrations({ password });
        if (r.ok) {
          toast.success(r.applied.length ? `Applied ${r.applied.join(", ")}` : "Already up to date");
          recheck();
        }
        return asOutcome(r);
      },
    });
  }

  const tested = !!test || !!w.testOk;
  const prepared = !!w.preparedAt && (test ? test.pending.length === 0 : true);
  const copied = !!counts && counts.every((c) => c.source === c.target) && !!w.copiedAt;
  const current = !overview.pending ? 1 : !tested ? 2 : !prepared ? 3 : !copied ? 4 : 5;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
          <DatabaseIcon className="size-4 text-primary" aria-hidden />
          Database
        </CardTitle>
        <CardDescription>
          Keep your team&apos;s data in your own PostgreSQL server (data residency). Data stays encrypted with this app&apos;s key.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {overview.activeBroken && (
          <Alert variant="destructive">
            <CircleAlertIcon aria-hidden />
            <AlertTitle>The external database setting can&apos;t be read</AlertTitle>
            <AlertDescription>
              The app refuses to serve data until this is fixed, so nothing is written to the wrong database. Restore the
              original DATA_ENCRYPTION_KEY, or switch back below.
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <StatusItem label="Database">
            <p className="flex flex-wrap items-center gap-1.5 font-medium">
              {external ? "External" : "Built-in"}
              <Lozenge tone="muted">{external ? "Your PostgreSQL" : BUILT_IN_LABEL[overview.builtIn]}</Lozenge>
            </p>
            <p className="truncate text-xs text-muted-foreground" title={overview.active?.masked}>
              {external
                ? (shownHealth.host ?? "unknown host")
                : overview.builtIn === "pglite"
                  ? "./.data/pglite"
                  : "From DATABASE_URL"}
              {shownHealth.serverVersion && ` · PostgreSQL ${shownHealth.serverVersion.split(" ")[0]}`}
              {shownHealth.latencyMs !== null && ` · ${shownHealth.latencyMs} ms`}
            </p>
          </StatusItem>
          <StatusItem label="Health">
            <p className="flex items-center gap-1.5 font-medium">
              {shownHealth.ok ? <Lozenge tone="ok">Healthy</Lozenge> : <Lozenge tone="bad">Unreachable</Lozenge>}
            </p>
            <p className="text-xs break-words text-muted-foreground">
              {shownHealth.ok ? (
                <span suppressHydrationWarning>Checked {new Date(shownHealth.checkedAt).toLocaleTimeString()}</span>
              ) : (
                shownHealth.error
              )}
            </p>
          </StatusItem>
          <StatusItem label="Pending migrations">
            <p className="flex items-center gap-1.5 font-medium tabular-nums">
              {shownHealth.pending.length}
              {shownHealth.pending.length > 0 && <Lozenge tone="warn">Action needed</Lozenge>}
            </p>
            <p className="truncate text-xs text-muted-foreground" title={shownHealth.pending.join(", ")}>
              {shownHealth.pending.length ? shownHealth.pending.join(", ") : "Schema is up to date"}
            </p>
          </StatusItem>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={recheck} disabled={checking}>
            <ActivityIcon data-icon="inline-start" className={cn(checking && "animate-pulse")} />
            {checking ? "Checking…" : "Run health check"}
          </Button>
          <Button variant="outline" size="sm" onClick={migrateNow} disabled={!shownHealth.ok || shownHealth.pending.length === 0}>
            <RefreshCwIcon data-icon="inline-start" />
            Run migrations
          </Button>
        </div>

        <Separator />

        {external || overview.activeBroken ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <ServerIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium">Using your database</p>
                <p className="font-mono text-xs break-all text-muted-foreground">
                  {overview.active?.masked ?? "unreadable setting"}
                </p>
                {overview.active && <p className="text-xs text-muted-foreground">{TLS_LABEL[overview.active.tls]}</p>}
                <p className="text-xs text-muted-foreground">
                  {w.oldCopyDeletedAt
                    ? "The old copy in the built-in database has been deleted."
                    : "The built-in database still holds the data from before the switch, as a backup."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={switchBack}>
                <ArrowLeftRightIcon data-icon="inline-start" />
                Switch back
              </Button>
              {!w.oldCopyDeletedAt && overview.active && (
                <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={deleteOldCopy}>
                  <Trash2Icon data-icon="inline-start" />
                  Delete old copy
                </Button>
              )}
            </div>
          </div>
        ) : (
          <ol className="group/steps" aria-label="Connect your own PostgreSQL">
            <Step n={1} title="Connect" done={!!overview.pending && !editing} current={current === 1 || editing}>
              {overview.pending && !editing ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <code className="min-w-0 rounded-[4px] bg-muted px-1.5 py-0.5 text-xs break-all">{overview.pending.masked}</code>
                  <Lozenge tone="muted">{overview.pending.tls === "disable" ? "No TLS" : "TLS"}</Lozenge>
                  <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setEditing(true)}>
                    Change
                  </Button>
                  <Button variant="link" size="sm" className="h-auto px-0 text-muted-foreground" onClick={forget}>
                    Forget
                  </Button>
                </div>
              ) : (
                <form onSubmit={saveConnection} aria-label="Database connection">
                  <FieldGroup className="gap-4">
                    <Field>
                      <FieldLabel htmlFor="db-url">Connection URL</FieldLabel>
                      <Input
                        id="db-url"
                        type="password"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        placeholder="postgresql://user:password@db.example.com:5432/tracker"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={2000}
                        className="font-mono text-xs"
                      />
                      <FieldDescription className="text-xs">
                        PostgreSQL 13 or newer. Use an empty database and a user that can create tables in the public
                        schema. Hidden while you type; stored encrypted.
                      </FieldDescription>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="db-tls">Encryption in transit</FieldLabel>
                      <Select value={tls} onValueChange={(v) => setTls(v as TlsMode)}>
                        <SelectTrigger id="db-tls" className="w-full sm:w-96">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="verify-full">{TLS_LABEL["verify-full"]}</SelectItem>
                          <SelectItem value="require">{TLS_LABEL.require}</SelectItem>
                          {allowInsecure && <SelectItem value="disable">{TLS_LABEL.disable}</SelectItem>}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field orientation="horizontal">
                      <Checkbox
                        id="db-insecure"
                        checked={allowInsecure}
                        onCheckedChange={(v) => {
                          setAllowInsecure(v === true);
                          if (v !== true && tls === "disable") setTls("verify-full");
                        }}
                      />
                      <FieldContent>
                        <FieldLabel htmlFor="db-insecure">Allow non-TLS (private network only)</FieldLabel>
                        <FieldDescription className="text-xs">
                          Only when the database is on a private network with this app, e.g. a self-hosted install.
                        </FieldDescription>
                      </FieldContent>
                    </Field>
                    {formError && <FieldError>{formError}</FieldError>}
                    <div className="flex gap-2">
                      <Button type="submit" size="sm">
                        Save connection
                      </Button>
                      {overview.pending && (
                        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
                          Cancel
                        </Button>
                      )}
                    </div>
                  </FieldGroup>
                </form>
              )}
            </Step>

            <Step n={2} title="Test" done={tested} current={current === 2}>
              <p className="text-xs text-muted-foreground">
                Connects with short timeouts, checks the server version and that the user can create tables.
              </p>
              <Button size="sm" variant={current === 2 ? "default" : "outline"} onClick={runTest} disabled={!overview.pending || testing}>
                {testing ? "Testing…" : "Test connection"}
              </Button>
              {testError && (
                <p role="alert" className="text-sm text-destructive">
                  {testError}
                </p>
              )}
              {test && (
                <p className="text-xs text-muted-foreground" role="status">
                  PostgreSQL {test.serverVersion.split(" ")[0]} · {test.latencyMs} ms ·{" "}
                  {test.inspection.state === "empty"
                    ? "empty database"
                    : `Team Tracker database (${test.inspection.rows} rows)`}{" "}
                  · {test.pending.length ? `${test.pending.length} migration(s) to run` : "schema up to date"}
                </p>
              )}
              {!test && !testError && w.testedAt && (
                <p className="text-xs text-muted-foreground">
                  Last test {new Date(w.testedAt).toLocaleString()}: {w.testOk ? "passed" : "failed"}.
                </p>
              )}
            </Step>

            <Step n={3} title="Prepare" done={prepared} current={current === 3}>
              <p className="text-xs text-muted-foreground">Creates the tables by running every migration on your database.</p>
              <Button size="sm" variant={current === 3 ? "default" : "outline"} onClick={prepare} disabled={!overview.pending}>
                Prepare database
              </Button>
              {applied && (
                <p className="text-xs text-muted-foreground" role="status">
                  {applied.length ? (
                    <>
                      Ran: <span className="font-mono">{applied.join(", ")}</span>
                    </>
                  ) : (
                    "Already up to date."
                  )}
                </p>
              )}
            </Step>

            <Step n={4} title="Copy data" done={copied} current={current === 4}>
              <p className="text-xs text-muted-foreground">
                Copies every table in batches and verifies the row count of each. Ask your team to pause edits while you
                copy and switch.
              </p>
              <Button size="sm" variant={current === 4 ? "default" : "outline"} onClick={() => copy(false)} disabled={!overview.pending}>
                {counts ? "Copy again" : "Copy data"}
              </Button>
              {counts && <CountsTable counts={counts} />}
            </Step>

            <Step n={5} title="Switch" done={false} current={current === 5}>
              <p className="text-xs text-muted-foreground">
                Points the app at your database. The built-in database keeps the old data as a backup; you can switch back.
              </p>
              <Button size="sm" variant={current === 5 ? "default" : "outline"} onClick={() => doSwitch(false)} disabled={!copied}>
                <ArrowLeftRightIcon data-icon="inline-start" />
                Switch to your database
              </Button>
            </Step>
          </ol>
        )}

        <Alert>
          <InfoIcon aria-hidden />
          <AlertTitle>Before you start</AlertTitle>
          <AlertDescription>
            <ul className="list-disc space-y-1 pl-4">
              <li>PostgreSQL only (version 13 or newer). MySQL, SQL Server and others aren&apos;t supported.</li>
              <li>
                The database must be reachable from this app&apos;s servers: allowlist their addresses in your firewall, or use a
                self-hosted install inside your network.
              </li>
              <li>TLS is required unless you explicitly allow non-TLS for a private network.</li>
              <li>
                Switch during a quiet period: other app servers pick up the change within 30 seconds, and edits made after the
                copy aren&apos;t carried over.
              </li>
              <li>Each deploy migrates your database automatically, using the same DATA_ENCRYPTION_KEY.</li>
            </ul>
          </AlertDescription>
        </Alert>
      </CardContent>
      {dialog}
    </Card>
  );
}
