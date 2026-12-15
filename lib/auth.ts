import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { readSession } from "./session";
import { syncDbConfig } from "./db/external";
import { apiActor } from "./api/context";
import type { Role } from "./db/schema";

export type CurrentUser = {
  id: string;
  sessionId: string;
  email: string;
  name: string;
  role: Role;
  timezone: string;
};

/**
 * Data Access Layer entry point: resolves the signed-in, verified, active user
 * for this request (deduplicated per render with React `cache`).
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Public API requests (personal token, already verified in lib/api/auth.ts).
  const api = apiActor();
  if (api) return api;
  await syncDbConfig(); // bring-your-own database routing (cached 30 s)
  const session = await readSession();
  if (!session) return null;
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, session.userId)).limit(1);
  if (!user || user.status !== "active" || !user.emailVerifiedAt) return null;
  return {
    id: user.id,
    sessionId: session.sessionId,
    email: user.email,
    name: user.name,
    role: user.role,
    timezone: user.timezone,
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/dashboard");
  return user;
}
