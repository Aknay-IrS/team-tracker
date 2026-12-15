"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/rate-limit";
import { appUrl } from "@/lib/env";
import {
  SETTING_KEYS,
  appHost,
  countActiveUsers,
  evaluateLicence,
  fetchUpdateInfo,
  invalidateLicenceCache,
  licenceSummary,
  normaliseToken,
  writeSetting,
  type LicenceStatus,
  type LicenceSummary,
  type UpdateInfo,
} from "@/lib/license";
import { currentVersion } from "@/lib/version";

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const MIN = 60_000;
const changed = () => {
  invalidateLicenceCache();
  revalidatePath("/", "layout");
};

const tokenSchema = z.string().max(8192);

export type LicencePreview = {
  ok: true;
  status: LicenceStatus;
  summary: LicenceSummary | null;
  error: string | null;
  daysLeft: number | null;
  seatsUsed: number;
};

async function evaluate(raw: string) {
  const token = normaliseToken(raw);
  const state = evaluateLicence({ token, host: appHost(appUrl()), activeUsers: await countActiveUsers() });
  return { token, state };
}

/** Validates a pasted licence without saving it. */
export async function previewLicence(raw: unknown): Promise<LicencePreview | Fail> {
  await requireAdmin();
  const parsed = tokenSchema.safeParse(raw);
  if (!parsed.success) return fail("That licence key is too long.");
  const { state } = await evaluate(parsed.data);
  if (state.status === "none") return fail("Paste a licence key.");
  return {
    ok: true,
    status: state.status,
    summary: state.licence ? licenceSummary(state.licence) : null,
    error: state.error,
    daysLeft: state.daysLeft,
    seatsUsed: state.seatsUsed,
  };
}

/**
 * Installs a licence. Only a genuine one (correct signature) can be saved; an
 * expired or other-domain one is accepted with its status shown, since the
 * app keeps working either way.
 */
export async function saveLicence(raw: unknown): Promise<{ ok: true } | Fail> {
  const admin = await requireAdmin();
  if (!(await hit("licence-save", admin.id, 20, 15 * MIN))) return fail("Too many attempts. Wait 15 minutes and try again.");
  const parsed = tokenSchema.safeParse(raw);
  if (!parsed.success) return fail("That licence key is too long.");
  const { token, state } = await evaluate(parsed.data);
  if (!state.licence) return fail(state.error ?? "Paste a licence key.");
  await writeSetting(SETTING_KEYS.token, token);
  const l = state.licence;
  await audit(admin.id, "admin.licence_install", { type: "licence", id: l.id.slice(0, 100) }, `${l.plan}, ${l.seats || "unlimited"} seats, expires ${l.expiresAt ?? "never"}; status ${state.status}`);
  changed();
  return { ok: true };
}

export async function removeLicence(): Promise<{ ok: true } | Fail> {
  const admin = await requireAdmin();
  await writeSetting(SETTING_KEYS.token, null);
  await audit(admin.id, "admin.licence_remove");
  changed();
  return { ok: true };
}

export async function setUpdateCheck(enabled: unknown): Promise<{ ok: true } | Fail> {
  const admin = await requireAdmin();
  if (typeof enabled !== "boolean") return fail("Invalid value.");
  await writeSetting(SETTING_KEYS.updateCheck, enabled ? "1" : "0");
  if (!enabled) await writeSetting(SETTING_KEYS.update, null);
  await audit(admin.id, enabled ? "admin.update_check_on" : "admin.update_check_off");
  changed();
  return { ok: true };
}

/** One plain GET to the update server (works whether or not the daily check is on). */
export async function checkForUpdatesNow(): Promise<{ ok: true; info: UpdateInfo } | Fail> {
  const admin = await requireAdmin();
  if (!(await hit("update-check", admin.id, 10, 15 * MIN))) return fail("Too many checks. Wait a few minutes and try again.");
  const info = await fetchUpdateInfo(currentVersion());
  await writeSetting(SETTING_KEYS.update, JSON.stringify(info));
  changed();
  return { ok: true, info };
}
