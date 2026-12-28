/** Sidebar menus an admin can switch off or limit (scope "app"). Today and Settings always stay. */
export const MENU_ITEMS = [
  { key: "inbox", label: "Inbox", href: "/inbox" },
  { key: "tasks", label: "Tasks", href: "/tasks" },
  { key: "projects", label: "Projects", href: "/projects" },
  { key: "agile", label: "Agile (projects in the sidebar)", href: "" },
  { key: "standup", label: "Stand-up", href: "/standup" },
  { key: "reports", label: "Reports", href: "/reports" },
  { key: "export", label: "Export", href: "/export" },
  { key: "why", label: "Why Team Tracker", href: "/why" },
] as const;
export type MenuKey = (typeof MENU_ITEMS)[number]["key"];

/** Sections of a project (Tuleap calls them services). Each project can switch them off or limit them. */
export const PROJECT_SECTIONS = [
  { key: "board", label: "Board" },
  { key: "backlog", label: "Backlog & sprints" },
  { key: "releases", label: "Releases" },
  { key: "epics", label: "Epics" },
  { key: "bugs", label: "Bugs" },
  { key: "goals", label: "Goals" },
  { key: "recurring", label: "Recurring" },
  { key: "all", label: "All tasks" },
  { key: "members", label: "Members" },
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
