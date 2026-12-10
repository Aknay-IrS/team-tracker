import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { secrets } from "./env";

/*
 * Quantum-resistance notes
 * ────────────────────────
 * • Data at rest: AES-256-GCM. Grover's algorithm at best halves the effective
 *   key strength of a symmetric cipher, leaving AES-256 at ~128-bit security
 *   against a quantum adversary, which is the level NIST considers post-quantum safe.
 * • Hashing / MACs: SHA-256 and HMAC-SHA-256 keep ≥128-bit preimage security.
 * • Passwords: Argon2id (memory-hard), see password.ts.
 * • In transit: TLS 1.3 with the hybrid X25519MLKEM768 key exchange (ML-KEM,
 *   FIPS 203) is negotiated automatically by Vercel and modern browsers.
 * No RSA or elliptic-curve primitives (the ones Shor's algorithm breaks) are used by
 * the application itself.
 */

const PREFIX = "enc:v1:";

/** Encrypts a UTF-8 string. `context` is bound as AAD so ciphertexts can't be swapped between fields. */
export function encrypt(plaintext: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secrets().dataKey, iv);
  cipher.setAAD(Buffer.from(context));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, ct, tag]).toString("base64url");
}

export function decrypt(value: string, context: string): string {
  if (!value.startsWith(PREFIX)) return value; // legacy / plaintext
  const raw = Buffer.from(value.slice(PREFIX.length), "base64url");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(raw.length - 16);
  const ct = raw.subarray(12, raw.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", secrets().dataKey, iv);
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

/** Encrypts binary data (AES-256-GCM, context as AAD). Layout: iv(12) | ciphertext | tag(16). */
export function encryptBytes(data: Buffer | Uint8Array, context: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secrets().dataKey, iv);
  cipher.setAAD(Buffer.from(context));
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, ct, cipher.getAuthTag()]);
}

export function decryptBytes(data: Buffer | Uint8Array, context: string): Buffer {
  const raw = Buffer.from(data);
  if (raw.length < 28) throw new Error("Encrypted payload is too short.");
  const decipher = createDecipheriv("aes-256-gcm", secrets().dataKey, raw.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]);
}

export const encryptOpt = (v: string | null | undefined, ctx: string) => (v ? encrypt(v, ctx) : null);
export const decryptOpt = (v: string | null | undefined, ctx: string) => (v ? decrypt(v, ctx) : null);

/** 256-bit random token, URL-safe. */
export const randomToken = () => randomBytes(32).toString("base64url");

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export const hmac = (value: string) => createHmac("sha256", secrets().authSecret).update(value).digest("hex");

export function safeEqualHex(a: string, b: string) {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Uniformly random 6-digit numeric code. */
export const numericCode = () => randomInt(0, 1_000_000).toString().padStart(6, "0");
