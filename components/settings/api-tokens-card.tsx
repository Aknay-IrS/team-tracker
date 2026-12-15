import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsSection } from "@/components/settings/settings-section";
import { TokensManager } from "@/components/api/tokens-manager";
import { listMyApiTokens } from "@/app/actions/api-tokens";

/** Settings → API tokens: personal tokens for the public REST API. */
export function ApiTokensCard() {
  return (
    <SettingsSection
      title="API tokens"
      description="Connect your own scripts and tools to Team Tracker. A token acts as you, with your access."
    >
      <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
        <Tokens />
      </Suspense>
    </SettingsSection>
  );
}

async function Tokens() {
  const tokens = await listMyApiTokens();
  return <TokensManager initial={tokens} />;
}
