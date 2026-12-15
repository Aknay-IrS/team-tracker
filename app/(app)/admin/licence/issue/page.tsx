import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { IssuerPanel } from "@/components/licence/issuer";
import { getCurrentUser } from "@/lib/auth";
import { isLicenceIssuer, issuerEnv, keyMatchesEmbedded, loadRegister, parseSigningKey } from "@/lib/license-issuer";

export const metadata: Metadata = { title: "Issue licences" };

/**
 * Product owner only: exists only where LICENSE_SIGNING_KEY is set, and only
 * for an admin listed in LICENSE_ISSUER_EMAILS. Everyone else gets a 404.
 */
export default async function Page() {
  const user = await getCurrentUser();
  const env = issuerEnv();
  if (!user || !isLicenceIssuer(user, env)) notFound();
  const key = parseSigningKey(env.LICENSE_SIGNING_KEY)!;
  let register: Awaited<ReturnType<typeof loadRegister>> = [];
  let registerError: string | null = null;
  try {
    register = await loadRegister();
  } catch (err) {
    registerError = err instanceof Error ? err.message : "The licence register couldn't be read.";
  }
  return (
    <>
      <PageHeader title="Issue licences" description="Create signed licence keys for client companies. Only you can see this page." />
      <IssuerPanel register={register} registerError={registerError} keyMatches={keyMatchesEmbedded(key)} today={new Date().toISOString().slice(0, 10)} />
    </>
  );
}
