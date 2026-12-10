import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/auth/forms";
import { AuthHeading, FormSkeleton, firstParam } from "@/components/auth/auth-card";

export const metadata: Metadata = { title: "Set a new password" };

export default function ResetPasswordPage(props: PageProps<"/reset-password">) {
  return (
    <>
      <AuthHeading
        eyebrow="Account recovery"
        title="Choose a new password"
        description={
          <>
            Enter the 6-digit code from your email and pick a new password. <strong className="font-medium text-foreground">Invited by an admin?</strong>{" "}
            Use the code from your invitation here to set your first password.
          </>
        }
      />
      <Suspense fallback={<FormSkeleton fields={4} />}>
        <ResetLoader searchParams={props.searchParams} />
      </Suspense>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </>
  );
}

async function ResetLoader({ searchParams }: { searchParams: PageProps<"/reset-password">["searchParams"] }) {
  const email = firstParam((await searchParams).email, 254);
  return <ResetPasswordForm email={email} />;
}
