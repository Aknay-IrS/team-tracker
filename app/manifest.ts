import type { MetadataRoute } from "next";
import { getBrand, iconPath } from "@/lib/brand";

// Web app manifest: lets phones and desktops install Team Tracker to the home
// screen / dock (no app store). Served at /manifest.webmanifest. Follows the
// workspace branding (Admin → Branding), so it is rendered per request.
export const dynamic = "force-dynamic";

const DEFAULT_ICONS: MetadataRoute.Manifest["icons"] = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
  { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const brand = await getBrand();
  const name = brand.name;
  const custom192 = iconPath(brand, 192);
  const custom512 = iconPath(brand, 512);
  const icons: MetadataRoute.Manifest["icons"] =
    custom192 && custom512
      ? [
          { src: custom192, sizes: "192x192", type: "image/png", purpose: "any" },
          { src: custom512, sizes: "512x512", type: "image/png", purpose: "any" },
        ]
      : DEFAULT_ICONS;
  const shortcutIcon = [{ src: custom192 ?? "/icons/icon-192.png", sizes: "192x192", type: "image/png" }];
  return {
    id: "/",
    name,
    short_name: name.length > 12 ? name.split(/\s+/)[0].slice(0, 12) : name,
    description: "Daily, weekly and project tasks for your team.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["productivity", "business"],
    icons,
    shortcuts: [
      { name: "Today", short_name: "Today", url: "/dashboard", icons: shortcutIcon },
      { name: "Tasks", short_name: "Tasks", url: "/tasks", icons: shortcutIcon },
      { name: "Inbox", short_name: "Inbox", url: "/inbox", icons: shortcutIcon },
    ],
  };
}
