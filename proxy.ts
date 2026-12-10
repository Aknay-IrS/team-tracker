import { NextResponse, type NextRequest } from "next/server";

// Optimistic routing only: checks for the presence of a session cookie.
// Real authorization happens in the Data Access Layer (lib/auth.ts) on every
// page, Server Action and Route Handler.
const COOKIE = process.env.NODE_ENV === "production" ? "__Host-tt_session" : "tt_session";
const PROTECTED = ["/dashboard", "/tasks", "/projects", "/export", "/settings", "/admin"];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has(COOKIE);

  if (!hasSession && PROTECTED.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  // Note: signed-in users visiting /login are redirected by the page itself
  // (after validating the session); doing it here would loop on a stale cookie.
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)"],
};
