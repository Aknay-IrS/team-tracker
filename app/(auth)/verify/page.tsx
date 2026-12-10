import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { MailCheckIcon } from "lucide-react";
import { VerifyForm } from "@/components/auth/forms";
import { FormSkeleton, firstParam } from "@/components/auth/auth-card";

export const metadata: Metadata = { title: "Verify your email" };

export default function VerifyPage(props: PageProps<"/verify">) {
  return (
    <>
      <div className="mb-8 space-y-1.5">
        <span className="mb-5 grid size-10 place-items-center rounded-lg border bg-background text-primary shadow-xs">
          <MailCheckIcon className="size-5" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">Check your inbox</h1>
        <Suspense fallback={<p className="text-sm text-muted-foreground">We sent you a 6-digit code.</p>}>
          <SentTo searchParams={props.searchParams} />
        </Suspense>
      </div>
      <Suspense fallback={<FormSkeleton fields={1} />}>
        <VerifyLoader searchParams={props.searchParams} />
      </Suspense>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        Wrong address?{" "}
        <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
          Start again
        </Link>
      </p>
    </>
  );
}

type SP = PageProps<"/verify">["searchParams"];

async function SentTo({ searchParams }: { searchParams: SP }) {
  const email = firstParam((await searchParams).email, 254);
  return (
    <p className="text-sm leading-relaxed text-muted-foreground">
      {email ? (
        <>
          If an account is waiting for verification, we sent a 6-digit code to{" "}
          <span className="font-medium break-all text-foreground">{email}</span>. It expires in 10 minutes.
        </>
      ) : (
        "Enter the 6-digit code from your email. It expires in 10 minutes."
      )}
    </p>
  );
}

async function VerifyLoader({ searchParams }: { searchParams: SP }) {
  const email = firstParam((await searchParams).email, 254);
  if (!email) {
    return (
      <p className="rounded-lg border border-dashed bg-muted/40 p-4 text-sm text-muted-foreground">
        This link is missing an email address. Open the link from your email, or{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          sign in
        </Link>{" "}
        to get a new code.
      </p>
    );
  }
  return <VerifyForm email={email} />;
}
