import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { BrandingForm } from "@/components/branding/branding-form";
import { requireAdmin } from "@/lib/auth";
import { readBrandFresh } from "@/lib/brand";
import { appName } from "@/lib/env";

export const metadata: Metadata = { title: "Branding" };

export default function BrandingPage() {
  return (
    <>
      <PageHeader
        title="Branding"
        description="Your company's name, logo and colour on every page, the sign-in screen and emails."
      />
      <Suspense
        fallback={
          <div className="grid gap-6 lg:grid-cols-5">
            <Skeleton className="h-[40rem] rounded-xl lg:col-span-3" />
            <Skeleton className="h-[28rem] rounded-xl lg:col-span-2" />
          </div>
        }
      >
        <BrandingContent />
      </Suspense>
    </>
  );
}

async function BrandingContent() {
  await requireAdmin();
  const brand = await readBrandFresh();
  return <BrandingForm initial={brand} defaultName={appName()} />;
}
