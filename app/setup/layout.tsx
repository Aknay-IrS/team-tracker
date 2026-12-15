import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { HelpPanel } from "@/components/help/help-panel";

export default function SetupLayout({ children }: LayoutProps<"/setup">) {
  return (
    <div className="flex min-h-svh flex-col bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-6">
          <Link href="/" aria-label="Team Tracker home" className="rounded-md">
            <Logo />
          </Link>
          <HelpPanel />
        </div>
      </header>
      <main className="mx-auto w-full max-w-[480px] flex-1 px-6 py-10 sm:py-14">{children}</main>
    </div>
  );
}
