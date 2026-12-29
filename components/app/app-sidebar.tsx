"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BellIcon,
  BookOpenIcon,
  DownloadIcon,
  FileBarChartIcon,
  FolderKanbanIcon,
  ImportIcon,
  PlugIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  ListChecksIcon,
  GroupIcon,
  ScrollTextIcon,
  Settings2Icon,
  SparklesIcon,
  PaletteIcon,
  MessagesSquareIcon,
  WebhookIcon,
  BadgeCheckIcon,
  SlidersHorizontalIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { LogoMark } from "@/components/brand/logo";
import { useBrandMark } from "@/components/brand/brand-context";
import { useHydrated } from "./use-hydrated";

const NAV = {
  main: [
    { href: "/dashboard", label: "Today", icon: LayoutDashboardIcon },
    { href: "/inbox", label: "Inbox", icon: BellIcon },
    { href: "/tasks", label: "My tasks", icon: ListTodoIcon },
  ],
  team: [
    { href: "/projects", label: "Projects", icon: FolderKanbanIcon },
    { href: "/standup", label: "Stand-up", icon: UsersRoundIcon },
    { href: "/reports", label: "Reports", icon: FileBarChartIcon },
    { href: "/export", label: "Export", icon: DownloadIcon },
  ],
  account: [
    { href: "/settings", label: "Settings", icon: Settings2Icon },
    { href: "/guide", label: "User guide", icon: BookOpenIcon },
    { href: "/why", label: "Why Team Tracker", icon: SparklesIcon },
  ],
  admin: [
    { href: "/admin", label: "Users", icon: UsersIcon },
    { href: "/admin/groups", label: "Groups", icon: GroupIcon },
    { href: "/admin/menus", label: "Menus", icon: ListChecksIcon },
    { href: "/admin/settings", label: "Workspace", icon: SlidersHorizontalIcon },
    { href: "/admin/branding", label: "Branding", icon: PaletteIcon },
    { href: "/admin/integrations", label: "Integrations", icon: PlugIcon },
    { href: "/admin/chat", label: "Chat & reminders", icon: MessagesSquareIcon },
    { href: "/admin/api", label: "API & webhooks", icon: WebhookIcon },
    { href: "/admin/import", label: "Import", icon: ImportIcon },
    { href: "/admin/audit", label: "Audit log", icon: ScrollTextIcon },
    { href: "/admin/licence", label: "Licence & support", icon: BadgeCheckIcon },
  ],
};

const ALL_HREFS = Object.values(NAV).flatMap((group) => group.map((i) => i.href));
const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

/**
 * Highlight only the most specific matching link. `extra` are links the server adds for one person only
 * (they never live in this file, so their names and addresses don't reach anyone else's browser).
 */
function isActive(pathname: string, href: string, extra: string[] = []) {
  if (href === "/admin") return pathname === "/admin";
  if (!matches(pathname, href)) return false;
  return ![...ALL_HREFS, ...extra].some((h) => h.length > href.length && h.startsWith(href + "/") && matches(pathname, h));
}

export function NavGroup({ label, items, hide, extra }: { label?: string; items: keyof typeof NAV; hide?: string[]; extra?: string[] }) {
  const hydrated = useHydrated();
  const path = usePathname();
  const pathname = hydrated ? path : ""; // the static shell doesn't know a dynamic page's URL
  return (
    <SidebarGroup>
      {label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {NAV[items].filter((item) => !hide?.includes(item.href)).map((item) => {
            const active = isActive(pathname, item.href, extra);
            return (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                  <Link href={item.href}>
                    <item.icon />
                    <span>{item.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** One sidebar link whose label, address and icon come from the server (for links only some people get). */
export function ServerNavLink({ href, label, icon }: { href: string; label: string; icon: React.ReactNode }) {
  const hydrated = useHydrated();
  const path = usePathname();
  const active = hydrated && matches(path, href);
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={active} tooltip={label}>
              <Link href={href}>
                {icon}
                <span>{label}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

export function AppSidebar({
  mainSlot,
  agileSlot,
  adminSlot,
  accountSlot,
  userSlot,
}: {
  mainSlot: React.ReactNode;
  agileSlot: React.ReactNode;
  adminSlot: React.ReactNode;
  accountSlot: React.ReactNode;
  userSlot: React.ReactNode;
}) {
  const brand = useBrandMark();
  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="h-14 justify-center border-b border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild className="h-10 hover:bg-transparent active:bg-transparent [&_svg]:size-7">
              <Link href="/dashboard">
                <LogoMark className="size-7" />
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate text-[15px] font-semibold tracking-tight" data-testid="sidebar-brand-name">
                    {brand.name}
                  </span>
                  <span className="text-[11px] text-muted-foreground">Workspace</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {mainSlot}
        {agileSlot}
        {adminSlot}
        {accountSlot}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border">{userSlot}</SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
