import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { SignupForm } from "@/components/auth/forms";
import { AuthHeading, FormSkeleton } from "@/components/auth/auth-card";
import { needsSetup } from "@/app/setup/state";

export const metadata: Metadata = { title: "Create account" };

export default function SignupPage() {
  return (
    <>
      <AuthHeading
        eyebrow="Get started"
        title="Create your account"
        description="We'll email you a 6-digit code to confirm it's really you."
      />
      <Suspense fallback={<FormSkeleton fields={3} />}>
        <SignupGate />
      </Suspense>
    </>
  );
}

async function SignupGate() {
  if (await getCurrentUser()) redirect("/dashboard");
  if (await needsSetup()) redirect("/setup"); // brand-new install: the first admin is created there
  return <SignupForm />;
}
