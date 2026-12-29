/**
 * The user guide's shared types, roles and glossary. Client-safe. The guides and workflows themselves are in
 * lib/guide-content.ts (server-only), so the page can send each person only what they may see.
 * Keep it true to what the app does; the per-screen text lives in lib/help.ts and is shown too.
 */

export type GuideAudience = "Everyone" | "Product Owner & Scrum Master" | "Project owner" | "Admin" | "IT team";

export type GuideStep = {
  title: string;
  body?: string;
  points?: string[];
  /** Commands to copy, shown in a code block. */
  code?: string;
  link?: { href: string; label: string };
};

export type Guide = {
  id: string;
  title: string;
  summary: string;
  audience: GuideAudience;
  /** "use" guides are for using the app; "install" guides are for putting it on a server. */
  kind: "use" | "install";
  adminOnly?: boolean;
  /** The sidebar item the guide mostly happens in, for the "where to click" picture when a step has no link. */
  home?: string;
  steps: GuideStep[];
};

// ── Workflows ───────────────────────────────────────────────────────────────

export type FlowNode = { label: string; detail: string };
export type Workflow = {
  id: string;
  title: string;
  summary: string;
  nodes: FlowNode[];
  /** Shown as a line under the flow when the last step leads back to the first. */
  loop?: string;
  /** Side paths that don't fit the main line. */
  branches?: FlowNode[];
  notes?: string[];
  /** Only admins get it (install and deploy). */
  adminOnly?: boolean;
};

// ── Glossary ────────────────────────────────────────────────────────────────

export type Term = { term: string; text: string; group: "Planning" | "Work items" | "Tracking" | "People and access" | "Setup" };

export const TERMS: Term[] = [
  { group: "Planning", term: "Top backlog", text: "The project's open work that isn't in a release yet, in priority order. The Product Owner ranks it." },
  { group: "Planning", term: "Release", text: "A version you ship, like v1.4, with optional start and release dates. It holds work and the sprints that deliver it." },
  { group: "Planning", term: "Release backlog", text: "Work in a release that isn't in one of its sprints yet." },
  { group: "Planning", term: "Sprint", text: "A 1–4 week time box inside a release. One sprint is active at a time; its goal is fixed once it starts." },
  { group: "Planning", term: "Sprint goal", text: "One sentence on what the sprint should achieve. Editable only while the sprint is planned." },
  { group: "Planning", term: "Product Goal", text: "The longer-term aim for the product, set in Scrum settings." },
  { group: "Planning", term: "Definition of Done (DoD)", text: "Checks every item must meet. Shown as a checklist on each item; with Done means Done on, items can't reach Done until it's ticked." },
  { group: "Planning", term: "Capacity", text: "The hours each person has in a sprint, after days off and focus hours." },
  { group: "Planning", term: "Planning poker", text: "Estimating together: everyone picks points in secret, then the votes are shown." },
  { group: "Planning", term: "Goal", text: "An outcome, like \"Launch new pricing\", that groups tasks. Progress is linked tasks done." },
  { group: "Work items", term: "Epic", text: "A large piece of work holding stories, tasks and bugs." },
  { group: "Work items", term: "Story", text: "Something a user needs, sized in story points. Can hold tasks, bugs and sub-tasks." },
  { group: "Work items", term: "Task", text: "A piece of work. One-off tasks have a status; daily and weekly tasks are routines you check off." },
  { group: "Work items", term: "Bug", text: "Something broken. The Bugs tab lists open and fixed bugs by release." },
  { group: "Work items", term: "Sub-task", text: "A small step under a story, task or bug. It always has a parent." },
  { group: "Work items", term: "Routine", text: "A daily or weekly task. Daily ones reset at midnight in your time zone; weekly ones on Monday." },
  { group: "Work items", term: "Task ID", text: "The project key and a number, like WEB-12. Personal tasks use T, like T-4." },
  { group: "Work items", term: "Dependency", text: "A task this one is waiting on. Shows a Waiting badge and counts as an impediment." },
  { group: "Tracking", term: "Story points", text: "A relative size for work. Points count once, at the highest level that has them." },
  { group: "Tracking", term: "Estimate and remaining", text: "Hours expected (6h, 1h 30m, 2d = 16h). Remaining is the estimate minus time logged unless set by hand." },
  { group: "Tracking", term: "Velocity", text: "Points finished per sprint. Cancelled sprints don't count." },
  { group: "Tracking", term: "Pace", text: "The average points finished in the last 3 completed sprints. Forecasts use it." },
  { group: "Tracking", term: "Forecast", text: "When open work should finish at the current pace: On track, At risk (within 3 days of the date), Late, or No forecast yet." },
  { group: "Tracking", term: "Burndown", text: "Work left each day against an ideal straight line." },
  { group: "Tracking", term: "Burnup", text: "Work done each day against the total scope, so added scope shows." },
  { group: "Tracking", term: "Cumulative flow", text: "How many items were in each status each day, to spot work piling up." },
  { group: "Tracking", term: "Impediment", text: "Something stopping work: an item marked Blocked or waiting on unfinished work." },
  { group: "Tracking", term: "WIP limit", text: "The most items a board column should hold. The count turns red when it's over." },
  { group: "Tracking", term: "Blocker radar", text: "Tasks blocked or overdue for 2 days or more, on the Stand-up page and in owners' morning notices." },
  { group: "People and access", term: "Admin", text: "Sees and manages everything: users, workspace settings, import, audit log." },
  { group: "People and access", term: "Member", text: "Sees the projects they belong to and their own personal tasks." },
  { group: "People and access", term: "Project owner", text: "Created or was given the project. Manages its members, columns, fields, releases and sections." },
  { group: "People and access", term: "Product Owner", text: "Ranks the backlog and can cancel a sprint. Set per project in Scrum settings." },
  { group: "People and access", term: "Scrum Master", text: "Helps the team run Scrum; can plan, start and complete sprints." },
  { group: "People and access", term: "Group", text: "A set of people you can put on projects or use to show and hide menus and sections." },
  { group: "People and access", term: "Watcher", text: "Someone who hears about comments and status changes on a task." },
  { group: "Setup", term: "Board column", text: "A column on a project's board. Each counts as To do, In progress, Blocked or Done." },
  { group: "Setup", term: "Custom field", text: "An extra field on a project's tasks: text, number, pick-list, date or yes/no." },
  { group: "Setup", term: "Workflow", text: "Rules for which status moves are allowed in a project." },
  { group: "Setup", term: "Section", text: "A part of a project (Dashboard, Backlog, User Stories, Bugs, Releases) that an admin can switch off or limit to some people." },
  { group: "Setup", term: "Menu rule", text: "Shows or hides a sidebar menu for some people or groups." },
  { group: "Setup", term: "Secrets file", text: "On self-hosted installs, the generated encryption key and other secrets. Without it the data can't be read: back it up." },
  { group: "Setup", term: "Setup code", text: "The one-time code printed in the log of a new install, needed on the first-run setup page to create the first admin." },
];

// ── Who can do what ─────────────────────────────────────────────────────────

export type Role = {
  id: string;
  name: string;
  /** One line: who this is. */
  who: string;
  /** How someone gets this role. */
  how: string;
  can: string[];
  /** Things people often expect this role to do, but it can't. */
  cannot?: string[];
  guide?: string;
};

/** Plain-language roles, checked against the permission checks in app/actions (canManageProject, canRunSprints…). */
export const ROLES: Role[] = [
  {
    id: "user",
    name: "Everyone",
    who: "You have an account. That's all you need to start.",
    how: "Sign up, or open the invite an admin emailed you.",
    can: [
      "Tick off your daily and weekly habits on Today.",
      "Write your own to-dos that only you can see.",
      "Get a message when someone needs you.",
      "Start a new project. Then it's yours!",
      "Change your name, colours and password.",
    ],
    cannot: ["Look inside projects you're not part of."],
    guide: "getting-started",
  },
  {
    id: "member",
    name: "Project member",
    who: "You're on a team's project, working with others.",
    how: "The project's owner adds you to the team.",
    can: [
      "See all of the project's work.",
      "Add new work: stories, tasks and bugs.",
      "Drag cards from To do to Done.",
      "Put work into a release or a sprint.",
      "Chat in comments and @mention people.",
      "Write down how long things took.",
      "Vote on how big a job is (planning poker).",
      "Add notes when the team looks back on a sprint.",
      "Delete things you made.",
    ],
    cannot: ["Change how the project is set up.", "Start or finish a sprint.", "Change the order of the backlog."],
    guide: "run-sprint",
  },
  {
    id: "owner",
    name: "Project owner",
    who: "You made the project, so you're in charge of it.",
    how: "Create a project, or an admin makes you its owner.",
    can: [
      "Everything a member can.",
      "Rename the project, change its dates, or delete it.",
      "Choose who is on the team.",
      "Add, rename and move board columns.",
      "Set how many cards a column should hold.",
      "Add extra boxes to fill in on tasks, and rules for moving cards.",
      "Pick the Product Owner and the Scrum Master.",
      "Make releases (versions) and mark them shipped.",
      "Set goals for the team.",
      "Sort the backlog and run sprints.",
      "Delete any task in the project.",
      "Get a report every Friday.",
    ],
    cannot: ["Stop a sprint early once there's a Product Owner. That's their job."],
    guide: "set-up-project",
  },
  {
    id: "po",
    name: "Product Owner",
    who: "You decide what the team builds next.",
    how: "The project's owner picks you in Scrum settings.",
    can: [
      "Everything a member can.",
      "Put the backlog in order, most important on top.",
      "Plan sprints: pick the work and write the goal.",
      "Count how many hours each person has.",
      "Start and finish sprints.",
      "Stop a sprint early if its goal no longer makes sense.",
      "Write down how the sprint went.",
    ],
    cannot: ["Change the project's setup, unless you're also its owner."],
    guide: "plan-scrum",
  },
  {
    id: "sm",
    name: "Scrum Master",
    who: "You help the team work well together.",
    how: "The project's owner picks you in Scrum settings.",
    can: [
      "Everything a member can.",
      "Plan sprints: pick the work and write the goal.",
      "Count how many hours each person has.",
      "Start and finish sprints.",
      "Write down how the sprint went.",
    ],
    cannot: ["Sort the backlog or stop a sprint early. The Product Owner does those."],
    guide: "finish-sprint",
  },
  {
    id: "admin",
    name: "Admin",
    who: "You look after the whole place.",
    how: "Another admin makes you one.",
    can: [
      "See every project and change anything in it.",
      "Invite people and choose who is an admin.",
      "Make groups of people.",
      "Show or hide menus for people.",
      "Bring in work from other tools.",
      "Set the logo and colours.",
      "See a list of who did what.",
    ],
    cannot: ["Stop a sprint early when the project has a Product Owner."],
    guide: "admin",
  },
];

/** The quick comparison table: one row per action, ✓ per role (same order as ROLES). */
export const ROLE_TABLE: { action: string; who: ("user" | "member" | "owner" | "po" | "sm" | "admin")[] }[] = [
  { action: "Your own habits and to-dos", who: ["user", "member", "owner", "po", "sm", "admin"] },
  { action: "Start a new project", who: ["user", "member", "owner", "po", "sm", "admin"] },
  { action: "See a project's work", who: ["member", "owner", "po", "sm", "admin"] },
  { action: "Add work, move cards, comment", who: ["member", "owner", "po", "sm", "admin"] },
  { action: "Put work in a release or sprint", who: ["member", "owner", "po", "sm", "admin"] },
  { action: "Vote on sizes, add retro notes", who: ["member", "owner", "po", "sm", "admin"] },
  { action: "Sort the backlog", who: ["owner", "po", "admin"] },
  { action: "Plan, start and finish sprints", who: ["owner", "po", "sm", "admin"] },
  { action: "Stop a sprint early ¹", who: ["po"] },
  { action: "Make and ship releases", who: ["owner", "admin"] },
  { action: "Choose the team, columns and rules", who: ["owner", "admin"] },
  { action: "Pick the Product Owner and Scrum Master", who: ["owner", "admin"] },
  { action: "People, groups, menus, import", who: ["admin"] },
];

export const ROLE_TABLE_NOTE = "¹ If a project has no Product Owner, its owner or an admin can stop a sprint early.";
