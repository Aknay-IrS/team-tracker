import { count, ilike } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db, schema } from "@/lib/db";
import { builtInKind, healthCheck, loadDbSettings, usingExternalDb } from "@/lib/db/external";
import { countRange, getUpdateSettings, loadLicenceState } from "@/lib/license";
import { loadMailConfig } from "@/lib/mail/config";
import { resolveProvider } from "@/lib/mail/transport";
import { enabledSsoProviders } from "@/lib/sso/config";
import { versionInfo } from "@/lib/version";

/**
 * Admin-only support bundle. Contains NO personal data: no names, emails, task
 * or project titles, hosts, URLs, tokens or keys. Sizes are rough ranges.
 * Everything here is safe to email to the supplier.
 */

const DATE_LIKE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

async function rows(table: typeof schema.users | typeof schema.projects | typeof schema.tasks | typeof schema.webhooks | typeof schema.apiTokens | typeof schema.chatChannels | typeof schema.pushSubscriptions) {
  const [{ n }] = await db.select({ n: count() }).from(table);
  return n;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (user.role !== "admin") return Response.json({ error: "Only admins can download diagnostics." }, { status: 403 });

  const v = versionInfo();
  const [dbSettings, licence, update, mail, sso] = await Promise.all([
    safe(loadDbSettings, null),
    safe(loadLicenceState, null),
    safe(getUpdateSettings, { enabled: false, last: null }),
    safe(() => loadMailConfig(), null),
    safe(enabledSsoProviders, []),
  ]);
  const health = dbSettings ? await safe(() => healthCheck(dbSettings.active), null) : null;
  const n = (t: Parameters<typeof rows>[0]) => safe(() => rows(t), -1);
  const [users, projects, tasks, webhooks, apiTokens, chat, push] = await Promise.all([
    n(schema.users),
    n(schema.projects),
    n(schema.tasks),
    n(schema.webhooks),
    n(schema.apiTokens),
    n(schema.chatChannels),
    n(schema.pushSubscriptions),
  ]);
  const range = (x: number) => (x < 0 ? "unknown" : countRange(x));

  // Scheduler markers ("…LastRun" settings) — dates only.
  const lastRuns = await safe(async () => {
    const found = await db
      .select({ key: schema.appSettings.key, value: schema.appSettings.value, updatedAt: schema.appSettings.updatedAt })
      .from(schema.appSettings)
      .where(ilike(schema.appSettings.key, "%lastrun%"));
    return Object.fromEntries(
      found
        .filter((r) => /^[A-Za-z0-9_.:-]{1,60}$/.test(r.key))
        .map((r) => [r.key, DATE_LIKE.test(r.value) ? r.value : r.updatedAt.toISOString()]),
    );
  }, {});

  const report = {
    kind: "team-tracker-diagnostics",
    format: 1,
    generatedAt: new Date().toISOString(),
    app: { version: v.version, buildSha: v.buildSha, buildDate: v.buildDate },
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      nodeEnv: process.env.NODE_ENV ?? null,
      vercel: !!process.env.VERCEL,
      uptimeHours: Math.round(process.uptime() / 360) / 10,
    },
    database: {
      builtIn: builtInKind(),
      external: usingExternalDb() || !!dbSettings?.active,
      externalSettingUnreadable: !!dbSettings?.activeBroken,
      reachable: health?.ok ?? null,
      serverMajorVersion: health?.serverVersion ? Number.parseInt(health.serverVersion, 10) || null : null,
      pendingMigrations: health ? health.pending.length : null,
    },
    integrations: {
      emailProvider: resolveProvider(mail),
      // Provider ids only (labels can contain a company name).
      sso: Object.fromEntries((["google", "microsoft", "oidc", "saml"] as const).map((id) => [id, sso.some((b) => b.id === id)])),
      webhooks: webhooks > 0,
      apiTokens: apiTokens > 0,
      chat: chat > 0,
      pushNotifications: push > 0,
      cronSecretSet: !!process.env.CRON_SECRET,
    },
    licence: licence
      ? {
          status: licence.status,
          id: licence.licence?.id ?? null,
          plan: licence.licence?.plan ?? null,
          seats: licence.licence?.seats ?? null,
          expiresAt: licence.licence?.expiresAt ?? null,
          daysLeft: licence.daysLeft,
          domainBound: !!licence.licence?.domains?.length,
          domainMismatch: licence.domainMismatch,
        }
      : null,
    updates: {
      checkEnabled: update.enabled,
      lastCheckedAt: update.last?.checkedAt ?? null,
      latestSeen: update.last?.latest ?? null,
      lastError: update.last?.error ?? null,
    },
    usage: { users: range(users), projects: range(projects), tasks: range(tasks) },
    scheduler: { lastRuns },
  };

  await audit(user.id, "admin.diagnostics_download");
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(report, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="team-tracker-diagnostics-${stamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
