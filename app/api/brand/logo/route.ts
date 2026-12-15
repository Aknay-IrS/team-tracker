import type { NextRequest } from "next/server";
import { readBrandImage } from "@/lib/brand";
import { brandImageResponse, notFound } from "@/lib/brand-response";

/** The workspace logo (PNG). 404 when none is set. */
export async function GET(req: NextRequest) {
  const img = await readBrandImage("logo");
  if (!img) return notFound();
  return brandImageResponse(img.png, img.version, req.nextUrl.searchParams.get("v"));
}
