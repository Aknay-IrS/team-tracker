import "server-only";
import { and, count, desc, eq, gt, inArray, like, ne, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { requireAdmin } from "./auth";

/** Safe, client-serializable view of a user. Never includes password hashes, codes or session ids. */
export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
  status: "active" | "disabled";
  emailVerified: boolean;
  hasPassword: boolean;
  locked: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  activeSessions: number;
  projectCount: number;
  openTaskCount: number;
};

export async function listUsersForAdmin(): Promise<AdminUserRow[]> {
  await requireAdmin();
  const now = new Date();
  const users = await db
    .select({
      id: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      role: schema.users.role,
      status: schema.users.status,
      emailVerifiedAt: schema.users.emailVerifiedAt,
      hasPassword: sql<boolean>`${schema.users.passwordHash} is not null`,
      lockedUntil: schema.users.lockedUntil,
      lastLoginAt: schema.users.lastLoginAt,
      createdAt: schema.users.createdAt,
    })
    .from(schema.users)
    .orderBy(desc(schema.users.createdAt));

  const [sessions, memberships, openTasks] = await Promise.all([
    db
      .select({ userId: schema.sessions.userId, n: count() })
      .from(schema.sessions)
      .where(gt(schema.sessions.expiresAt, now))
      .groupBy(schema.sessions.userId),
    db
      .select({ userId: schema.projectMembers.userId, n: count() })
      .from(schema.projectMembers)
      .groupBy(schema.projectMembers.userId),
    db
      .select({ userId: schema.tasks.assigneeId, n: count() })
      .from(schema.tasks)
      .where(and(eq(schema.tasks.cadence, "once"), ne(schema.tasks.status, "done")))
      .groupBy(schema.tasks.assigneeId),
  ]);
  const lookup = (rows: { userId: string | null; n: number }[]) => new Map(rows.map((r) => [r.userId, Number(r.n)]));
  const s = lookup(sessions);
  const m = lookup(memberships);
  const o = lookup(openTasks);

  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    emailVerified: Boolean(u.emailVerifiedAt),
    hasPassword: Boolean(u.hasPassword),
    locked: Boolean(u.lockedUntil && u.lockedUntil > now),
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    activeSessions: s.get(u.id) ?? 0,
    projectCount: m.get(u.id) ?? 0,
    openTaskCount: o.get(u.id) ?? 0,
  }));
}

export async function adminOverview() {
  await requireAdmin();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [[users], [active], [pending], [projects], [tasks], [checkins]] = await Promise.all([
    db.select({ n: count() }).from(schema.users),
    db.select({ n: count() }).from(schema.users).where(eq(schema.users.status, "active")),
    db.select({ n: count() }).from(schema.users).where(sql`${schema.users.emailVerifiedAt} is null`),
    db.select({ n: count() }).from(schema.projects),
    db.select({ n: count() }).from(schema.tasks),
    db.select({ n: count() }).from(schema.taskCheckins).where(gt(schema.taskCheckins.completedAt, weekAgo)),
  ]);
  return {
    users: Number(users.n),
    active: Number(active.n),
    pendingVerification: Number(pending.n),
    projects: Number(projects.n),
    tasks: Number(tasks.n),
    checkinsLast7Days: Number(checkins.n),
  };
}

/** Audit action filters are restricted to this shape (e.g. "auth.login", "admin.") to keep LIKE patterns literal. */
export const AUDIT_ACTION_RE = /^[a-z_]+(\.[a-z_]*)?$/;

export type AuditRow = {
  id: string;
  createdAt: string;
  actorName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  targetName: string | null;
  detail: string | null;
  ip: string | null;
};

export async function auditEntries(opts: { limit: number; offset: number; action?: string }) {
  await requireAdmin();
  const limit = Math.min(Math.max(1, Math.floor(opts.limit)), 200);
  const offset = Math.max(0, Math.floor(opts.offset));
  const action = opts.action && AUDIT_ACTION_RE.test(opts.action) ? opts.action : undefined;
  // Prefix match on a validated string (only [a-z_.]), so no LIKE wildcards can be injected.
  const where = action ? like(schema.auditLog.action, `${action}%`) : undefined;

  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: schema.auditLog.id,
        createdAt: schema.auditLog.createdAt,
        actorName: schema.users.name,
        action: schema.auditLog.action,
        targetType: schema.auditLog.targetType,
        targetId: schema.auditLog.targetId,
        detail: schema.auditLog.detail,
        ip: schema.auditLog.ip,
      })
      .from(schema.auditLog)
      .leftJoin(schema.users, eq(schema.auditLog.actorId, schema.users.id))
      .where(where)
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(schema.auditLog).where(where),
  ]);

  // Resolve user targets to names (project names are encrypted and not needed here).
  const userTargetIds = [
    ...new Set(rows.filter((r) => r.targetType === "user" && r.targetId).map((r) => r.targetId!)),
  ].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const targets = userTargetIds.length
    ? await db
        .select({ id: schema.users.id, name: schema.users.name })
        .from(schema.users)
        .where(inArray(schema.users.id, userTargetIds))
    : [];
  const names = new Map(targets.map((t) => [t.id, t.name]));

  const entries: AuditRow[] = rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    actorName: r.actorName,
    action: r.action,
    targetType: r.targetType,
    targetId: r.targetId,
    targetName: r.targetType === "user" && r.targetId ? (names.get(r.targetId) ?? null) : null,
    detail: r.detail,
    ip: r.ip,
  }));
  return { entries, total: Number(total.n), limit, offset };
}

/** Distinct action prefixes for the filter menu. */
export const AUDIT_FILTERS = [
  { value: "auth.", label: "Sign-ins" },
  { value: "user.", label: "Sign-ups" },
  { value: "admin.", label: "Admin actions" },
  { value: "account.", label: "Account changes" },
  { value: "project.", label: "Projects" },
  { value: "task.", label: "Tasks" },
  { value: "export", label: "Exports" },
  { value: "import.", label: "Imports" },
] as const;

/** Booleans only — never the values themselves. */
export async function environmentStatus() {
  await requireAdmin();
  return {
    database: process.env.DATABASE_URL ? ("neon" as const) : ("pglite" as const),
    email: process.env.RESEND_API_KEY ? ("resend" as const) : ("console" as const),
    encryptionKeyFromEnv: Boolean(process.env.DATA_ENCRYPTION_KEY),
    authSecretFromEnv: Boolean(process.env.AUTH_SECRET),
    production: process.env.NODE_ENV === "production",
    appUrlSet: Boolean(process.env.APP_URL),
  };
}
