import "server-only";
import sharp from "sharp";
import { appName, appUrl } from "../../env";
import type { StoredTeamsConfig } from "./config";
import { makeZip } from "./zip";

/*
 * Teams app package: manifest.json + color.png (192×192) + outline.png
 * (32×32, white on transparent). IT uploads it in the Teams admin center
 * (or a person adds it with "Upload a custom app").
 */

export const MANIFEST_VERSION = "1.17";

export function buildTeamsManifest(c: Pick<StoredTeamsConfig, "appId" | "revision">) {
  const base = appUrl();
  const host = new URL(base).host;
  const name = appName().slice(0, 30);
  return {
    $schema: `https://developer.microsoft.com/en-us/json-schemas/teams/v${MANIFEST_VERSION}/MicrosoftTeams.schema.json`,
    manifestVersion: MANIFEST_VERSION,
    version: `1.0.${c.revision ?? 0}`,
    id: c.appId,
    developer: {
      name: name,
      websiteUrl: base,
      privacyUrl: base,
      termsOfUseUrl: base,
    },
    name: { short: name, full: `${name} notifications`.slice(0, 100) },
    description: {
      short: `Personal ${name} notifications in Teams.`.slice(0, 80),
      full: `Get your ${name} mentions, assignments and reminders as personal messages in Microsoft Teams. Open the app once and send it any message to connect; your Teams email address must match your ${name} account.`,
    },
    icons: { color: "color.png", outline: "outline.png" },
    accentColor: "#2563EB",
    bots: [
      {
        botId: c.appId,
        scopes: ["personal"],
        supportsFiles: false,
        isNotificationOnly: false,
      },
    ],
    permissions: ["identity"],
    validDomains: [host],
  };
}

// Same artwork as app/icon.svg (inlined so serverless bundles don't need the file).
const COLOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3B82F6"/>
      <stop offset="1" stop-color="#1D4ED8"/>
    </linearGradient>
  </defs>
  <rect width="32" height="32" fill="url(#g)"/>
  <rect x="7" y="7.5" width="18" height="4" rx="2" fill="#fff"/>
  <path d="M10 18.5l4.2 4.2L23 14" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const OUTLINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect x="1.5" y="1.5" width="29" height="29" rx="7" fill="none" stroke="#fff" stroke-width="2"/>
  <rect x="7" y="7.5" width="18" height="4" rx="2" fill="#fff"/>
  <path d="M10 18.5l4.2 4.2L23 14" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

export async function buildTeamsPackage(c: Pick<StoredTeamsConfig, "appId" | "revision">): Promise<Buffer> {
  const color = await sharp(Buffer.from(COLOR_SVG), { density: 576 }).resize(192, 192).png().toBuffer();
  const outline = await sharp(Buffer.from(OUTLINE_SVG), { density: 96 }).resize(32, 32).png().toBuffer();
  return makeZip([
    { name: "manifest.json", data: Buffer.from(JSON.stringify(buildTeamsManifest(c), null, 2)) },
    { name: "color.png", data: color },
    { name: "outline.png", data: outline },
  ]);
}
