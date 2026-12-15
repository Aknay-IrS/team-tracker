import "server-only";

/**
 * Response for a stored brand image. The bytes are always a PNG we encoded
 * ourselves; the headers stop browsers from sniffing or running anything.
 * Public: the sign-in page and emails show the logo. A request with the
 * current ?v= version is cached for a year (the URL changes on every upload).
 */
export function brandImageResponse(png: Buffer, version: string, requested: string | null): Response {
  const immutable = requested === version;
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.length),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": 'inline; filename="brand.png"',
      // Email clients and other origins load the logo.
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=60",
      ETag: `"${version}"`,
    },
  });
}

export const notFound = () =>
  new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" },
  });
