#!/usr/bin/env node
// Creates the licence-signing key pair (Ed25519). Run once, by the product owner only.
//
//   node scripts/license/keygen.mjs [path/to/private.pem]
//
// The PRIVATE key is written to the given path (default ~/team-tracker-license/private.pem),
// readable only by you (chmod 600, folder chmod 700). It is never printed. An existing key
// is never overwritten. The PUBLIC key is printed: paste it into LICENSE_PUBLIC_KEY in
// lib/license.ts. See scripts/license/README.md.

import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const arg = process.argv[2];
if (arg === "-h" || arg === "--help") {
  console.log("Usage: node scripts/license/keygen.mjs [path/to/private.pem]");
  process.exit(0);
}
const target = resolve(arg ?? join(homedir(), "team-tracker-license", "private.pem"));

if (existsSync(target)) {
  console.error(`Refusing to overwrite the existing key at ${target}.`);
  console.error("If you really want a new key pair, move the old one somewhere safe first.");
  process.exit(1);
}

const dir = dirname(target);
if (!existsSync(dir)) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
// "wx": fail if the file appeared in the meantime; mode 600 from the start.
writeFileSync(target, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
chmodSync(target, 0o600);

const pub = publicKey.export({ type: "spki", format: "der" }).toString("base64");
console.log(`Private key written to ${target} (readable only by you).`);
console.log("Back it up offline (password manager or encrypted USB). Never commit or share it.\n");
console.log("Public key — paste into LICENSE_PUBLIC_KEY in lib/license.ts:\n");
console.log(pub);
