import "server-only";
import { generateKeyPairSync, randomBytes, sign, X509Certificate } from "node:crypto";
import type { CertInfo } from "./types";

/*
 * X.509 helpers for SAML: parsing the identity provider's signing
 * certificates, and creating this app's own self-signed signing certificate
 * (SAML only uses it as a container for the public key, so self-signed is the
 * norm). node:crypto can't create certificates, so the DER is built here.
 */

const PEM_RE = /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g;

/** Normalises a base64 body (from PEM or metadata) into a PEM certificate. */
export function toPem(b64: string): string {
  const body = b64.replace(/\s+/g, "");
  return `-----BEGIN CERTIFICATE-----\n${body.match(/.{1,64}/g)?.join("\n") ?? ""}\n-----END CERTIFICATE-----\n`;
}

/**
 * Accepts PEM text holding 1–2 certificates (or a bare base64 body, as some
 * IdPs show it). Requires RSA keys of 2048+ bits: XML signatures here are
 * RSA-SHA256 or stronger.
 */
export function parseIdpCerts(raw: string): { ok: true; certs: string[] } | { ok: false; error: string } {
  const text = String(raw ?? "").trim();
  if (!text) return { ok: true, certs: [] };
  if (text.length > 20_000) return { ok: false, error: "That certificate text is too long." };
  let bodies = [...text.matchAll(PEM_RE)].map((m) => m[1]);
  if (!bodies.length) {
    if (!/^[A-Za-z0-9+/=\s]+$/.test(text)) return { ok: false, error: "Paste the certificate in PEM format (-----BEGIN CERTIFICATE----- …)." };
    bodies = [text];
  }
  if (bodies.length > 2) return { ok: false, error: "Paste at most two certificates (the current one and its replacement)." };
  const certs: string[] = [];
  for (const b of bodies) {
    const pem = toPem(b);
    let x: X509Certificate;
    try {
      x = new X509Certificate(pem);
    } catch {
      return { ok: false, error: "That doesn't look like a valid certificate. Copy it again from your identity provider." };
    }
    const key = x.publicKey;
    if (key.asymmetricKeyType !== "rsa") return { ok: false, error: "Only RSA signing certificates are supported." };
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
    if (bits < 2048) return { ok: false, error: `The certificate's key is too short (${bits} bits). Use at least 2048 bits.` };
    if (!certs.includes(pem)) certs.push(pem);
  }
  return { ok: true, certs };
}

export function certInfo(pem: string): CertInfo {
  try {
    const x = new X509Certificate(pem);
    const cn = /CN=([^\n,]+)/.exec(x.subject)?.[1] ?? x.subject.split("\n")[0] ?? "";
    return {
      subject: cn.slice(0, 120),
      fingerprint: x.fingerprint256,
      validTo: new Date(x.validTo).toISOString(),
      expired: new Date(x.validTo).getTime() < Date.now(),
    };
  } catch {
    return { subject: "Unreadable certificate", fingerprint: "", validTo: "", expired: true };
  }
}

/* ── Minimal DER encoder for a self-signed certificate ─────────────────────── */

function derLen(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const b: number[] = [];
  for (let x = n; x > 0; x = Math.floor(x / 256)) b.unshift(x & 0xff);
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag: number, body: Buffer) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
const seq = (...parts: Buffer[]) => tlv(0x30, Buffer.concat(parts));
const set = (...parts: Buffer[]) => tlv(0x31, Buffer.concat(parts));
const int = (b: Buffer) => tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
const nul = Buffer.from([0x05, 0x00]);
const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, "utf8"));
const bits = (b: Buffer) => tlv(0x03, Buffer.concat([Buffer.from([0]), b]));
const explicit = (n: number, body: Buffer) => tlv(0xa0 + n, body);
function oid(dotted: string): Buffer {
  const p = dotted.split(".").map(Number);
  const out = [40 * p[0] + p[1]];
  for (const v of p.slice(2)) {
    const enc = [v & 0x7f];
    for (let x = Math.floor(v / 128); x > 0; x = Math.floor(x / 128)) enc.unshift((x & 0x7f) | 0x80);
    out.push(...enc);
  }
  return tlv(0x06, Buffer.from(out));
}
function utcTime(d: Date): Buffer {
  const p = (n: number) => String(n).padStart(2, "0");
  const s = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return tlv(0x17, Buffer.from(s, "ascii"));
}

/** RSA-2048 key + 10-year self-signed certificate (SHA-256), both PEM. */
export function generateSigningKeyPair(commonName: string): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const sha256WithRsa = seq(oid("1.2.840.113549.1.1.11"), nul);
  const name = seq(set(seq(oid("2.5.4.3"), utf8(commonName.slice(0, 64) || "Team Tracker SAML"))));
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x01;
  const now = new Date(Date.now() - 5 * 60_000);
  const until = new Date(now.getTime() + 10 * 365 * 24 * 3600_000);
  const tbs = seq(
    explicit(0, int(Buffer.from([2]))), // v3
    int(serial),
    sha256WithRsa,
    name,
    seq(utcTime(now), utcTime(until)),
    name,
    publicKey.export({ type: "spki", format: "der" }),
  );
  const signature = sign("sha256", tbs, privateKey);
  const der = seq(tbs, sha256WithRsa, bits(signature));
  const cert = toPem(der.toString("base64"));
  // Self-check: parses, and its signature verifies with its own key.
  const x = new X509Certificate(cert);
  if (!x.verify(publicKey)) throw new Error("generated certificate does not verify");
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), cert };
}
