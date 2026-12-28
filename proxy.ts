import { NextResponse, type NextRequest } from "next/server";

// 1) Strict Content-Security-Policy with a fresh nonce per request. Only
//    scripts carrying the nonce (Next.js attaches it automatically) can run,
//    so an injected <script> or inline event handler is blocked even if an
//    XSS bug ever slipped through React's escaping.
// 2) Optimistic auth routing: checks only that a session cookie exists. Real
//    authorization happens in the Data Access Layer (lib/auth.ts) on every
//    page, Server Action and Route Handler.

const isDev = process.env.NODE_ENV !== "production";
const COOKIE = isDev ? "tt_session" : "__Host-tt_session";
const PROTECTED = ["/dashboard", "/tasks", "/projects", "/export", "/settings", "/admin", "/inbox", "/standup", "/reports", "/t", "/guide"];

function buildCsp(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // UI libraries (Radix, Sonner) set inline style attributes / inject <style>.
    // Styles cannot execute code; scripts are the XSS vector and are nonce-locked.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (!req.cookies.has(COOKIE) && PROTECTED.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    const url = new URL("/login", req.url);
    url.search = "";
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  // Signed-in users visiting /login are redirected by the page itself (after
  // validating the session); doing it here would loop on a stale cookie.

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|ico|webp|txt)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
