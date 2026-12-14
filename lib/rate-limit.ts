import "server-only";
import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { db, schema } from "./db";
import { sha256 } from "./crypto";

/**
 * Client IP. On Vercel, x-forwarded-for / x-real-ip are set by the platform
 * edge and cannot be spoofed by the client. Behind another proxy, make sure it
 * overwrites these headers.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

/** Atomically counts a hit; returns false when `limit` is exceeded in the window. */
export async function hit(bucket: string, id: string, limit: number, windowMs: number): Promise<boolean> {
  const key = `${bucket}:${sha256(id)}`;
  const resetAt = new Date(Date.now() + windowMs);
  const t = schema.rateLimits;
  const [row] = await db
    .insert(t)
    .values({ key, count: 1, resetAt })
    .onConflictDoUpdate({
      target: t.key,
      set: {
        count: sql`case when ${t.resetAt} < now() then 1 else ${t.count} + 1 end`,
        resetAt: sql`case when ${t.resetAt} < now() then ${resetAt.toISOString()}::timestamptz else ${t.resetAt} end`,
      },
    })
    .returning({ count: t.count });
  return row.count <= limit;
}

const MIN = 60_000;

/** Per-IP limits for unauthenticated endpoints. */
export const LIMITS = {
  login: { limit: 20, windowMs: 15 * MIN }, // password spraying across accounts
  signup: { limit: 5, windowMs: 60 * MIN },
  code: { limit: 30, windowMs: 15 * MIN }, // code guesses (verify + reset)
  email: { limit: 10, windowMs: 60 * MIN }, // anything that sends an email
  sso: { limit: 30, windowMs: 15 * MIN }, // single sign-on callbacks
} as const;

export async function ipAllowed(bucket: keyof typeof LIMITS) {
  const { limit, windowMs } = LIMITS[bucket];
  return hit(bucket, await clientIp(), limit, windowMs);
}

export const TOO_MANY = "Too many requests from your network. Please wait a few minutes and try again.";
