import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getTeamsBotSettings } from "@/app/actions/chat-apps";
import { TeamsBotForm } from "./teams/teams-bot-form";
import { TeamsLogo } from "./teams/logos";

/** Microsoft Teams bot settings (personal messages). Admin-only server component. */
export async function TeamsBotCard() {
  const view = await getTeamsBotSettings();
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="pt-6 pb-5">
        <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
          <TeamsLogo className="size-4" />
          Microsoft Teams personal messages
        </CardTitle>
        <CardDescription>
          A Teams bot sends each person their mentions, assignments and reminders as a private message. It only reads who
          installed it; it can&apos;t see other chats.
        </CardDescription>
      </CardHeader>
      <TeamsBotForm key={view.updatedAt ?? "new"} view={view} />
    </Card>
  );
}
