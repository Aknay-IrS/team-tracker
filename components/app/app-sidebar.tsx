"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarCheck2Icon,
  DownloadIcon,
  FolderKanbanIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  ScrollTextIcon,
  Settings2Icon,
  SlidersHorizontalIcon,
  UsersIcon,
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

const NAV = {
  main: [
    { href: "/dashboard", label: "Today", icon: LayoutDashboardIcon },
    { href: "/tasks", label: "Tasks", icon: ListTodoIcon },
    { href: "/projects", label: "Projects", icon: FolderKanbanIcon },
    { href: "/export", label: "Export", icon: DownloadIcon },
  ],
  account: [{ href: "/settings", label: "Settings", icon: Settings2Icon }],
  admin: [
    { href: "/admin", label: "Users", icon: UsersIcon },
    { href: "/admin/settings", label: "Workspace", icon: SlidersHorizontalIcon },
    { href: "/admin/audit", label: "Audit log", icon: ScrollTextIcon },
  ],
};

export function NavGroup({ label, items }: { label?: string; items: keyof typeof NAV }) {
  const pathname = usePathname();
  return (
    <SidebarGroup>
      {label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {NAV[items].map((item) => {
            const active =
              item.href === "/admin" ? pathname === "/admin" : pathname === item.href || pathname.startsWith(item.href + "/");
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
  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href="/dashboard">
                <div className="grid aspect-square size-8 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
                  <CalendarCheck2Icon className="size-4" />
                </div>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="font-display text-lg">Team Tracker</span>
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
      <SidebarFooter>{userSlot}</SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
