import { handleApi } from "@/lib/api/auth";

/** GET /api/v1/me: the token's user and the token itself. */
export function GET(req: Request) {
  return handleApi(req, { scope: "read" }, async ({ user, token }) => ({
    data: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      timezone: user.timezone,
      token: { prefix: token.prefix, scopes: token.scopes, expires_at: token.expiresAt?.toISOString() ?? null },
    },
  }));
}
