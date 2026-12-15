import { type NextRequest } from "next/server";
import { spMetadataXml } from "@/lib/sso/saml";

// GET /api/auth/saml/metadata  (also this app's SAML entity ID)
// Public SAML service provider metadata for the identity provider: entity ID,
// ACS URL, NameID format and, when request signing is on, the public signing
// certificate. ?download=1 serves it as a file.
export async function GET(req: NextRequest) {
  const xml = await spMetadataXml(req.nextUrl.origin);
  const download = req.nextUrl.searchParams.get("download") === "1";
  return new Response(xml, {
    headers: {
      "Content-Type": "application/samlmetadata+xml; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...(download ? { "Content-Disposition": 'attachment; filename="team-tracker-saml-metadata.xml"' } : {}),
    },
  });
}
