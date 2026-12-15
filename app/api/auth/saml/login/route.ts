import { NextResponse, type NextRequest } from "next/server";
import { startSaml } from "@/lib/sso/saml";
import { appBase } from "@/lib/sso/config";

// GET /api/auth/saml/login?next=/path
// A plain link from /login. Sets the SAML flow cookie and redirects to the
// identity provider with an AuthnRequest (HTTP-Redirect binding).
export async function GET(req: NextRequest) {
  const target = await startSaml(req.nextUrl.searchParams.get("next"), req.nextUrl.origin);
  const res = NextResponse.redirect(new URL(target, appBase(req.nextUrl.origin)), 303);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
