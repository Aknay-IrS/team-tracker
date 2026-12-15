import "server-only";
import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, isNull, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { decrypt, encrypt, hmac } from "@/lib/crypto";

/*
 * Personal API tokens.
 *   Format: tt_<prefix: 8 chars a-z0-9>_<secret: 32 random bytes, base64url (43 chars)>
 *   Stored: `prefix` ("tt_ab12cd34", shown in lists) and `token_hash` =
 *   HMAC-SHA-256(AUTH_SECRET, whole token). The token itself is shown once.
 *   Lookup is by hash (unique index), so no token comparison happens in JS.
 */

export const TOKEN_RE = /^tt_([a-z0-9]{8})_([A-Za-z0-9_-]{43})$/;
export const MAX_TOKENS_PER_USER = 20;
export const SCOPES = ["read", "write"] as const;
export type Scope = (typeof SCOPES)[number];
export const EXPIRY_CHOICES = ["30", "90", "365", "never"] as const;
export type ExpiryChoice = (typeof EXPIRY_CHOICES)[number];

export const tokenNameCtx = (id: string) => `api_token:${id}:name`;
export const hashToken = (token: string) => hmac(`api-token:${token}`);

const ALPHANUM = "abcdefghijklmnopqrstuvwxyz0123456789";

export function generateToken(): { token: string; prefix: string; hash: string } {
  const bytes = randomBytes(8);
  let p = "";
  for (const b of bytes) p += ALPHANUM[b % ALPHANUM.length];
  const token = `tt_${p}_${randomBytes(32).toString("base64url")}`;
  return { token, prefix: `tt_${p}`, hash: hashToken(token) };
}

export function parseScopes(raw: string): Scope[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? SCOPES.filter((s) => v.includes(s)) : [];
  } catch {
    return [];
  }
}

export type TokenView = {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  expired: boolean;
};

export type AdminTokenView = TokenView & { userId: string; userName: string; userEmail: string };

function safeName(id: string, value: string) {
  try {
    return decrypt(value, tokenNameCtx(id));
  } catch {
    return "(unreadable)";
  }
}

function toView(r: typeof schema.apiTokens.$inferSelect): TokenView {
  const now = Date.now();
  return {
    id: r.id,
    name: safeName(r.id, r.name),
    prefix: r.prefix,
    scopes: parseScopes(r.scopes),
    createdAt: r.createdAt.toISOString(),
    lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    expiresAt: r.expiresAt?.toISOString() ?? null,
    expired: Boolean(r.expiresAt && r.expiresAt.getTime() <= now),
  };
}

/** Live = not revoked and not expired. */
const live = () =>
  and(isNull(schema.apiTokens.revokedAt), or(isNull(schema.apiTokens.expiresAt), gt(schema.apiTokens.expiresAt, new Date())));

/** A user's tokens that are not revoked (expired ones are listed, marked expired). */
export async function listUserTokens(userId: string): Promise<TokenView[]> {
  const rows = await db
    .select()
    .from(schema.apiTokens)
    .where(and(eq(schema.apiTokens.userId, userId), isNull(schema.apiTokens.revokedAt)))
    .orderBy(desc(schema.apiTokens.createdAt));
  return rows.map(toView);
}

export async function countLiveTokens(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(schema.apiTokens)
    .where(and(eq(schema.apiTokens.userId, userId), live()));
  return Number(row?.n ?? 0);
}

/** Every unrevoked token in the workspace, with its owner (admin view). */
export async function listAllTokens(): Promise<AdminTokenView[]> {
  const rows = await db
    .select({ t: schema.apiTokens, userName: schema.users.name, userEmail: schema.users.email })
    .from(schema.apiTokens)
    .innerJoin(schema.users, eq(schema.users.id, schema.apiTokens.userId))
    .where(isNull(schema.apiTokens.revokedAt))
    .orderBy(desc(schema.apiTokens.createdAt))
    .limit(1000);
  return rows.map((r) => ({ ...toView(r.t), userId: r.t.userId, userName: r.userName, userEmail: r.userEmail }));
}

export async function insertToken(input: {
  id: string;
  userId: string;
  name: string;
  scopes: Scope[];
  expiresAt: Date | null;
  prefix: string;
  hash: string;
}) {
  await db.insert(schema.apiTokens).values({
    id: input.id,
    userId: input.userId,
    name: encrypt(input.name, tokenNameCtx(input.id)),
    prefix: input.prefix,
    tokenHash: input.hash,
    scopes: JSON.stringify(input.scopes),
    expiresAt: input.expiresAt,
  });
}

/** Marks a token revoked. `userId` restricts to the owner's tokens (null = any, for admins). Returns the row or null. */
export async function revokeToken(id: string, userId: string | null) {
  const [row] = await db
    .update(schema.apiTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(schema.apiTokens.id, id),
        isNull(schema.apiTokens.revokedAt),
        userId ? eq(schema.apiTokens.userId, userId) : undefined,
      ),
    )
    .returning({ id: schema.apiTokens.id, userId: schema.apiTokens.userId, prefix: schema.apiTokens.prefix });
  return row ?? null;
}
