import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/forms";
import { AuthHeading } from "@/components/auth/auth-card";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthHeading
        eyebrow="Account recovery"
        title="Reset your password"
        description="Enter the email you sign in with and we'll send you a one-time code."
      />
      <ForgotPasswordForm />
    </>
  );
}
