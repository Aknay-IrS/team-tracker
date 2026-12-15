// Brand colour helpers. Client-safe (no server imports): used by the branding
// form's live preview and by the server when it validates and applies a colour.

/** The app's built-in accents (same hue/chroma as app/globals.css and components/theme-controls.tsx). */
export const ACCENT_PRESETS = [
  { id: "blue", label: "Blue", h: 259, c: 0.2 },
  { id: "indigo", label: "Indigo", h: 277, c: 0.19 },
  { id: "ocean", label: "Ocean", h: 240, c: 0.15 },
  { id: "teal", label: "Teal", h: 185, c: 0.11 },
  { id: "forest", label: "Forest", h: 155, c: 0.13 },
  { id: "amber", label: "Amber", h: 60, c: 0.15 },
  { id: "rose", label: "Rose", h: 12, c: 0.18 },
  { id: "graphite", label: "Graphite", h: 275, c: 0.02 },
] as const;

export type AccentPresetId = (typeof ACCENT_PRESETS)[number]["id"];
export const DEFAULT_ACCENT: AccentPresetId = "blue";
export const HEX_RE = /^#[0-9a-f]{6}$/;
/** Lightness the stylesheet uses for --primary in light mode. */
const PRIMARY_L = 0.53;
/** WCAG AA for normal-size text (button labels). */
export const MIN_CONTRAST = 4.5;

export const isPreset = (v: string): v is AccentPresetId => ACCENT_PRESETS.some((p) => p.id === v);

/* ── Colour maths (sRGB <-> OKLCH, WCAG contrast) ─────────────────────────── */

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(rgb: [number, number, number]) {
  return "#" + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
}

export function hexToOklch(hex: string): { l: number; c: number; h: number } {
  const [r, g, b] = hexToRgb(hex).map((v) => toLinear(v / 255));
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const c = Math.sqrt(A * A + B * B);
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c, h };
}

export function oklchToHex(l: number, c: number, h: number): string {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_;
  const g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_;
  const bl = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_;
  return rgbToHex([r, g, bl].map((v) => fromLinear(Math.min(1, Math.max(0, v))) * 255) as [number, number, number]);
}

function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex).map((v) => toLinear(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/* ── What the app uses ─────────────────────────────────────────────────────── */

/** Primary colour (light mode) for a stored accent value: a preset id or "#rrggbb". */
export function accentHex(accent: string): string {
  if (HEX_RE.test(accent)) return accent;
  const p = ACCENT_PRESETS.find((x) => x.id === accent) ?? ACCENT_PRESETS[0];
  return oklchToHex(PRIMARY_L, p.c, p.h);
}

/**
 * Checks a custom colour for the primary button (white text on the colour).
 * Returns an error message, or null when it's readable.
 */
export function checkAccent(accent: string): string | null {
  if (isPreset(accent)) return null;
  if (!HEX_RE.test(accent)) return "Enter a colour as # followed by six hex digits, for example #1d4ed8.";
  const ratio = contrastRatio(accent, "#ffffff");
  if (ratio < MIN_CONTRAST) {
    return `White text on this colour is hard to read (contrast ${ratio.toFixed(1)}:1, needs at least ${MIN_CONTRAST}:1). Pick a darker shade.`;
  }
  return null;
}

/** Text colour to use on the accent (always white for accepted colours; dark as a fallback). */
export const accentForeground = (accent: string) =>
  contrastRatio(accentHex(accent), "#ffffff") >= MIN_CONTRAST ? "#ffffff" : "#111827";

/**
 * CSS for a custom hex accent. Scoped to data-accent="custom", which the root
 * layout sets on <html>; a person's own accent choice replaces the attribute, so
 * this only applies while they use the workspace default. Light mode uses the
 * exact colour; everything derived (rings, tints, dark mode) uses its hue/chroma.
 */
export function customAccentCss(hex: string): string {
  if (!HEX_RE.test(hex)) return "";
  const { h, c } = hexToOklch(hex);
  const hue = Number.isFinite(h) ? h.toFixed(1) : "0";
  const chroma = Math.min(c, 0.25).toFixed(3);
  return (
    `html[data-accent="custom"]{--brand-h:${hue};--brand-c:${chroma}}` +
    `html[data-accent="custom"]:not(.dark){--primary:${hex};--sidebar-primary:${hex};--primary-foreground:#ffffff;--sidebar-primary-foreground:#ffffff}`
  );
}
