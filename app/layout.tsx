import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

// Open-source Google Fonts, self-hosted by next/font (no request to Google at runtime).
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const mono = JetBrains_Mono({ variable: "--font-jetbrains-mono", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Team Tracker", template: "%s · Team Tracker" },
  description: "Daily, weekly and project tasks for your team, encrypted at rest.",
  robots: { index: false, follow: false },
};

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
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${mono.variable} h-full antialiased`}
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: accentScript }} />
      </head>
      <body className="min-h-full">
        <Providers nonce={nonce}>{children}</Providers>
      </body>
    </html>
  );
}
