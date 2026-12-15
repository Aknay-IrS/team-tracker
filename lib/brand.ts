import "server-only";
import { cache } from "react";
import { randomBytes } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db, schema } from "./db";
import { syncDbConfig } from "./db/external";
import { appName, appUrl } from "./env";
import { DEFAULT_ACCENT, HEX_RE, isPreset } from "./brand-color";

/**
 * Workspace branding (Admin → Branding). Stored in app_settings, not secret:
 *   brand      JSON of the text settings + image versions
 *   brandLogo  base64 PNG (re-encoded, ≤ 512 px)
 *   brandIcon  base64 PNG, 512×512 square (app icon / favicon source)
 * Images are served by /api/brand/logo and /api/brand/icon with ?v=<version>.
 */

export type HomePage = "product" | "signin";

export type Brand = {
  name: string;
  logoVersion: string | null;
  iconVersion: string | null;
  /** True when the icon was generated from the logo (replaced on the next logo upload). */
  iconFromLogo: boolean;
  /** Preset accent id (see lib/brand-color.ts) or "#rrggbb". */
  accent: string;
  signInMessage: string | null;
  emailFooter: string | null;
  homePage: HomePage;
  hidePoweredBy: boolean;
};

/** What the client needs to draw the logo (passed through BrandProvider). */
export type BrandMark = { name: string; logoUrl: string | null; iconUrl: string | null; custom: boolean };

export const BRAND_KEYS = { settings: "brand", logo: "brandLogo", icon: "brandIcon" } as const;
export const ICON_SIZES = [32, 180, 192, 512] as const;
export type IconSize = (typeof ICON_SIZES)[number];

export const defaultBrand = (): Brand => ({
  name: appName(),
  logoVersion: null,
  iconVersion: null,
  iconFromLogo: false,
  accent: DEFAULT_ACCENT,
  signInMessage: null,
  emailFooter: null,
  homePage: "product",
  hidePoweredBy: false,
});

const VERSION_RE = /^[a-z0-9]{1,24}$/;
export const newVersion = () => Date.now().toString(36) + randomBytes(3).toString("hex");

function parseBrand(raw: string | undefined): Brand {
  const d = defaultBrand();
  if (!raw) return d;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof Brand, unknown>>;
    const str = (x: unknown, max: number) => (typeof x === "string" && x.trim() ? x.slice(0, max) : null);
    const ver = (x: unknown) => (typeof x === "string" && VERSION_RE.test(x) ? x : null);
    const accent = typeof v.accent === "string" && (isPreset(v.accent) || HEX_RE.test(v.accent)) ? v.accent : d.accent;
    return {
      name: str(v.name, 60) ?? d.name,
      logoVersion: ver(v.logoVersion),
      iconVersion: ver(v.iconVersion),
      iconFromLogo: v.iconFromLogo === true,
      accent,
      signInMessage: str(v.signInMessage, 160),
      emailFooter: str(v.emailFooter, 300),
      homePage: v.homePage === "signin" ? "signin" : "product",
      hidePoweredBy: v.hidePoweredBy === true,
    };
  } catch {
    return d;
  }
}

/* ── Read path: React cache per request + a 30 s in-process cache ─────────── */

const TTL_MS = 30_000;
const g = globalThis as unknown as { __ttBrand?: { at: number; brand: Brand } };

async function loadBrand(): Promise<Brand> {
  const hitCache = g.__ttBrand;
  if (hitCache && Date.now() - hitCache.at < TTL_MS) return hitCache.brand;
  let brand: Brand;
  try {
    await syncDbConfig();
    const rows = await db
      .select({ value: schema.appSettings.value })
      .from(schema.appSettings)
      .where(inArray(schema.appSettings.key, [BRAND_KEYS.settings]));
    brand = parseBrand(rows[0]?.value);
  } catch (err) {
    // Never take a page down over branding (e.g. database unreachable at build time).
    console.error("[brand] failed to load, using defaults:", err instanceof Error ? err.message : err);
    return defaultBrand();
  }
  g.__ttBrand = { at: Date.now(), brand };
  return brand;
}

export const getBrand: () => Promise<Brand> = cache(loadBrand);

/** Drops the in-process cache (call after saving). Other instances pick changes up within 30 s. */
export function invalidateBrand() {
  g.__ttBrand = undefined;
  imageCache.clear();
}

export const logoPath = (b: Brand) => (b.logoVersion ? `/api/brand/logo?v=${b.logoVersion}` : null);
export const iconPath = (b: Brand, size: IconSize = 192) =>
  b.iconVersion ? `/api/brand/icon?size=${size}&v=${b.iconVersion}` : null;
/** Absolute logo URL for emails. */
export const logoUrlAbsolute = (b: Brand) => (b.logoVersion ? `${appUrl()}${logoPath(b)}` : null);

export function brandMark(b: Brand): BrandMark {
  return {
    name: b.name,
    logoUrl: logoPath(b),
    iconUrl: iconPath(b, 192),
    custom: Boolean(b.logoVersion || b.iconVersion) || b.name !== appName(),
  };
}

/* ── Write path ───────────────────────────────────────────────────────────── */

async function put(key: string, value: string) {
  await db
    .insert(schema.appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
}

/** Reads the stored settings directly (bypassing caches), for read-modify-write. */
export async function readBrandFresh(): Promise<Brand> {
  await syncDbConfig();
  const [row] = await db
    .select({ value: schema.appSettings.value })
    .from(schema.appSettings)
    .where(inArray(schema.appSettings.key, [BRAND_KEYS.settings]));
  return parseBrand(row?.value);
}

export async function saveBrand(b: Brand) {
  await put(BRAND_KEYS.settings, JSON.stringify(b));
  invalidateBrand();
}

/** Stores a processed image (PNG bytes) and returns nothing; callers bump the version in the settings. */
export async function saveBrandImage(kind: "logo" | "icon", png: Buffer | null) {
  const key = kind === "logo" ? BRAND_KEYS.logo : BRAND_KEYS.icon;
  if (png) await put(key, png.toString("base64"));
  else await db.delete(schema.appSettings).where(inArray(schema.appSettings.key, [key]));
  invalidateBrand();
}

/** Removes every branding row (reset to defaults). */
export async function clearBrand() {
  await db.delete(schema.appSettings).where(inArray(schema.appSettings.key, Object.values(BRAND_KEYS)));
  invalidateBrand();
}

/* ── Image read path (route handlers) ─────────────────────────────────────── */

const imageCache = new Map<string, Buffer>();

/** PNG bytes of the stored logo / icon (512 px source), cached in memory per version. */
export async function readBrandImage(kind: "logo" | "icon"): Promise<{ png: Buffer; version: string } | null> {
  const brand = await getBrand();
  const version = kind === "logo" ? brand.logoVersion : brand.iconVersion;
  if (!version) return null;
  const ck = `${kind}:${version}`;
  const cached = imageCache.get(ck);
  if (cached) return { png: cached, version };
  await syncDbConfig();
  const key = kind === "logo" ? BRAND_KEYS.logo : BRAND_KEYS.icon;
  const [row] = await db
    .select({ value: schema.appSettings.value })
    .from(schema.appSettings)
    .where(inArray(schema.appSettings.key, [key]));
  if (!row) return null;
  const png = Buffer.from(row.value, "base64");
  imageCache.set(ck, png);
  return { png, version };
}

/** Icon at one of the standard sizes, resized from the stored 512 px square and cached. */
export async function readBrandIcon(size: IconSize): Promise<{ png: Buffer; version: string } | null> {
  const src = await readBrandImage("icon");
  if (!src) return null;
  if (size === 512) return src;
  const ck = `icon:${src.version}:${size}`;
  const cached = imageCache.get(ck);
  if (cached) return { png: cached, version: src.version };
  const sharp = (await import("sharp")).default;
  const png = await sharp(src.png).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
  imageCache.set(ck, png);
  return { png, version: src.version };
}

/** The workspace logo for PDF headers, scaled to fit `maxW` × `maxH` points. Null without a logo. */
export async function brandLogoForPdf(maxW = 120, maxH = 28): Promise<{ dataUrl: string; w: number; h: number } | null> {
  try {
    const img = await readBrandImage("logo");
    if (!img) return null;
    const sharp = (await import("sharp")).default;
    const { width = 1, height = 1 } = await sharp(img.png).metadata();
    const scale = Math.min(maxW / width, maxH / height);
    return { dataUrl: `data:image/png;base64,${img.png.toString("base64")}`, w: width * scale, h: height * scale };
  } catch {
    return null;
  }
}
