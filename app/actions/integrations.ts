"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireAdmin, type CurrentUser } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { appName } from "@/lib/env";
import {
  CopyRefused,
  compareCounts,
  copyDatabase,
  countsMatch,
  deleteBootstrapData,
  describeDbError,
  healthCheck,
  inspectTarget,
  isActiveAdminIn,
  loadDbSettings,
  maskTarget,
  migrateActive,
  migrateBootstrap,
  migrateTarget,
  openBootstrap,
  openTarget,
  parseDatabaseUrl,
  pendingMigrations,
  savePendingTarget,
  setActiveTarget,
  testTarget,
  updateWizard,
  withConn,
  builtInKind,
  type DbHealth,
  type DbTarget,
  type TableCount,
  type TargetInspection,
  type TlsMode,
  type WizardState,
} from "@/lib/db/external";
import { checkHostAllowed } from "@/lib/mail/host-policy";
import { mailConfigView, resolveMailInput, saveMailConfig } from "@/lib/mail/config";
import { MailProviderError } from "@/lib/mail/errors";
import { resolveProvider, sendMailWith } from "@/lib/mail/transport";
import type { MailConfigInput, MailConfigView } from "@/lib/mail/types";

type Fail = { ok: false; error: string; code?: "not_empty" | "counts_differ" | "password" };
type Result<T extends object = object> = ({ ok: true } & T) | Fail;

const fail = (error: string, code?: Fail["code"]): Fail => ({ ok: false, error, code });
const changed = () => revalidatePath("/", "layout");
const MIN = 60_000;

/** Admin + re-entered password (Argon2id verify against the stored hash), rate-limited per admin. */
async function confirmAdmin(password: unknown): Promise<{ admin: CurrentUser } | Fail> {
  const admin = await requireAdmin();
  if (typeof password !== "string" || !password || password.length > 256) return fail("Enter your password to confirm.", "password");
  if (!(await hit("integrations-password", admin.id, 10, 15 * MIN))) {
    return fail("Too many password attempts. Wait 15 minutes and try again.", "password");
  }
  const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, admin.id));
  if (!(await verifyPassword(row?.hash ?? null, password))) {
    await audit(admin.id, "admin.integration_password_failed");
    return fail("That password isn't right.", "password");
  }
  return { admin };
}

/** One long-running database operation per instance at a time. */
const g = globalThis as unknown as { __trackerDbOpBusy?: boolean };
async function exclusive<T extends object>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
  if (g.__trackerDbOpBusy) return fail("Another database operation is still running. Wait for it to finish.");
  g.__trackerDbOpBusy = true;
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CopyRefused) return fail(err.message);
    console.error("[integrations] operation failed:", err instanceof Error ? err.message : err);
    return fail(describeDbError(err));
  } finally {
    g.__trackerDbOpBusy = false;
  }
}

// ── Database: read ────────────────────────────────────────────────────────────

export type DbOverview = {
  mode: "built-in" | "external";
  builtIn: DbHealth["builtIn"];
  active: { masked: string; tls: TlsMode } | null;
  activeBroken: boolean;
  pending: { masked: string; tls: TlsMode } | null;
  wizard: WizardState;
  health: DbHealth;
};

const view = (t: DbTarget | null) => (t ? { masked: maskTarget(t), tls: t.tls } : null);

export async function getDatabaseOverview(): Promise<DbOverview> {
  await requireAdmin();
  const s = await loadDbSettings();
  const health = s.activeBroken
    ? {
        mode: "external" as const,
        builtIn: builtInKind(),
        host: null,
        ok: false,
        serverVersion: null,
        latencyMs: null,
        pending: [],
        error: "The external database setting could not be decrypted. Was DATA_ENCRYPTION_KEY changed?",
        checkedAt: new Date().toISOString(),
      }
    : await healthCheck(s.active);
  return {
    mode: s.active || s.activeBroken ? "external" : "built-in",
    builtIn: builtInKind(),
    active: view(s.active),
    activeBroken: s.activeBroken,
    pending: view(s.pending),
    wizard: s.wizard,
    health,
  };
}

export async function checkDatabaseHealth(): Promise<Result<{ health: DbHealth }>> {
  await requireAdmin();
  const s = await loadDbSettings();
  return { ok: true, health: await healthCheck(s.active) };
}

// ── Database: wizard ──────────────────────────────────────────────────────────

export async function saveDatabaseConnection(input: {
  url: string;
  tls: TlsMode;
  allowInsecure: boolean;
  password: string;
}): Promise<Result<{ masked: string }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const tls = (["verify-full", "require", "disable"] as const).find((t) => t === input?.tls) ?? "verify-full";
  const allowInsecure = input?.allowInsecure === true;
  if (tls === "disable" && !allowInsecure) return fail("Tick “Allow non-TLS” to connect without TLS.");
  const parsed = parseDatabaseUrl(String(input?.url ?? ""), { tls, allowInsecure });
  if (!parsed.ok) return fail(parsed.error);
  const hostErr = await checkHostAllowed(parsed.target.host);
  if (hostErr) return fail(hostErr);
  const s = await loadDbSettings();
  if (s.active) return fail("Switch back to the built-in database before connecting a different one.");
  await savePendingTarget(parsed.target);
  await updateWizard(null);
  await updateWizard({ tls: parsed.target.tls, savedAt: new Date().toISOString() });
  const masked = maskTarget(parsed.target);
  await audit(auth.admin.id, "admin.integration_db_saved", { type: "database", id: parsed.target.host }, `${masked} tls=${tls}`);
  changed();
  return { ok: true, masked };
}

export async function clearDatabaseConnection(input: { password: string }): Promise<Result> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const s = await loadDbSettings();
  if (s.active) return fail("This database is in use. Switch back first.");
  await savePendingTarget(null);
  await updateWizard(null);
  await audit(auth.admin.id, "admin.integration_db_cleared");
  changed();
  return { ok: true };
}

export type TestResult = {
  serverVersion: string;
  latencyMs: number;
  inspection: TargetInspection;
  pending: string[];
};

export async function testDatabaseConnection(): Promise<Result<TestResult>> {
  const admin = await requireAdmin();
  if (!(await hit("integrations-db-test", admin.id, 30, 15 * MIN))) return fail("Too many tests. Wait a few minutes.");
  const s = await loadDbSettings();
  const t = s.active ?? s.pending;
  if (!t) return fail("Save a connection URL first.");
  const r = await testTarget(t);
  await updateWizard({ testedAt: new Date().toISOString(), testOk: r.ok, serverVersion: r.ok ? r.serverVersion : undefined });
  await audit(admin.id, "admin.integration_db_tested", { type: "database", id: t.host }, r.ok ? `ok ${r.serverVersion}` : r.error);
  if (!r.ok) return fail(r.error);
  if (r.inspection.state === "other") {
    return fail("That database already has other tables in its public schema. Use an empty database (or one created by Team Tracker).");
  }
  return { ok: true, serverVersion: r.serverVersion, latencyMs: r.latencyMs, inspection: r.inspection, pending: r.pending };
}

export async function prepareDatabase(input: { password: string }): Promise<Result<{ applied: string[] }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  return exclusive(async () => {
    const s = await loadDbSettings();
    const t = s.active ?? s.pending;
    if (!t) return fail("Save a connection URL first.");
    const hostErr = await checkHostAllowed(t.host);
    if (hostErr) return fail(hostErr);
    const inspection = await withConn(() => openTarget(t), inspectTarget);
    if (inspection.state === "other") return fail("That database has other tables in its public schema; refusing to touch it.");
    const applied = await migrateTarget(t);
    await updateWizard({ preparedAt: new Date().toISOString(), applied });
    await audit(auth.admin.id, "admin.integration_db_prepared", { type: "database", id: t.host }, applied.join(", ") || "up to date");
    changed();
    return { ok: true, applied };
  });
}

export async function copyDatabaseData(input: { password: string; overwrite: boolean }): Promise<Result<{ counts: TableCount[] }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  return exclusive(async () => {
    const s = await loadDbSettings();
    if (s.active) return fail("You're already using the external database.");
    const t = s.pending;
    if (!t) return fail("Save a connection URL first.");
    const hostErr = await checkHostAllowed(t.host);
    if (hostErr) return fail(hostErr);

    const source = await openBootstrap();
    try {
      const target = await openTarget(t);
      try {
        if ((await pendingMigrations(source)).length) return fail("The built-in database has pending migrations. Run migrations first.");
        if ((await pendingMigrations(target)).length) return fail("Prepare the target first (it has pending migrations).");
        const inspection = await inspectTarget(target);
        if (inspection.state === "other") return fail("That database has other tables in its public schema; refusing to copy into it.");
        if (inspection.rows > 0 && input?.overwrite !== true) {
          return fail(
            `This is already a Team Tracker database with ${inspection.rows} rows. Confirm to replace its data with a fresh copy.`,
            "not_empty",
          );
        }
        const counts = await copyDatabase(source, target, { overwrite: input?.overwrite === true });
        const ok = countsMatch(counts);
        await updateWizard({ copiedAt: new Date().toISOString(), counts });
        await audit(
          auth.admin.id,
          "admin.integration_db_copied",
          { type: "database", id: t.host },
          `${counts.reduce((a, c) => a + c.target, 0)} rows, ${ok ? "verified" : "COUNT MISMATCH"}${input?.overwrite ? ", replaced existing data" : ""}`,
        );
        changed();
        if (!ok) return fail("Copied, but some row counts differ (someone may have been editing). Copy again before switching.");
        return { ok: true, counts };
      } finally {
        await target.close();
      }
    } finally {
      await source.close();
    }
  });
}

export async function switchDatabase(input: { password: string; acceptDifferences?: boolean }): Promise<Result<{ counts: TableCount[] }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  return exclusive(async () => {
    const s = await loadDbSettings();
    if (s.active) return fail("You're already using the external database.");
    const t = s.pending;
    if (!t) return fail("Save a connection URL first.");
    const test = await testTarget(t);
    if (!test.ok) return fail(test.error);
    if (test.pending.length) return fail("Prepare the target first (it has pending migrations).");

    const counts = await withConn(openBootstrap, (source) =>
      withConn(
        () => openTarget(t),
        async (target) => {
          if (!(await isActiveAdminIn(target, auth.admin.id))) {
            throw new CopyRefused("Your admin account isn't in the target database yet. Copy the data first.");
          }
          return compareCounts(source, target);
        },
      ),
    );
    if (!countsMatch(counts) && input?.acceptDifferences !== true) {
      return fail(
        "Row counts differ from the built-in database (data changed since the copy). Copy again, or confirm to switch anyway.",
        "counts_differ",
      );
    }
    const version = await setActiveTarget(t);
    await updateWizard({ switchedAt: new Date().toISOString(), switchedBackAt: undefined, counts });
    // `db` now points at the external database, so this lands there.
    await audit(auth.admin.id, "admin.integration_db_switched", { type: "database", id: t.host }, `${maskTarget(t)} (config v${version})`);
    changed();
    return { ok: true, counts };
  });
}

export async function switchBackDatabase(input: { password: string; copyBack: boolean }): Promise<Result<{ counts?: TableCount[] }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  return exclusive(async () => {
    const s = await loadDbSettings();
    if (!s.active && !s.activeBroken) return fail("You're already using the built-in database.");
    const copyBack = input?.copyBack === true;
    if (!copyBack && s.wizard.oldCopyDeletedAt) {
      return fail("The old copy in the built-in database was deleted. Switch back with “Copy data back” turned on.");
    }
    let counts: TableCount[] | undefined;
    if (copyBack) {
      if (!s.active) return fail("The external database can't be read, so its data can't be copied back.");
      const ext = s.active;
      await migrateBootstrap();
      counts = await withConn(
        () => openTarget(ext),
        (source) => withConn(openBootstrap, (target) => copyDatabase(source, target, { overwrite: true })),
      );
      if (!countsMatch(counts)) return fail("Copying back didn't verify (row counts differ). Still using the external database; try again.");
    } else {
      const present = await withConn(openBootstrap, (c) => isActiveAdminIn(c, auth.admin.id));
      if (!present) return fail("Your admin account isn't in the built-in database's old copy. Turn on “Copy data back”.");
    }
    const from = s.active ? maskTarget(s.active) : "unreadable external database";
    const version = await setActiveTarget(null);
    await updateWizard({
      switchedBackAt: new Date().toISOString(),
      switchedAt: undefined,
      oldCopyDeletedAt: copyBack ? undefined : s.wizard.oldCopyDeletedAt,
    });
    await audit(
      auth.admin.id,
      "admin.integration_db_switched_back",
      { type: "database", id: s.active?.host ?? "external" },
      `${from}, ${copyBack ? "data copied back" : "using the old copy"} (config v${version})`,
    );
    changed();
    return { ok: true, counts };
  });
}

export async function deleteOldDatabaseCopy(input: { password: string; confirm: string }): Promise<Result<{ tables: number }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  if (input?.confirm !== "DELETE") return fail("Type DELETE to confirm.");
  return exclusive(async () => {
    const s = await loadDbSettings();
    if (!s.active) return fail("The built-in database is in use; there's no old copy to delete.");
    const tables = await deleteBootstrapData();
    await updateWizard({ oldCopyDeletedAt: new Date().toISOString() });
    await audit(auth.admin.id, "admin.integration_db_old_copy_deleted", { type: "database", id: "built-in" }, `${tables} tables emptied`);
    changed();
    return { ok: true, tables };
  });
}

export async function runDatabaseMigrations(input: { password: string }): Promise<Result<{ applied: string[] }>> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  return exclusive(async () => {
    const s = await loadDbSettings();
    const applied = await migrateActive(s.active);
    await audit(
      auth.admin.id,
      "admin.integration_db_migrated",
      { type: "database", id: s.active?.host ?? "built-in" },
      applied.join(", ") || "up to date",
    );
    changed();
    return { ok: true, applied };
  });
}

// ── Email ─────────────────────────────────────────────────────────────────────

export async function getMailSettings(): Promise<MailConfigView> {
  await requireAdmin();
  return mailConfigView();
}

export async function saveMailSettings(input: { config: MailConfigInput; password: string }): Promise<Result> {
  const auth = await confirmAdmin(input?.password);
  if ("ok" in auth) return auth;
  const r = await resolveMailInput(input?.config);
  if (!r.ok) return fail(r.error);
  if (r.config.provider === "smtp" && r.config.smtp) {
    const hostErr = await checkHostAllowed(r.config.smtp.host);
    if (hostErr) return fail(hostErr);
  }
  await saveMailConfig(r.config);
  const c = r.config;
  const detail =
    c.provider === "graph"
      ? `Microsoft 365 sender=${c.graph?.sender} tenant=${c.graph?.tenantId}`
      : c.provider === "smtp"
        ? `SMTP ${c.smtp?.host}:${c.smtp?.port} ${c.smtp?.security} from=${c.smtp?.from}`
        : "default (environment)";
  await audit(auth.admin.id, "admin.integration_mail_saved", { type: "mail", id: c.provider }, detail);
  changed();
  return { ok: true };
}

/** Sends a test email to the signed-in admin using the form's values (blank secrets use the saved ones). */
export async function sendTestEmail(input: { config: MailConfigInput }): Promise<Result<{ provider: string; to: string }>> {
  const admin = await requireAdmin();
  if (!(await hit("integrations-mail-test", admin.id, 10, 60 * MIN))) return fail("Too many test emails. Wait a while and try again.");
  const r = await resolveMailInput(input?.config);
  if (!r.ok) return fail(r.error);
  if (r.config.provider === "smtp" && r.config.smtp) {
    const hostErr = await checkHostAllowed(r.config.smtp.host);
    if (hostErr) return fail(hostErr);
  }
  const provider = resolveProvider(r.config);
  const brand = appName();
  try {
    await sendMailWith(r.config, {
      to: admin.email,
      subject: `${brand}: test email`,
      text: `This is a test email from ${brand}. Your email settings work.`,
      html: `<p>This is a test email from <strong>${brand.replace(/[<>&"']/g, "")}</strong>. Your email settings work.</p>`, // brand is env-controlled
    });
  } catch (err) {
    const message = err instanceof MailProviderError ? err.message : "Sending failed for an unknown reason.";
    if (!(err instanceof MailProviderError)) console.error("[integrations] test email failed:", err);
    await audit(admin.id, "admin.integration_mail_test", { type: "mail", id: provider }, `failed: ${message}`);
    return fail(message);
  }
  await audit(admin.id, "admin.integration_mail_test", { type: "mail", id: provider }, "sent");
  return { ok: true, provider, to: admin.email };
}
