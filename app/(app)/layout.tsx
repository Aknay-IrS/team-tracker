import { Suspense } from "react";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { AppSidebar, NavGroup, ServerNavLink } from "@/components/app/app-sidebar";
import { FileKeyIcon } from "lucide-react";
import { UserMenu } from "@/components/app/user-menu";
import { HelpPanel } from "@/components/help/help-panel";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { TaskPanelHost } from "@/components/task-panel/task-panel-host";
import { CommandPalette } from "@/components/search/command-palette";
import { InstallPrompt } from "@/components/push/install-prompt";
import { LicenceNotice } from "@/components/licence/licence-notice";
import { BuddyMount } from "@/components/buddy/buddy-mount";
import { getBuddyAllowed } from "@/components/buddy/allowed";
import { isLicenceIssuer } from "@/lib/license-issuer";
import { getCurrentUser } from "@/lib/auth";
import { getBrand } from "@/lib/brand";
import { SidebarGroup, SidebarMenu, SidebarMenuSkeleton } from "@/components/ui/sidebar";
import { AgileNav } from "@/components/app/agile-nav";
import { ProjectSwitcher } from "@/components/app/project-switcher";
import { visibleMenus } from "@/lib/access";
import { MENU_ITEMS } from "@/lib/nav-items";
import { loadAgileNav } from "@/lib/agile-nav";

/**
 * Authenticated shell. The frame (sidebar + header) is static and prerenders;
 * anything that reads the session streams in behind <Suspense>.
 * Each page is responsible for calling requireUser()/requireAdmin() itself.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <SidebarProvider>
      <AppSidebar
        mainSlot={
          <Suspense fallback={<NavSkeleton />}>
            <MainNav />
          </Suspense>
        }
        agileSlot={
          <Suspense fallback={null}>
            <AgileNavSlot />
          </Suspense>
        }
        accountSlot={
          <Suspense fallback={<NavGroup items="account" label="Account" hide={["/why"]} />}>
            <AccountNav />
          </Suspense>
        }
        adminSlot={
          <Suspense fallback={null}>
            <AdminNav />
          </Suspense>
        }
        userSlot={
          <Suspense fallback={<Skeleton className="h-12 w-full rounded-lg" />}>
            <SidebarUser />
          </Suspense>
        }
      />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/75">
          <SidebarTrigger className="-ml-1 text-muted-foreground" />
          <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />
          <span className="truncate text-sm text-muted-foreground">
            <Suspense fallback="Team Tracker">
              <WorkspaceName />
            </Suspense>
          </span>
          <div className="ml-auto flex items-center gap-1">
            <Suspense fallback={null}>
              <ProjectSwitcherSlot />
            </Suspense>
            <CommandPalette />
            <NotificationBell />
            <HelpPanel />
          </div>
        </header>
        <div id="content" className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-6 lg:px-8">
          <LicenceNotice />
          {children}
        </div>
        <TaskPanelHost />
        <InstallPrompt />
        <Suspense fallback={null}>
          <DeskBuddy />
        </Suspense>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** Menu hrefs this person has switched off (Admin → Menus). */
async function hiddenHrefs() {
  const user = await getCurrentUser();
  if (!user) return { user: null, hidden: [] as string[], menus: new Set<string>() };
  const menus = await visibleMenus(user);
  const hidden = MENU_ITEMS.filter((m) => m.href && !menus.has(m.key)).map((m) => m.href);
  return { user, hidden, menus: menus as Set<string> };
}

async function MainNav() {
  const { hidden } = await hiddenHrefs();
  return (
    <>
      <NavGroup items="main" label="My work" hide={hidden} />
      <NavGroup items="team" label="Team" hide={hidden} />
    </>
  );
}

async function AccountNav() {
  const { hidden } = await hiddenHrefs();
  return <NavGroup items="account" label="Account" hide={hidden} />;
}

async function AgileNavSlot() {
  const { user, menus } = await hiddenHrefs();
  if (!user || !menus.has("agile")) return null;
  const { projects } = await loadAgileNav(user);
  return (
    <Suspense fallback={null}>
      <AgileNav projects={projects} isAdmin={user.role === "admin"} />
    </Suspense>
  );
}

/** "Switch to…" in the header; the client part shows it only on a project's pages. */
async function ProjectSwitcherSlot() {
  const { user, menus } = await hiddenHrefs();
  if (!user || !menus.has("agile")) return null;
  const { projects } = await loadAgileNav(user);
  if (!projects.length) return null;
  return (
    <ProjectSwitcher
      projects={projects.map((p) => ({ id: p.id, name: p.name, color: p.color, mine: p.mine, firstSection: p.sections[0]?.key ?? null }))}
    />
  );
}

function NavSkeleton() {
  return (
    <SidebarGroup>
      <SidebarMenu>
        {Array.from({ length: 7 }).map((_, i) => (
          <SidebarMenuSkeleton key={i} showIcon />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}

async function SidebarUser() {
  const user = await getCurrentUser();
  if (!user) return null;
  return <UserMenu user={{ name: user.name, email: user.email, role: user.role }} />;
}

async function AdminNav() {
  const user = await getCurrentUser();
  if (user?.role !== "admin") return null;
  return (
    <>
      {/* The licence issuer's link is built here, on the server, so nobody else's browser ever receives it. */}
      {isLicenceIssuer(user) ? (
        <>
          <NavGroup label="Administration" items="admin" extra={["/admin/licence/issue"]} />
          <ServerNavLink href="/admin/licence/issue" label="Issue licences" icon={<FileKeyIcon />} />
        </>
      ) : (
        <NavGroup label="Administration" items="admin" />
      )}
    </>
  );
}

/** The decorative desk buddy, only when the workspace allows it (Admin → Workspace). */
async function DeskBuddy() {
  return <BuddyMount allowed={await getBuddyAllowed()} />;
}

/** Workspace name from Admin → Branding (falls back to the product name). */
async function WorkspaceName() {
  return (await getBrand()).name;
}
