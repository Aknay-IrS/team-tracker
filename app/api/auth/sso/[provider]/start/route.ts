import { NextResponse, type NextRequest } from "next/server";
import { startSso } from "@/lib/sso/flow";
import { isOidcProvider } from "@/lib/sso/types";
import { appBase } from "@/lib/sso/config";

// GET /api/auth/sso/{google|microsoft|oidc}/start?next=/path
// A plain link from /login. Sets the flow cookie and redirects to the provider.
export async function GET(req: NextRequest, ctx: RouteContext<"/api/auth/sso/[provider]/start">) {
  const { provider } = await ctx.params;
  if (!isOidcProvider(provider)) return new NextResponse("Not found", { status: 404 });
  const target = await startSso(provider, req.nextUrl.searchParams.get("next"), req.nextUrl.origin);
  const res = NextResponse.redirect(new URL(target, appBase(req.nextUrl.origin)), 303);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
