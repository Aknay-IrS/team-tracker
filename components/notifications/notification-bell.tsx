"use client";

import Link from "next/link";
import { BellIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Stub: unread count + popover land with the Notifications agent. */
export function NotificationBell({ className }: { className?: string }) {
  return (
    <Button variant="ghost" size="icon" asChild className={className}>
      <Link href="/inbox" aria-label="Notifications">
        <BellIcon className="size-4 text-muted-foreground" />
      </Link>
    </Button>
  );
}
