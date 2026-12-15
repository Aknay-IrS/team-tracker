#!/usr/bin/env node
// Issues a signed Team Tracker licence key. Product owner only.
//
//   node scripts/license/issue.mjs --key ~/team-tracker-license/private.pem \
//     --licensee "Acme Ltd" --seats 50 --expires 2027-12-31 \
//     [--plan standard] [--domain tracker.acme.com]... [--notes "PO 1234"] [--id ACME-2027]
//
//   Free licence (no charge, still signed by you):
//   node scripts/license/issue.mjs --plan free --licensee "Helping Hands NGO" [--expires 2028-12-31] [--seats 25] [--notes "NGO partner"]
//
//   Lifetime free licence (free, never expires, unlimited seats, cannot be revoked):
//   node scripts/license/issue.mjs --lifetime --licensee "My Company" [--domain host]
//
// Prints only the licence token (TTL1.…) on stdout. --seats 0 = unlimited.
// Paid plans need --seats and --expires. For --plan free, --seats defaults to 0
// (unlimited) and --expires may be left out (or "never") for a licence that never expires.

import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

function usage(msg) {
  if (msg) console.error(`Error: ${msg}\n`);
  console.error(
    'Usage: node scripts/license/issue.mjs --key <private.pem> --licensee "Acme" --seats 50 --expires 2027-12-31 [--plan standard|free] [--domain host]... [--notes text] [--id id]\n' +
      "       --plan free: --seats defaults to 0 (unlimited); --expires is optional (omit or \"never\" = never expires).\n" +
      "       --lifetime: lifetime free licence (plan free, never expires, unlimited seats, perpetual).",
  );
  process.exit(msg ? 1 : 0);
}

const args = { domain: [] };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "-h" || a === "--help") usage();
  if (a === "--lifetime") {
    args.lifetime = true;
    continue;
  }
  if (!a.startsWith("--")) usage(`unexpected argument ${a}`);
  const name = a.slice(2);
  const value = argv[++i];
  if (value === undefined) usage(`${a} needs a value`);
  if (name === "domain") args.domain.push(value);
  else args[name] = value;
}

if (args.lifetime) {
  if (args.plan && args.plan !== "free") usage("--lifetime is always plan free");
  if (args.expires && args.expires !== "never") usage("--lifetime never expires; leave out --expires");
  if (args.seats && args.seats !== "0") usage("--lifetime is always unlimited seats; leave out --seats");
  args.plan = "free";
}
const keyPath = args.key ?? join(homedir(), "team-tracker-license", "private.pem");
if (!args.licensee?.trim()) usage("--licensee is required");
if (args.licensee.length > 200) usage("--licensee is too long");
const plan = (args.plan ?? "standard").trim().toLowerCase();
if (!/^[a-z0-9-]{1,40}$/.test(plan)) usage("--plan must be a short word like standard or free");
const free = plan === "free";
const seats = Number(args.seats ?? (free ? "0" : ""));
if (!Number.isInteger(seats) || seats < 0) usage("--seats must be a whole number (0 = unlimited)");
let expiresAt = null;
if (args.expires === undefined || args.expires === "never") {
  if (!free) usage("--expires is required (only --plan free may never expire)");
} else if (!/^\d{4}-\d{2}-\d{2}$/.test(args.expires) || Number.isNaN(Date.parse(args.expires))) {
  usage("--expires must be a date like 2027-12-31");
} else {
  expiresAt = args.expires;
}
const domains = args.domain.map((d) => d.trim().toLowerCase()).filter(Boolean);
for (const d of domains) if (!/^(\*\.)?[a-z0-9.-]+$/.test(d)) usage(`invalid domain ${d}`);

let privateKey;
try {
  privateKey = createPrivateKey(readFileSync(keyPath));
} catch {
  usage(`could not read the private key at ${keyPath}`);
}
if (privateKey.asymmetricKeyType !== "ed25519") usage("the key is not an Ed25519 private key");

const payload = {
  v: 1,
  id: (args.id ?? `L-${randomUUID().slice(0, 8).toUpperCase()}`).slice(0, 100),
  licensee: args.licensee.trim(),
  ...(domains.length ? { domains } : {}),
  seats,
  plan,
  issuedAt: new Date().toISOString().slice(0, 10),
  expiresAt,
  ...(args.lifetime ? { perpetual: true } : {}),
  ...(args.notes ? { notes: String(args.notes).slice(0, 500) } : {}),
};

const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
const signature = sign(null, Buffer.from(`TTL1.${body}`), privateKey).toString("base64url");
console.error(
  `${args.lifetime ? "Lifetime free licence" : free ? "Free licence" : "Licence"} ${payload.id} for ${payload.licensee}: ${seats || "unlimited"} seats, ${expiresAt ? `expires ${expiresAt}` : "never expires"}.`,
);
console.log(`TTL1.${body}.${signature}`);
