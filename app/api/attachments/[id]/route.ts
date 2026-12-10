import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { decrypt, decryptBytes } from "@/lib/crypto";
import { canAccessTask } from "@/lib/data";

// Same encryption contexts as app/actions/attachments.ts.
const filenameCtx = (id: string) => `attachment:${id}:filename`;
const dataCtx = (id: string) => `attachment:${id}:data`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404, headers: PRIVATE_HEADERS });

/** `filename="ascii fallback"; filename*=UTF-8''…` (RFC 6266 / 5987). */
function contentDisposition(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "file";
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Authenticated, access-checked download of a task attachment (always as a file, never rendered inline). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401, headers: PRIVATE_HEADERS });

  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();

  const [row] = await db.select().from(schema.attachments).where(eq(schema.attachments.id, id));
  // Same response whether the file doesn't exist or the user can't see its task.
  if (!row || !(await canAccessTask(user, row.taskId))) return notFound();

  let bytes: Buffer;
  let filename = "file";
  try {
    bytes = decryptBytes(row.data, dataCtx(id));
    filename = decrypt(row.filename, filenameCtx(id));
  } catch (err) {
    console.error("[attachments] decrypt failed", id, err);
    return NextResponse.json({ error: "This file can't be read." }, { status: 500, headers: PRIVATE_HEADERS });
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": "application/octet-stream",
      "Content-Length": String(bytes.length),
      "Content-Disposition": contentDisposition(filename),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
