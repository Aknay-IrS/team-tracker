import { NextResponse, type NextRequest } from "next/server";
import { finishSaml } from "@/lib/sso/saml";
import { loginError } from "@/lib/sso/flow";
import { appBase } from "@/lib/sso/config";

// POST /api/auth/saml/acs (Assertion Consumer Service, HTTP-POST binding).
// Always ends in a redirect to a same-origin path: the `next` page saved when
// the sign-in started, or /login?sso_error=… otherwise. RelayState is only a
// random flow token, never a URL.
const MAX_BODY = 512 * 1024;

export async function POST(req: NextRequest) {
  let path: string;
  const len = Number(req.headers.get("content-length") ?? 0);
  const type = req.headers.get("content-type") ?? "";
  if (len > MAX_BODY || !/^application\/x-www-form-urlencoded|^multipart\/form-data/i.test(type)) {
    path = loginError("denied", "saml");
  } else {
    let form: FormData | null = null;
    try {
      form = await req.formData();
    } catch {
      form = null;
    }
    path = form ? await finishSaml(form, req.nextUrl.origin) : loginError("denied", "saml");
  }
  const res = NextResponse.redirect(new URL(path, appBase(req.nextUrl.origin)), 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
