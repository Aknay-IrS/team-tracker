import type { NextConfig } from "next";

// The Content-Security-Policy is set per request (with a nonce) in proxy.ts.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];

const nextConfig: NextConfig = {
  // Every page is rendered per request: a nonce-based CSP requires dynamic
  // rendering, and all app pages are per-user anyway. (Cache Components' static
  // shells cannot carry a per-request nonce, so it is deliberately left off.)
  poweredByHeader: false,
  // Self-hosted Docker image: a minimal server in .next/standalone (see
  // Dockerfile, which sets BUILD_STANDALONE=1). Vercel builds don't set it and
  // keep their usual output.
  ...(process.env.BUILD_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  // Licence issuing exists only in the owner's own (Vercel) build. Fixed into the
  // code at build time: self-hosted images can't switch it on with any setting.
  env: { TT_LICENCE_ISSUING: process.env.BUILD_STANDALONE === "1" ? "off" : "on" },
  // Native / WASM packages stay out of the server bundle.
  serverExternalPackages: ["@node-rs/argon2", "@electric-sql/pglite", "exceljs", "jspdf", "jspdf-autotable"],
  experimental: {
    serverActions: { bodySizeLimit: "4.5mb" },
  },
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Workspace logo/icon are public PNGs we re-encode ourselves; email clients load them cross-origin.
      { source: "/api/brand/:path*", headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }] },
    ];
  },
};

export default nextConfig;
