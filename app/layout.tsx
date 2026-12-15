import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Providers } from "@/components/providers";
import { BrandProvider } from "@/components/brand/brand-context";
import { brandMark, getBrand, iconPath } from "@/lib/brand";
import { customAccentCss, DEFAULT_ACCENT, HEX_RE } from "@/lib/brand-color";
import "./globals.css";

// Open-source Google Fonts, self-hosted by next/font (no request to Google at runtime).
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const mono = JetBrains_Mono({ variable: "--font-jetbrains-mono", subsets: ["latin"], display: "swap" });

// Static metadata; generateMetadata() below adds the workspace branding.
const baseMetadata: Metadata = {
  title: { default: "Team Tracker", template: "%s · Team Tracker" },
  description: "Daily, weekly and project tasks for your team, encrypted at rest.",
  robots: { index: false, follow: false },
  // Installed to the iPhone/iPad Home Screen: open full-screen like an app (manifest: app/manifest.ts).
  appleWebApp: { capable: true, title: "Team Tracker", statusBarStyle: "default" },
};

// Workspace branding (Admin → Branding): page title template and, when a custom
// app icon exists, icon links (app/icon.svg etc. stay the defaults).
export async function generateMetadata(): Promise<Metadata> {
  const brand = await getBrand();
  const icon = (size: 32 | 180 | 192) => iconPath(brand, size)!;
  return {
    ...baseMetadata,
    title: { default: brand.name, template: `%s · ${brand.name}` },
    appleWebApp: { ...(baseMetadata.appleWebApp as object), title: brand.name },
    ...(brand.iconVersion && {
      icons: {
        icon: [
          { url: icon(32), sizes: "32x32", type: "image/png" },
          { url: icon(192), sizes: "192x192", type: "image/png" },
        ],
        apple: [{ url: icon(180), sizes: "180x180", type: "image/png" }],
      },
    }),
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#121218" },
  ],
};

// Applies the saved accent before first paint so there is no colour flash.
// The accent id is whitelisted, so a tampered localStorage value can't inject anything.
const accentScript = `try{var a=localStorage.getItem("tt-accent");if(/^(blue|indigo|ocean|teal|forest|amber|rose|graphite)$/.test(a||""))document.documentElement.dataset.accent=a}catch(e){}`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Per-request CSP nonce from proxy.ts (also makes every route dynamic).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Workspace accent = default for everyone; a person's own pick (Settings) still wins.
  const brand = await getBrand();
  const customAccent = HEX_RE.test(brand.accent) ? customAccentCss(brand.accent) : "";
  const workspaceAccent = brand.accent === DEFAULT_ACCENT ? undefined : customAccent ? "custom" : brand.accent;
  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-accent={workspaceAccent}
      className={`${inter.variable} ${mono.variable} h-full antialiased`}
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: accentScript }} />
        {customAccent && <style nonce={nonce} dangerouslySetInnerHTML={{ __html: customAccent }} />}
      </head>
      <body className="min-h-full">
        <Providers nonce={nonce}>
          <BrandProvider value={brandMark(brand)}>{children}</BrandProvider>
        </Providers>
      </body>
    </html>
  );
}
