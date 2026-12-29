#!/usr/bin/env node
/*
 * Writes THIRD-PARTY-NOTICES.txt: the name, version, licence and full licence
 * text of every package the running app uses (dev-only tools excluded).
 * The Docker build runs it and copies the file into the image, because the
 * minimal server Next.js produces leaves the packages' own LICENSE files out.
 *
 *   node scripts/third-party-notices.mjs [output-file]
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "THIRD-PARTY-NOTICES.txt";
const lock = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
const licenceName = (l) =>
  typeof l === "string" ? l : Array.isArray(l) ? l.map((x) => x.type ?? x).join(" OR ") : (l?.type ?? "not stated");

const seen = new Map();
for (const [path, meta] of Object.entries(lock)) {
  if (!path || meta.dev || !existsSync(path)) continue; // root, build tools, other platforms' binaries
  const pkg = JSON.parse(readFileSync(join(path, "package.json"), "utf8"));
  const id = `${pkg.name}@${pkg.version}`;
  if (seen.has(id)) continue;
  const files = readdirSync(path).filter((n) => /^(licen[cs]e|copying|notice)/i.test(n));
  const text = files.map((f) => readFileSync(join(path, f), "utf8").trim()).join("\n\n");
  seen.set(id, { id, licence: licenceName(pkg.license ?? pkg.licenses ?? meta.license), home: pkg.homepage ?? pkg.repository?.url ?? pkg.repository ?? "", text });
}

const list = [...seen.values()].sort((a, b) => a.id.localeCompare(b.id));
const lines = [
  "Team Tracker includes the following third-party software.",
  "Each package is used under its own licence, reproduced below.",
  "",
  ...list.map((p) => `- ${p.id}  (${p.licence})`),
  "",
];
for (const p of list) {
  lines.push("=".repeat(78), `${p.id}`, `Licence: ${p.licence}`);
  if (p.home) lines.push(`Source: ${String(p.home).replace(/^git\+/, "")}`);
  lines.push("", p.text || `No licence file is included in this package; its stated licence is: ${p.licence}.`, "");
}
writeFileSync(out, lines.join("\n"));
console.log(`[notices] ${list.length} packages → ${out}`);
