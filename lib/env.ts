import "server-only";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

type Secrets = { dataKey: Buffer; authSecret: Buffer };

let cached: Secrets | undefined;

function decodeKey(name: string, value: string): Buffer {
  const buf = Buffer.from(value, "base64");
  if (buf.length !== 32) {
    throw new Error(`${name} must be 32 bytes, base64-encoded (got ${buf.length} bytes).`);
  }
  return buf;
}

/**
 * Secrets come from the environment. In development, if they are missing, a
 * random pair is generated once and kept in ./.data/dev-secrets.json so the
 * app works out of the box. Production refuses to start without them.
 */
export function secrets(): Secrets {
  if (cached) return cached;
  let dataKey = process.env.DATA_ENCRYPTION_KEY;
  let authSecret = process.env.AUTH_SECRET;

  if ((!dataKey || !authSecret) && process.env.NODE_ENV !== "production") {
    const file = "./.data/dev-secrets.json";
    let stored: { dataKey?: string; authSecret?: string } = {};
    if (existsSync(file)) stored = JSON.parse(readFileSync(file, "utf8"));
    stored.dataKey ??= randomBytes(32).toString("base64");
    stored.authSecret ??= randomBytes(32).toString("base64");
    mkdirSync("./.data", { recursive: true });
    writeFileSync(file, JSON.stringify(stored, null, 2), { mode: 0o600 });
    dataKey ||= stored.dataKey;
    authSecret ||= stored.authSecret;
  }

  if (!dataKey || !authSecret) {
    throw new Error("DATA_ENCRYPTION_KEY and AUTH_SECRET must be set. See .env.example.");
  }
  cached = {
    dataKey: decodeKey("DATA_ENCRYPTION_KEY", dataKey),
    authSecret: decodeKey("AUTH_SECRET", authSecret),
  };
  return cached;
}

export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const appName = () => process.env.APP_NAME ?? "Team Tracker";
export const adminEmails = () =>
  (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
