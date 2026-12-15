"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { saveBuddyAllowed } from "@/components/buddy/allowed";
import type { ActionResult } from "./work";

/** Admin → Workspace: allow or stop the desk buddy for everyone. */
export async function setBuddyAllowed(allowed: boolean): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (typeof allowed !== "boolean") return { ok: false, error: "Invalid setting." };
  await saveBuddyAllowed(allowed);
  await audit(admin.id, "admin.buddy_settings_saved", undefined, `allowed=${allowed}`);
  revalidatePath("/", "layout");
  return { ok: true };
}
