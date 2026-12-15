import { versionInfo } from "@/lib/version";

/**
 * Public: which version this build is. Self-hosted copies whose admin turned on
 * "Check for updates" call the product owner's live site here. No auth, no
 * cookies read, nothing logged about the caller.
 */
export function GET() {
  const { version, releasedAt, notesUrl } = versionInfo();
  return Response.json(
    { version, ...(releasedAt ? { releasedAt } : {}), ...(notesUrl ? { notesUrl } : {}) },
    {
      headers: {
        "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
        "Access-Control-Allow-Origin": "*",
      },
    },
  );
}
