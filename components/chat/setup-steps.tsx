import type { ChannelKind } from "@/lib/chat/constants";

/** How to create an incoming webhook in each chat tool. */
export function WebhookSteps({ kind }: { kind: ChannelKind }) {
  if (kind === "slack") {
    return (
      <ol className="list-decimal space-y-1.5 pl-4">
        <li>
          Go to <strong>api.slack.com/apps</strong> → <strong>Create New App</strong> → <strong>From scratch</strong>, and pick your
          workspace. (You can reuse the app you create for personal messages.)
        </li>
        <li>
          Open <strong>Incoming Webhooks</strong>, switch it on, then <strong>Add New Webhook to Workspace</strong> and choose the channel.
        </li>
        <li>
          Copy the webhook URL (it starts with <code className="rounded-[4px] bg-muted px-1 text-[11px]">https://hooks.slack.com/services/</code>) and paste it below.
        </li>
      </ol>
    );
  }
  if (kind === "teams") {
    return (
      <ol className="list-decimal space-y-1.5 pl-4">
        <li>
          In Teams, open the channel, click <strong>⋯ → Workflows</strong> (or open the <strong>Workflows</strong> app).
        </li>
        <li>
          Choose the template <strong>Post to a channel when a webhook request is received</strong>, name it, pick the team and channel,
          and click <strong>Add workflow</strong>.
        </li>
        <li>
          Copy the URL it shows (on <code className="rounded-[4px] bg-muted px-1 text-[11px]">…logic.azure.com</code> or{" "}
          <code className="rounded-[4px] bg-muted px-1 text-[11px]">…api.powerplatform.com</code>) and paste it below.
        </li>
        <li>The old &ldquo;Incoming Webhook&rdquo; connectors were retired by Microsoft and are not accepted.</li>
      </ol>
    );
  }
  return (
    <ol className="list-decimal space-y-1.5 pl-4">
      <li>
        In Google Chat, open the space and click its name → <strong>Apps &amp; integrations</strong> → <strong>Webhooks</strong> (needs a
        Google Workspace account).
      </li>
      <li>
        <strong>Add webhook</strong>, name it (e.g. &ldquo;Team Tracker&rdquo;) and save.
      </li>
      <li>
        Copy the URL (it starts with <code className="rounded-[4px] bg-muted px-1 text-[11px]">https://chat.googleapis.com/v1/spaces/</code>) and paste it below.
      </li>
    </ol>
  );
}
