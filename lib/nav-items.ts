/** Sidebar menus an admin can switch off or limit (scope "app"). Today and Settings always stay. */
export const MENU_ITEMS = [
  { key: "inbox", label: "Inbox", href: "/inbox" },
  { key: "tasks", label: "My tasks", href: "/tasks" },
  { key: "projects", label: "Projects", href: "/projects" },
  { key: "agile", label: "Project menu (in the sidebar)", href: "" },
  { key: "standup", label: "Stand-up", href: "/standup" },
  { key: "reports", label: "Reports", href: "/reports" },
  { key: "export", label: "Export", href: "/export" },
  { key: "why", label: "Why Team Tracker", href: "/why" },
] as const;
export type MenuKey = (typeof MENU_ITEMS)[number]["key"];

/** Sections of a project (Tuleap calls them services). Each project can switch them off or limit them. */
export const PROJECT_SECTIONS = [
  { key: "dashboard", label: "Dashboard" },
  { key: "backlog", label: "Backlog" },
  { key: "stories", label: "User Stories" },
  { key: "bugs", label: "Bugs" },
  { key: "releases", label: "Releases" },
] as const;
export type SectionKey = (typeof PROJECT_SECTIONS)[number]["key"];

export const isMenuKey = (v: string): v is MenuKey => MENU_ITEMS.some((m) => m.key === v);
export const isSectionKey = (v: string): v is SectionKey => PROJECT_SECTIONS.some((s) => s.key === v);

/** One item's rule as the admin screens show it. */
export type NavRule = {
  item: string;
  enabled: boolean;
  allow: { kind: "user" | "group"; id: string }[];
  deny: { kind: "user" | "group"; id: string }[];
};

/** Whether one person passes a rule: switched on, on the allow list if there is one, and not hidden from them. */
export function passes(rule: NavRule | undefined, userId: string, groups: Set<string>): boolean {
  if (!rule) return true;
  if (!rule.enabled) return false;
  const hit = (s: { kind: string; id: string }) => (s.kind === "user" ? s.id === userId : groups.has(s.id));
  if (rule.deny.some(hit)) return false;
  return !rule.allow.length || rule.allow.some(hit);
}
