import "server-only";

/**
 * Validates and re-encodes uploaded brand images. Only PNG, JPEG and WebP are
 * accepted (no SVG: it can carry script). The file's first bytes must match one
 * of those formats AND sharp must decode it as that same format. The output is
 * always a freshly encoded PNG (metadata stripped), so anything appended to or
 * hidden inside the original file (e.g. an HTML polyglot) is dropped.
 */

export const MAX_UPLOAD_BYTES = 1024 * 1024; // 1 MB
const MAX_STORED_BYTES = 700 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;

type Format = "png" | "jpeg" | "webp";

export class BrandImageError extends Error {}

function sniff(buf: Buffer): Format | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

async function decode(buf: Buffer) {
  if (buf.length === 0) throw new BrandImageError("Choose an image file.");
  if (buf.length > MAX_UPLOAD_BYTES) throw new BrandImageError("That file is larger than 1 MB. Use a smaller image.");
  const format = sniff(buf);
  if (!format) throw new BrandImageError("Use a PNG, JPEG or WebP image. SVG and other formats aren't accepted.");
  const sharp = (await import("sharp")).default;
  try {
    const img = sharp(buf, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS, animated: false });
    const meta = await img.metadata();
    if (meta.format !== format || !meta.width || !meta.height) throw new Error("format mismatch");
    if (meta.width < 16 || meta.height < 16) throw new BrandImageError("That image is too small. Use one at least 16 × 16 pixels.");
    return { sharp, buf };
  } catch (err) {
    if (err instanceof BrandImageError) throw err;
    throw new BrandImageError("That file isn't a valid image. Export it again as PNG, JPEG or WebP.");
  }
}

async function encodePng(pipeline: import("sharp").Sharp): Promise<Buffer> {
  let out = await pipeline.clone().png({ compressionLevel: 9 }).toBuffer();
  if (out.length > MAX_STORED_BYTES) out = await pipeline.clone().png({ palette: true, compressionLevel: 9 }).toBuffer();
  if (out.length > MAX_STORED_BYTES) throw new BrandImageError("That image is too detailed to store. Use a simpler logo.");
  return out;
}

/** Logo: fits inside 512 × 512, aspect ratio kept, never enlarged. */
export async function processLogo(input: Buffer): Promise<Buffer> {
  const { sharp, buf } = await decode(input);
  const pipeline = sharp(buf, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS })
    .rotate() // apply EXIF orientation before metadata is dropped
    .resize(512, 512, { fit: "inside", withoutEnlargement: true });
  return encodePng(pipeline);
}

/**
 * App icon, 512 × 512 on white (iOS shows transparency as black).
 * From a dedicated icon upload: centre-cropped to a square.
 * From the logo: the whole logo, centred with padding.
 */
export async function processIcon(input: Buffer, source: "icon" | "logo"): Promise<Buffer> {
  const { sharp, buf } = await decode(input);
  const base = sharp(buf, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS }).rotate();
  if (source === "icon") {
    return encodePng(base.resize(512, 512, { fit: "cover" }).flatten({ background: "#ffffff" }));
  }
  const inner = await base
    .resize(416, 416, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
  return encodePng(
    sharp(inner).extend({ top: 48, bottom: 48, left: 48, right: 48, background: { r: 255, g: 255, b: 255, alpha: 1 } }),
  );
}
