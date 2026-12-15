import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MailIcon } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { AuthHeading } from "@/components/auth/auth-card";
import { secretsLocation } from "../state";
import { SetupSteps } from "../steps";
import { BackupKeyStep } from "./backup-key-step";

export const metadata: Metadata = { title: "Finish setup" };

export default async function SetupDonePage() {
  // Only admins see the follow-up steps (and only the file's location, never the key).
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") notFound();
  const { file } = secretsLocation();
  return (
    <>
      <SetupSteps current={2} />
      <AuthHeading
        eyebrow="Admin account created"
        title={`You're in, ${user.name.split(" ")[0]}`}
        description="Two last things before your team joins."
      />
      <div className="space-y-6">
        <section className="rounded-lg border bg-background p-4" aria-labelledby="email-step">
          <h2 id="email-step" className="flex items-center gap-2 text-sm font-semibold">
            <MailIcon className="size-4 text-muted-foreground" aria-hidden />
            Step 3 · Email (optional, recommended)
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Team Tracker emails sign-up codes, invites, password resets and reminders. Until email is set up, those codes are only
            printed in the server log, so new people can&apos;t join on their own.
          </p>
          <Button variant="outline" className="mt-3" asChild>
            <Link href="/admin/integrations">Set up email in Admin → Integrations</Link>
          </Button>
        </section>
        <BackupKeyStep file={file} />
      </div>
    </>
  );
}
