import { Suspense } from "react";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { AppSidebar, NavGroup } from "@/components/app/app-sidebar";
import { UserMenu } from "@/components/app/user-menu";
import { getCurrentUser } from "@/lib/auth";

/**
 * Authenticated shell. The frame (sidebar + header) is static and prerenders;
 * anything that reads the session streams in behind <Suspense>.
 * Each page is responsible for calling requireUser()/requireAdmin() itself.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <SidebarProvider>
      <AppSidebar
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
      <SidebarInset>
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />
          <span className="text-sm font-medium text-muted-foreground">Team Tracker</span>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-10">{children}</main>
      </SidebarInset>
    </SidebarProvider>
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
  return <NavGroup label="Administration" items="admin" />;
}
