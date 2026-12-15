import "server-only";
import pkg from "../package.json";

/**
 * This build's version: package.json "version", plus optional build metadata
 * from the environment (BUILD_SHA, BUILD_DATE) and release info served by
 * GET /api/version (RELEASED_AT, RELEASE_NOTES_URL).
 */
export const currentVersion = (): string => pkg.version;

const clean = (v: string | undefined, max = 100) => {
  const s = (v ?? "").trim();
  return s ? s.slice(0, max) : null;
};

export function versionInfo() {
  const sha = clean(process.env.BUILD_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA, 64);
  return {
    version: currentVersion(),
    buildSha: sha && /^[0-9a-f]{7,64}$/i.test(sha) ? sha.slice(0, 12) : null,
    buildDate: clean(process.env.BUILD_DATE, 40),
    releasedAt: clean(process.env.RELEASED_AT ?? process.env.BUILD_DATE, 40),
    notesUrl: releaseNotesUrl(),
  };
}

function releaseNotesUrl(): string | null {
  const raw = clean(process.env.RELEASE_NOTES_URL, 500);
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export type VersionInfo = ReturnType<typeof versionInfo>;
