"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, type CurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { checkAccent, HEX_RE, isPreset } from "@/lib/brand-color";
import { clearBrand, newVersion, readBrandFresh, saveBrand, saveBrandImage, type Brand } from "@/lib/brand";
import { BrandImageError, MAX_UPLOAD_BYTES, processIcon, processLogo } from "@/lib/brand-image";

type Result = { ok: true; brand: Brand } | { ok: false; error: string; field?: string };

const MIN = 60_000;
const fail = (error: string, field?: string): Result => ({ ok: false, error, field });
const refresh = () => revalidatePath("/", "layout");

async function guard(): Promise<{ admin: CurrentUser } | { ok: false; error: string }> {
  const admin = await requireAdmin();
  if (!(await hit("branding", admin.id, 60, 10 * MIN))) {
    return { ok: false, error: "Too many changes in a short time. Wait a few minutes and try again." };
  }
  return { admin };
}

// No control characters (they'd end up in emails and titles).
const plain = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .refine((s) => s.length <= max, `Keep it under ${max} characters.`)
    .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "Remove special characters.");

const settingsSchema = z.object({
  name: plain(60).refine((s) => s.length > 0, "Enter a workspace name."),
  accent: z
    .string()
    .trim()
    .toLowerCase()
    .refine((s) => isPreset(s) || HEX_RE.test(s), "Pick a colour or enter one as #rrggbb."),
  signInMessage: plain(160),
  emailFooter: z
    .string()
    .max(600)
    .transform((s) => s.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim())
    .refine((s) => s.length <= 300, "Keep it under 300 characters.")
    .refine((s) => !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(s), "Remove special characters."),
  homePage: z.enum(["product", "signin"]),
  showPoweredBy: z.boolean(),
});

export type BrandSettingsInput = z.input<typeof settingsSchema>;

/** Saves the text settings (name, colour, messages, home page, footer toggle). */
export async function saveBrandSettings(input: BrandSettingsInput): Promise<Result> {
  const g = await guard();
  if (!("admin" in g)) return g;
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(issue?.message ?? "Check the form.", String(issue?.path[0] ?? ""));
  }
  const v = parsed.data;
  const contrast = checkAccent(v.accent);
  if (contrast) return fail(contrast, "accent");

  const before = await readBrandFresh();
  const brand: Brand = {
    ...before,
    name: v.name,
    accent: v.accent,
    signInMessage: v.signInMessage || null,
    emailFooter: v.emailFooter || null,
    homePage: v.homePage,
    hidePoweredBy: !v.showPoweredBy,
  };
  await saveBrand(brand);
  const changed = (Object.keys(brand) as (keyof Brand)[]).filter((k) => brand[k] !== before[k]);
  await audit(g.admin.id, "admin.branding_updated", undefined, changed.length ? `changed: ${changed.join(", ")}` : "no changes");
  refresh();
  return { ok: true, brand };
}

/**
 * Uploads a logo or app icon (FormData: kind = "logo" | "icon", file).
 * A logo also regenerates the app icon unless a separate icon was uploaded.
 */
export async function uploadBrandImage(form: FormData): Promise<Result> {
  const g = await guard();
  if (!("admin" in g)) return g;
  const kind = form.get("kind");
  const file = form.get("file");
  if (kind !== "logo" && kind !== "icon") return fail("Unknown image type.");
  if (!(file instanceof File) || file.size === 0) return fail("Choose an image file.", kind);
  if (file.size > MAX_UPLOAD_BYTES) return fail("That file is larger than 1 MB. Use a smaller image.", kind);

  const bytes = Buffer.from(await file.arrayBuffer());
  const before = await readBrandFresh();
  const brand: Brand = { ...before };
  try {
    if (kind === "logo") {
      await saveBrandImage("logo", await processLogo(bytes));
      brand.logoVersion = newVersion();
      if (!before.iconVersion || before.iconFromLogo) {
        await saveBrandImage("icon", await processIcon(bytes, "logo"));
        brand.iconVersion = newVersion();
        brand.iconFromLogo = true;
      }
    } else {
      await saveBrandImage("icon", await processIcon(bytes, "icon"));
      brand.iconVersion = newVersion();
      brand.iconFromLogo = false;
    }
  } catch (err) {
    if (err instanceof BrandImageError) {
      await audit(g.admin.id, "admin.branding_upload_rejected", undefined, `${kind}: ${err.message}`);
      return fail(err.message, kind);
    }
    console.error("[branding] image processing failed:", err instanceof Error ? err.message : err);
    return fail("Couldn't process that image. Try another file.", kind);
  }
  await saveBrand(brand);
  await audit(g.admin.id, `admin.branding_${kind}_uploaded`, undefined, `${file.type || "unknown type"}, ${file.size} bytes`);
  refresh();
  return { ok: true, brand };
}

const removeSchema = z.enum(["logo", "icon"]);

/** Removes the logo or the app icon. Removing the logo also removes an icon made from it. */
export async function removeBrandImage(kind: "logo" | "icon"): Promise<Result> {
  const g = await guard();
  if (!("admin" in g)) return g;
  const k = removeSchema.safeParse(kind);
  if (!k.success) return fail("Unknown image type.");
  const before = await readBrandFresh();
  const brand: Brand = { ...before };
  if (k.data === "logo") {
    await saveBrandImage("logo", null);
    brand.logoVersion = null;
    if (before.iconFromLogo) {
      await saveBrandImage("icon", null);
      brand.iconVersion = null;
      brand.iconFromLogo = false;
    }
  } else {
    await saveBrandImage("icon", null);
    brand.iconVersion = null;
    brand.iconFromLogo = false;
  }
  await saveBrand(brand);
  await audit(g.admin.id, `admin.branding_${k.data}_removed`);
  refresh();
  return { ok: true, brand };
}

/** Back to Team Tracker's own name, logo, colour and texts. */
export async function resetBranding(): Promise<Result> {
  const g = await guard();
  if (!("admin" in g)) return g;
  await clearBrand();
  await audit(g.admin.id, "admin.branding_reset");
  refresh();
  return { ok: true, brand: await readBrandFresh() };
}
