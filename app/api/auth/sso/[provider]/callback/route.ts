import { NextResponse, type NextRequest } from "next/server";
import { finishSso } from "@/lib/sso/flow";
import { isOidcProvider } from "@/lib/sso/types";
import { appBase } from "@/lib/sso/config";

// GET /api/auth/sso/{google|microsoft|oidc}/callback?code=…&state=…
// The redirect URI registered with the provider. Always ends in a redirect to
// a same-origin path: the `next` page on success, /login?sso_error=… otherwise.
export async function GET(req: NextRequest, ctx: RouteContext<"/api/auth/sso/[provider]/callback">) {
  const { provider } = await ctx.params;
  if (!isOidcProvider(provider)) return new NextResponse("Not found", { status: 404 });
  const path = await finishSso(provider, req.nextUrl.searchParams, req.nextUrl.origin);
  const res = NextResponse.redirect(new URL(path, appBase(req.nextUrl.origin)), 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer"); // the URL carried the authorization code
  return res;
}
