"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import {
  countLiveTokens,
  EXPIRY_CHOICES,
  generateToken,
  insertToken,
  listAllTokens,
  listUserTokens,
  MAX_TOKENS_PER_USER,
  revokeToken,
  type AdminTokenView,
  type Scope,
  type TokenView,
} from "@/lib/api/tokens";

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const DAY = 86_400_000;

/** The signed-in person's tokens (not revoked; expired ones are marked). */
export async function listMyApiTokens(): Promise<TokenView[]> {
  const user = await requireUser();
  return listUserTokens(user.id);
}

const CreateInput = z.object({
  name: z.string().trim().min(1, "Give the token a name.").max(60, "Names are at most 60 characters."),
  access: z.enum(["read", "write"]),
  expiry: z.enum(EXPIRY_CHOICES),
});

/**
 * Creates a personal API token. The token is returned once and only its
 * HMAC is stored. Max 20 live tokens per person; 20 creations per hour.
 */
export async function createApiToken(
  input: z.input<typeof CreateInput>,
): Promise<{ ok: true; token: string; view: TokenView } | Fail> {
  const user = await requireUser();
  const parsed = CreateInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const { name, access, expiry } = parsed.data;
  if (!(await hit("api-token-create", user.id, 20, 60 * 60_000))) return fail("Too many tokens created. Try again in an hour.");
  if ((await countLiveTokens(user.id)) >= MAX_TOKENS_PER_USER) {
    return fail(`You can have up to ${MAX_TOKENS_PER_USER} tokens. Revoke one you no longer use first.`);
  }
  const scopes: Scope[] = access === "write" ? ["read", "write"] : ["read"];
  const expiresAt = expiry === "never" ? null : new Date(Date.now() + Number(expiry) * DAY);
  const id = randomUUID();
  const { token, prefix, hash } = generateToken();
  await insertToken({ id, userId: user.id, name, scopes, expiresAt, prefix, hash });
  await audit(user.id, "api_token.create", { type: "api_token", id }, `${prefix} (${scopes.join("+")}, ${expiry === "never" ? "no expiry" : `${expiry} days`})`);
  revalidatePath("/settings");
  return {
    ok: true,
    token,
    view: {
      id,
      name,
      prefix,
      scopes,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      expiresAt: expiresAt?.toISOString() ?? null,
      expired: false,
    },
  };
}

/** Revokes one of your own tokens. */
export async function revokeApiToken(id: string): Promise<{ ok: true } | Fail> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(id).success) return fail("Token not found.");
  const row = await revokeToken(id, user.id);
  if (!row) return fail("Token not found.");
  await audit(user.id, "api_token.revoke", { type: "api_token", id }, row.prefix);
  revalidatePath("/settings");
  return { ok: true };
}

/** Admin: every unrevoked token in the workspace. */
export async function listAllApiTokens(): Promise<AdminTokenView[]> {
  await requireAdmin();
  return listAllTokens();
}

/** Admin: revoke anyone's token. */
export async function adminRevokeApiToken(id: string): Promise<{ ok: true } | Fail> {
  const admin = await requireAdmin();
  if (!z.string().uuid().safeParse(id).success) return fail("Token not found.");
  const row = await revokeToken(id, null);
  if (!row) return fail("Token not found.");
  await audit(admin.id, "api_token.revoke", { type: "api_token", id }, `${row.prefix} (owner ${row.userId})`);
  revalidatePath("/admin/api");
  return { ok: true };
}
