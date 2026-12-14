import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "@/components/auth/forms";
import { AuthHeading, FormSkeleton, firstParam } from "@/components/auth/auth-card";
import { enabledSsoProviders } from "@/lib/sso/config";
import { ssoErrorMessage } from "@/lib/sso/types";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <>
      <AuthHeading eyebrow="Welcome back" title="Sign in" description="Pick up right where your team left off." />
      <Suspense fallback={<FormSkeleton />}>
        <LoginGate searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function LoginGate({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  // Validate the session (not just the cookie) before bouncing to the app.
  if (await getCurrentUser()) redirect("/dashboard");
  const sp = await searchParams;
  const next = firstParam(sp.next, 512);
  // Only same-origin relative paths are forwarded; the server sanitises again.
  const safe = next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/dashboard";
  const ssoError = ssoErrorMessage(firstParam(sp.sso_error, 20), firstParam(sp.sso, 20));
  return <LoginForm next={safe} sso={await enabledSsoProviders()} ssoError={ssoError} />;
}
