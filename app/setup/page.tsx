import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { appUrl } from "@/lib/env";
import { needsSetup } from "./state";
import { SetupWizard } from "./setup-wizard";

export const metadata: Metadata = { title: "Set up Team Tracker" };

export default async function SetupPage() {
  // Only a brand-new install (no users at all) can be set up. Checked before
  // anything streams, so a finished install answers with a real HTTP 404.
  if (!(await needsSetup())) notFound();
  return <SetupWizard appUrl={appUrl()} needsCode={!!process.env.SETUP_CODE?.trim()} />;
}
