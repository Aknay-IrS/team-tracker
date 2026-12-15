"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BellIcon,
  DownloadIcon,
  FileBarChartIcon,
  FolderKanbanIcon,
  ImportIcon,
  PlugIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  ScrollTextIcon,
  Settings2Icon,
  SparklesIcon,
  PaletteIcon,
  MessagesSquareIcon,
  WebhookIcon,
  BadgeCheckIcon,
  FileKeyIcon,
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

const NAV = {
  main: [
    { href: "/dashboard", label: "Today", icon: LayoutDashboardIcon },
    { href: "/inbox", label: "Inbox", icon: BellIcon },
    { href: "/tasks", label: "Tasks", icon: ListTodoIcon },
    { href: "/projects", label: "Projects", icon: FolderKanbanIcon },
    { href: "/standup", label: "Stand-up", icon: UsersRoundIcon },
    { href: "/reports", label: "Reports", icon: FileBarChartIcon },
    { href: "/export", label: "Export", icon: DownloadIcon },
  ],
  account: [
    { href: "/settings", label: "Settings", icon: Settings2Icon },
    { href: "/why", label: "Why Team Tracker", icon: SparklesIcon },
  ],
  admin: [
    { href: "/admin", label: "Users", icon: UsersIcon },
    { href: "/admin/settings", label: "Workspace", icon: SlidersHorizontalIcon },
    { href: "/admin/branding", label: "Branding", icon: PaletteIcon },
    { href: "/admin/integrations", label: "Integrations", icon: PlugIcon },
    { href: "/admin/chat", label: "Chat & reminders", icon: MessagesSquareIcon },
    { href: "/admin/api", label: "API & webhooks", icon: WebhookIcon },
    { href: "/admin/import", label: "Import", icon: ImportIcon },
    { href: "/admin/audit", label: "Audit log", icon: ScrollTextIcon },
    { href: "/admin/licence", label: "Licence & support", icon: BadgeCheckIcon },
  ],
  // Product owner only: rendered by the layout when isLicenceIssuer(user).
  owner: [{ href: "/admin/licence/issue", label: "Issue licences", icon: FileKeyIcon }],
};

const ALL_HREFS = Object.values(NAV).flatMap((group) => group.map((i) => i.href));
const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

/** Highlight only the most specific matching link (so /admin/licence/issue doesn't also light up /admin/licence). */
function isActive(pathname: string, href: string) {
  if (href === "/admin") return pathname === "/admin";
  if (!matches(pathname, href)) return false;
  return !ALL_HREFS.some((h) => h.length > href.length && h.startsWith(href + "/") && matches(pathname, h));
}

export function NavGroup({ label, items }: { label?: string; items: keyof typeof NAV }) {
  const pathname = usePathname();
  return (
    <SidebarGroup>
      {label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {NAV[items].map((item) => {
            const active = isActive(pathname, item.href);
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

export function AppSidebar({ adminSlot, userSlot }: { adminSlot: React.ReactNode; userSlot: React.ReactNode }) {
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
        <NavGroup items="main" />
        {adminSlot}
        <NavGroup items="account" label="Account" />
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border">{userSlot}</SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
