import type { NextRequest } from "next/server";
import { ICON_SIZES, readBrandIcon, type IconSize } from "@/lib/brand";
import { brandImageResponse, notFound } from "@/lib/brand-response";

/** The workspace app icon (square PNG) at ?size=32|180|192|512 (default 192). 404 when none is set. */
export async function GET(req: NextRequest) {
  const raw = Number(req.nextUrl.searchParams.get("size") ?? 192);
  const size = ICON_SIZES.find((s) => s === raw) as IconSize | undefined;
  if (!size) return notFound();
  const img = await readBrandIcon(size);
  if (!img) return notFound();
  return brandImageResponse(img.png, img.version, req.nextUrl.searchParams.get("v"));
}
