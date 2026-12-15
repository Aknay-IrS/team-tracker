import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getGchatAppSettings } from "@/app/actions/chat-apps";
import { GchatAppForm } from "./gchat/gchat-app-form";
import { GoogleChatLogo } from "./teams/logos";

/** Google Chat app settings (personal messages). Admin-only server component. */
export async function GchatAppCard() {
  const view = await getGchatAppSettings();
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="pt-6 pb-5">
        <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
          <GoogleChatLogo className="size-4" />
          Google Chat personal messages
        </CardTitle>
        <CardDescription>
          A Google Chat app sends each person their mentions, assignments and reminders as a direct message. It only sees
          messages people send to it directly.
        </CardDescription>
      </CardHeader>
      <GchatAppForm key={view.updatedAt ?? "new"} view={view} />
    </Card>
  );
}
