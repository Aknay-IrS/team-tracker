/**
 * The user guide's content: step-by-step guides, workflows and the glossary. Client-safe (no server imports).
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

export const GUIDES: Guide[] = [
  {
    id: "getting-started",
    home: "/dashboard",
    title: "Getting started",
    summary: "Your first ten minutes: find your way around, set your time zone, and work your first task.",
    audience: "Everyone",
    kind: "use",
    steps: [
      {
        title: "Set your profile and time zone",
        body: "Your day and week roll over at midnight in your own time zone, so set it first.",
        points: [
          "Settings → Profile: your name and time zone (the target button detects it).",
          "Appearance: light, dark or system, and an accent colour (saved on this device).",
          "Notifications: choose what also reaches you by email, phone or chat.",
        ],
        link: { href: "/settings", label: "Open Settings" },
      },
      {
        title: "Know the sidebar",
        points: [
          "Today: your routines, this week's goals and your open tasks.",
          "Inbox: mentions, assignments and updates on tasks you watch.",
          "Tasks: every task you can see, with search and filters.",
          "Projects: boards, backlogs, releases and sprints. The Agile group lists the projects you're on.",
          "Stand-up, Reports and Export: what happened, how it's going, and files to share.",
        ],
      },
      {
        title: "Open Today",
        body: "Check off daily and weekly routines with the circle next to each one. Up next lists your open one-off tasks; change their status from the menu on the right of a row.",
        link: { href: "/dashboard", label: "Open Today" },
      },
      {
        title: "Open a task",
        points: [
          "Click a task's title to open it in the panel on the right.",
          "Change its status, add a checklist, labels, comments (type @ to mention someone) and files, and log time.",
          "Every task has an ID like WEB-12. Press ⌘K (Ctrl+K) anywhere to jump to it.",
        ],
        link: { href: "/tasks", label: "Open Tasks" },
      },
      {
        title: "Get help on any screen",
        body: "Press ? (outside a text box) or click Help in the top bar to open help for the screen you are on. This guide collects all of it in one place.",
      },
    ],
  },
  {
    id: "daily-work",
    home: "/dashboard",
    title: "Your everyday work",
    summary: "Routines, one-off tasks, logging time, and keeping up with your inbox.",
    audience: "Everyone",
    kind: "use",
    steps: [
      {
        title: "Add a routine",
        body: "On Today, use Add daily or Add weekly. Daily routines reset at midnight; weekly ones every Monday. The small bars show the last 7 days or weeks.",
        link: { href: "/dashboard", label: "Open Today" },
      },
      {
        title: "Create a one-off task",
        points: [
          "New task in Tasks or on a project board. Schedule picks one-off, daily or weekly.",
          "Set its type (story, task, bug, epic or sub-task), story points and an estimate (6h, 1h 30m, 2d).",
          "Tasks without a project are personal and use IDs like T-4.",
        ],
        link: { href: "/tasks", label: "Open Tasks" },
      },
      {
        title: "Move it along",
        points: [
          "Drag the card across the project board, or use its ••• menu → Move to.",
          "Mark it Blocked when you are stuck, or add a dependency on the task you are waiting for.",
          "If the project uses a workflow or Definition of Done, some moves need a step first or every check ticked.",
        ],
      },
      {
        title: "Log time",
        body: "From a task's ••• menu (Log time), the clock on its row, or the Time section in its panel. Write 1h 30m or 45m. Hours feed Reports and the stand-up.",
      },
      {
        title: "Clear your inbox",
        body: "Click an item to open its task (it's marked read), or Mark all read. The bell in the top bar shows your unread count.",
        link: { href: "/inbox", label: "Open Inbox" },
      },
    ],
  },
  {
    id: "set-up-project",
    home: "/projects",
    title: "Set up a project",
    summary: "Create a project, add the team, and shape its board: columns, work-in-progress limits, fields and workflow.",
    audience: "Project owner",
    kind: "use",
    steps: [
      {
        title: "Create the project",
        points: [
          "Projects → New project: name, colour, and optionally start and target dates.",
          "The key (like WEB) becomes the prefix of its task IDs; change it later in Manage. You become the owner.",
        ],
        link: { href: "/projects", label: "Open Projects" },
      },
      {
        title: "Add members and groups",
        body: "On the project's Members tab, add people or whole groups. Only members (and admins) can see the project and be assigned its tasks. People added to a group later join too.",
      },
      {
        title: "Choose which sections show",
        body: "Sections switches parts of the project off (Backlog, Releases, Epics, Bugs, Goals…), or shows a section only to some groups or people.",
      },
      {
        title: "Shape the board",
        points: [
          "Columns: rename, add (like Review or QA), reorder or remove. Each column counts as To do, In progress, Blocked or Done, so reports keep working.",
          "Gauge icon on a column: set a work-in-progress limit. The count turns red when the column holds more.",
        ],
      },
      {
        title: "Add fields and a workflow",
        points: [
          "Fields & workflow → Fields: text, number, pick-list, date or yes/no. A field can be required before Done.",
          "Workflow: limit which status moves are allowed, e.g. In progress before Done. Disallowed moves are refused everywhere, including the API.",
        ],
      },
      {
        title: "Bring work in",
        body: "Create tasks on the board or backlog, or ask an admin to import them from Jira, Tuleap, Trello, Asana, Monday or a spreadsheet.",
      },
    ],
  },
  {
    id: "plan-scrum",
    home: "/projects",
    title: "Plan with Scrum",
    summary: "Roles, a ranked backlog, releases, and planning a sprint the team can finish.",
    audience: "Product Owner & Scrum Master",
    kind: "use",
    steps: [
      {
        title: "Set the Scrum roles and rules",
        body: "On the Backlog, Scrum settings sets the Product Owner, Scrum Master, Product Goal and Definition of Done. Turn on Done means Done to stop items reaching Done with checks unticked.",
      },
      {
        title: "Rank the backlog",
        body: "The top backlog is in priority order. Drag rows by the handle, or focus the handle and use the arrow keys. Add stories, tasks, bugs and epics in the add box at the top.",
      },
      {
        title: "Create a release",
        body: "New release (owner or admin), with a start and release date. Drag items from the top backlog onto it, or use ••• → Move to. Putting an epic in a release brings its stories too.",
      },
      {
        title: "Make a sprint inside the release",
        body: "Open the release → Planning → New sprint (1 to 4 weeks, with a goal). Drag items from the release backlog onto the sprint.",
      },
      {
        title: "Check it fits",
        points: [
          "Plan shows the team's recent velocity, each person's days off and focus hours, and warns when the sprint holds more than the team usually finishes.",
          "Estimate together in a task's panel runs planning poker: everyone picks in secret, then Show votes.",
        ],
      },
      {
        title: "Start the sprint",
        body: "Only one sprint can be active at a time. Once it starts the goal is fixed, and adding more work asks first (Add anyway).",
      },
    ],
  },
  {
    id: "run-sprint",
    home: "/projects",
    title: "Run a sprint",
    summary: "Work the taskboard, deal with impediments, and keep an eye on the burndown.",
    audience: "Everyone",
    kind: "use",
    steps: [
      {
        title: "Open the sprint",
        body: "From the Agile group in the sidebar, or the project's Backlog. The sprint page has Overview, Taskboard, and Review & retro.",
        link: { href: "/projects", label: "Open Projects" },
      },
      {
        title: "Work the taskboard",
        body: "One row per item, its tasks as cards across the columns. Drag cards as work moves, add a task to a row in place, and hide finished rows to focus.",
      },
      {
        title: "Clear impediments",
        body: "Overview lists items marked Blocked or waiting on unfinished work, who has them and for how many days. On the Stand-up page, the blocker radar lists tasks blocked or overdue for 2 days or more across your projects.",
        link: { href: "/standup", label: "Open Stand-up" },
      },
      {
        title: "Watch load and burndown",
        points: [
          "Load vs capacity: estimated hours per person against the hours they have. Red means over.",
          "Burndown: work left each day against the ideal line. Burnup: work done against total scope.",
        ],
      },
      {
        title: "Use the stand-up",
        body: "Stand-up writes yesterday, today and blocked for everyone from what they actually did. Copy one person's update or everyone's into chat.",
      },
    ],
  },
  {
    id: "finish-sprint",
    home: "/projects",
    title: "Finish a sprint",
    summary: "Review, retrospective, and completing or cancelling the sprint.",
    audience: "Product Owner & Scrum Master",
    kind: "use",
    steps: [
      {
        title: "Hold the review",
        body: "Review & retro → Review: was the goal met, notes, and what to demo. The sprint report shows committed, added after the start, completed and not completed.",
      },
      {
        title: "Run the retrospective",
        body: "Everyone adds cards to Went well, To improve and Actions, and votes. Make task turns an action into a task in the next planned sprint.",
      },
      {
        title: "Complete the sprint",
        body: "Complete sprint moves unfinished work into the release's next planned sprint, or back to the release backlog. Sprints past their end date complete automatically each morning, and the next planned sprint starts.",
      },
      {
        title: "Or cancel it",
        body: "If the goal no longer makes sense, the Product Owner can cancel the running sprint. Unfinished work returns to the release backlog and the sprint doesn't count towards velocity.",
      },
    ],
  },
  {
    id: "releases-deadlines",
    home: "/projects",
    title: "Releases and deadlines",
    summary: "Know whether a release will ship on time, and ship it with release notes.",
    audience: "Project owner",
    kind: "use",
    steps: [
      {
        title: "Read the forecast",
        body: "Each release shows On track, At risk (within 3 days of its date), Late, or No forecast yet. The forecast uses the team's pace: the average points finished in the last 3 sprints.",
      },
      {
        title: "Use the release charts",
        body: "The release Overview shows burnup and burndown when the release has dates, with the open points, pace and forecast finish day.",
      },
      {
        title: "See every project at once",
        body: "Reports → Timeline of all projects puts every project, release and sprint on one line, with today marked and the overrun shown in red.",
        link: { href: "/reports/timeline", label: "Open Timeline" },
      },
      {
        title: "Ship it",
        body: "Start work marks the release in progress. Mark released ships it and drafts release notes (What's new, Fixed, Not finished) that you can edit or copy. A shipped release is locked until reopened.",
      },
    ],
  },
  {
    id: "reports",
    home: "/reports",
    title: "Reports and sharing",
    summary: "Weekly reports, effort against estimates, velocity, and exports.",
    audience: "Project owner",
    kind: "use",
    steps: [
      {
        title: "Weekly report",
        body: "Reports shows each project's week: completed, in progress, blocked, overdue and new tasks, hours per person, and sprint and goal progress. Download PDF, print, or copy as text. Owners also get it by email every Friday.",
        link: { href: "/reports", label: "Open Reports" },
      },
      {
        title: "Effort and burndown",
        points: [
          "Pick a sprint for its burndown and burnup, in points or hours.",
          "Velocity for the last 8 sprints, cumulative flow, and how many sprints the open work needs.",
          "Estimates against time logged per epic, story, person and type; amber is over 10%.",
          "Project timeline and points done per person per sprint.",
        ],
      },
      {
        title: "Export",
        body: "Excel, CSV, PDF, calendar (.ics), Markdown, JSON or HTML. Exported files are not encrypted, so store them with care; every export is logged.",
        link: { href: "/export", label: "Open Export" },
      },
    ],
  },
  {
    id: "admin",
    home: "/admin",
    title: "Run the workspace",
    summary: "People, groups, menus, import, branding, integrations and the audit log.",
    audience: "Admin",
    kind: "use",
    adminOnly: true,
    steps: [
      {
        title: "Decide who can join",
        body: "Workspace settings: open sign-up, only your email domain, or invite only. For a company workspace choose domain or invite only.",
        link: { href: "/admin/settings", label: "Open Workspace" },
      },
      {
        title: "Invite people and set roles",
        body: "Users → Invite a teammate. They get a code valid for 24 hours. Make admin / Make member changes a role; disable accounts when people leave instead of deleting them.",
        link: { href: "/admin", label: "Open Users" },
      },
      {
        title: "Make groups",
        body: "Groups can be put on projects, and used to show or hide menus and project sections.",
        link: { href: "/admin/groups", label: "Open Groups" },
      },
      {
        title: "Tidy the menus",
        body: "Menus turns sidebar menus off for everyone, or shows them only to some people or groups.",
        link: { href: "/admin/menus", label: "Open Menus" },
      },
      {
        title: "Import from another tracker",
        points: [
          "Source → Connect or upload → Projects → Map → Preview → Import.",
          "In Map, each status dropdown can create a new board column, and each extra spreadsheet column can create a new field.",
          "Names that already exist and duplicate items are flagged; you can still continue.",
          "Undo this import removes everything it created.",
        ],
        link: { href: "/admin/import", label: "Open Import" },
      },
      {
        title: "Connect email, sign-in and chat",
        points: [
          "Integrations: email (Microsoft 365 or SMTP, with Send test email), your own PostgreSQL, and single sign-on (Google, Microsoft, OpenID Connect or SAML).",
          "Chat & reminders: post updates to Slack, Microsoft Teams or Google Chat channels, and send personal reminders.",
          "API & webhooks: let other tools read and update Team Tracker, and be told about changes.",
        ],
        link: { href: "/admin/integrations", label: "Open Integrations" },
      },
      {
        title: "Brand it and keep watch",
        body: "Branding sets the workspace name, logo, colour and a few texts. The audit log records sign-ins and failed sign-ins, account changes, admin actions and exports.",
        link: { href: "/admin/audit", label: "Open Audit log" },
      },
    ],
  },

  // ── Install and deploy ────────────────────────────────────────────────────
  {
    id: "install-onprem",
    title: "On your own servers",
    summary: "Docker Compose on one Linux server with the bundled PostgreSQL. Your data stays on your network.",
    audience: "IT team",
    kind: "install",
    steps: [
      {
        title: "Check the requirements",
        points: [
          "A Linux server (Ubuntu 24.04, Debian 12 or RHEL 9) with Docker Engine 24+ and the Compose plugin.",
          "1 vCPU and 1 GB memory at least; 2 vCPU, 2–4 GB and 20 GB disk for up to ~200 people.",
          "A DNS name (e.g. tracker.example.com) and a TLS certificate, or let Caddy get one.",
          "PostgreSQL 13+ if you use your own; otherwise PostgreSQL 17 comes bundled.",
          "Internet access once to build the image. With no internet, build elsewhere and load the image.",
        ],
      },
      {
        title: "Get the code onto the server",
        body: "Clone the repository (or copy the release archive) and go into the folder.",
        code: "git clone <your repository URL> team-tracker\ncd team-tracker",
      },
      {
        title: "Create the settings file",
        body: "Set at least the address people will use and a database password. Leave DATA_ENCRYPTION_KEY, AUTH_SECRET and CRON_SECRET empty: they are generated on first start.",
        code: "cp .env.example .env\nchmod 600 .env\n# then edit .env:\nAPP_URL=https://tracker.example.com\nPOSTGRES_PASSWORD=$(openssl rand -hex 24)",
      },
      {
        title: "Build and start",
        code: "docker compose up -d --build\ndocker compose logs -f app",
        points: [
          "The log shows NEW SECRETS GENERATED, then the migrations, then First-run setup code: XXXX-XXXX-XXXX.",
          "Back up the secrets file straight away and keep it off the server. Without it the encrypted data can't be read.",
        ],
      },
      {
        title: "Back up the secrets file",
        code: "docker compose cp app:/data/secrets.env ./team-tracker-secrets.env\n# store it in a password manager or vault, then delete it from the server",
      },
      {
        title: "Put HTTPS in front",
        body: "Sign-in needs HTTPS. Uncomment the caddy service in docker-compose.yml and add a Caddyfile (or use nginx / your load balancer). The proxy must overwrite X-Real-IP and X-Forwarded-For.",
        code: "tracker.example.com {\n    reverse_proxy app:3000 {\n        header_up X-Real-IP {remote_host}\n        header_up X-Forwarded-For {remote_host}\n    }\n}",
      },
      {
        title: "Check it's healthy",
        code: "curl -s http://127.0.0.1:3000/api/health\n# {\"ok\":true,\"version\":\"…\",\"db\":\"ok\"}",
      },
      {
        title: "Create the first admin",
        body: "Open APP_URL in a browser. On a new install every page leads to /setup: confirm the address, enter the setup code from the log, and create the admin account. After that /setup is gone.",
      },
      {
        title: "Finish the setup",
        points: [
          "Admin → Integrations: email (Microsoft 365 or your SMTP server), then Send test email. Until then sign-up codes are printed in the app log.",
          "Admin → Workspace: set sign-up to invite only or your email domain.",
          "Invite your team from Admin → Users.",
        ],
      },
    ],
  },
  {
    id: "install-cloud",
    title: "In your own cloud",
    summary: "Your own Vercel account with a hosted PostgreSQL (e.g. Neon). Scales to zero, no machines to look after.",
    audience: "IT team",
    kind: "install",
    steps: [
      {
        title: "Create the database",
        body: "Create a PostgreSQL database (Neon, Supabase, RDS…) in the region nearest your team, and copy the pooled connection string.",
      },
      {
        title: "Generate the secrets",
        body: "Run this three times for DATA_ENCRYPTION_KEY, AUTH_SECRET and CRON_SECRET, and make up a setup code (12+ letters and digits) for SETUP_CODE. Keep them in a password manager. Losing DATA_ENCRYPTION_KEY means losing the data, and it must never change.",
        code: "node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
      },
      {
        title: "Create the Vercel project",
        body: "Import the repository in Vercel (or use the Vercel CLI), and set the environment variables from .env.example: DATABASE_URL, APP_URL, the three secrets and SETUP_CODE. The build applies the database migrations.",
        code: "npm i -g vercel\nvercel link\nvercel deploy --prod",
      },
      {
        title: "Check it and run first-time setup",
        body: "Open /api/health, then the site straight away: /setup creates the first admin with your SETUP_CODE.",
      },
      {
        title: "Add your domain, email and scheduled jobs",
        points: [
          "Vercel → Domains: point your own domain at the project and set APP_URL to it.",
          "Email: set RESEND_API_KEY and EMAIL_FROM, or configure Microsoft 365 / SMTP in Admin → Integrations.",
          "vercel.json runs /api/cron/daily at 03:00 UTC (digests, reports, sprint roll-over). On the free plan that's once a day, so personal reminders all arrive then; for hourly runs use Vercel Pro or call the endpoint hourly with CRON_SECRET.",
        ],
      },
    ],
  },
  {
    id: "install-upgrade",
    title: "Back up and upgrade",
    summary: "Daily backups, restoring, and moving to a new version safely.",
    audience: "IT team",
    kind: "install",
    steps: [
      {
        title: "Back up the database every night",
        code: "# crontab, bundled PostgreSQL\n15 2 * * * cd /opt/team-tracker && docker compose exec -T db sh -c 'pg_dump -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\" --format=custom' > backups/tracker-$(date +\\%F).dump",
        body: "With your own PostgreSQL, use its usual backups (snapshots, point-in-time recovery, pg_dump). Keep the secrets file backed up too.",
      },
      {
        title: "Upgrade",
        body: "Get the new release into the same folder (keep .env and your docker-compose.yml changes), then rebuild. The app backs up the database, applies migrations in one transaction, then starts.",
        code: "git pull\ndocker compose up -d --build\ndocker compose logs -f app",
      },
      {
        title: "If an upgrade fails",
        body: "A failed migration changes nothing. Go back to the previous release files and run docker compose up -d --build again.",
      },
      {
        title: "Restore",
        code: "docker compose stop app\ndocker compose exec -T db sh -c 'dropdb -U \"$POSTGRES_USER\" --force \"$POSTGRES_DB\" && createdb -U \"$POSTGRES_USER\" \"$POSTGRES_DB\"'\ndocker compose exec -T db sh -c 'pg_restore -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\" --no-owner' < backups/tracker-2026-01-31.dump\ndocker compose up -d",
        body: "Restore the secrets file that belongs to the backup first. The full steps are in docs/self-hosting.md.",
      },
    ],
  },
  {
    id: "install-demo",
    title: "A separate demo site",
    summary: "Show people how it looks, with sample data and charts, without exposing your live site or its data.",
    audience: "IT team",
    kind: "install",
    steps: [
      {
        title: "Keep it apart from live",
        points: [
          "A demo is its own install: its own database, its own secrets, its own address (e.g. demo.example.com).",
          "Never copy the live database into it. Use only made-up sample data.",
        ],
      },
      {
        title: "Install it like any other site",
        body: "Follow the on-prem or own-cloud guide with a new database and fresh secrets. A small server or a free database tier is enough.",
      },
      {
        title: "Fill it with sample data",
        body: "Create a few projects, releases and sprints with made-up tasks, or import a sample spreadsheet from Admin → Import. Give tasks points, log some time, and complete a sprint or two so velocity, forecasts and the timeline have something to show. Burndowns fill in day by day while a sprint runs.",
      },
      {
        title: "Lock it down",
        points: [
          "Admin → Workspace: sign-up invite only, so strangers can't make accounts.",
          "Invite one member account for visitors and share its sign-in, or show the demo yourself. Visitors can change demo data, so keep a backup to restore it from.",
          "Leave email, chat and webhooks off so the demo sends nothing.",
        ],
      },
      {
        title: "Link to it",
        body: "Put the demo address and screenshots in the project's README or a public showcase page. The live site stays private.",
      },
    ],
  },
];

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
};

export const WORKFLOWS: Workflow[] = [
  {
    id: "where-work-lives",
    title: "Where work lives",
    summary: "An item moves from the top backlog into a release, then into one of the release's sprints.",
    nodes: [
      { label: "Top backlog", detail: "Open work not planned yet, in priority order." },
      { label: "Release backlog", detail: "In a release (a version you ship), not in a sprint yet." },
      { label: "Sprint", detail: "A 1–4 week box of work inside the release." },
      { label: "Done", detail: "Finished, counted in velocity and the release's progress." },
    ],
    branches: [
      { label: "Back to the release backlog", detail: "Keeps it in the release. Unfinished work goes here when a sprint ends with no next sprint." },
      { label: "Back to the top backlog", detail: "Takes it out of the release." },
    ],
    notes: [
      "An item in a sprint is always in that sprint's release.",
      "Putting an epic in a release brings its stories with it.",
    ],
  },
  {
    id: "scrum-cycle",
    title: "The Scrum cycle",
    summary: "What happens in each sprint, and who does it.",
    nodes: [
      { label: "Refine", detail: "The Product Owner ranks and estimates the backlog." },
      { label: "Plan", detail: "Pick work that fits velocity and capacity; set a sprint goal." },
      { label: "Start", detail: "The goal is fixed. Adding work asks first." },
      { label: "Daily work", detail: "Taskboard, stand-up, impediments, burndown." },
      { label: "Review", detail: "Was the goal met? What to demo." },
      { label: "Retrospective", detail: "Went well, To improve, Actions (which can become tasks)." },
      { label: "Complete", detail: "Unfinished work moves to the next sprint." },
    ],
    loop: "Then the next sprint is planned. Sprints past their end date complete automatically each morning.",
    branches: [{ label: "Cancel", detail: "Only if the goal no longer makes sense. Work returns to the release backlog; no velocity." }],
  },
  {
    id: "task-status",
    title: "A task's status",
    summary: "Every board column counts as one of four statuses.",
    nodes: [
      { label: "To do", detail: "Not started. Columns like Backlog or Ready count here." },
      { label: "In progress", detail: "Being worked on. Columns like Review or QA count here." },
      { label: "Done", detail: "Finished. Needs required fields, and every DoD check if Done means Done is on." },
    ],
    branches: [{ label: "Blocked", detail: "Stuck. Shows as an impediment and on the blocker radar after 2 days." }],
    notes: [
      "A project's workflow can limit moves, e.g. a task must pass In progress before Done.",
      "Work-in-progress limits flag a column holding too much; they warn, they don't block.",
      "A task waiting on another unfinished task shows a Waiting badge.",
    ],
  },
  {
    id: "release-life",
    title: "A release's life",
    summary: "From an idea of a version to shipped release notes.",
    nodes: [
      { label: "Planned", detail: "Created with optional start and release dates." },
      { label: "In progress", detail: "Start work. Sprints run inside it; the forecast updates as sprints finish." },
      { label: "Released", detail: "Mark released drafts release notes and locks it." },
    ],
    branches: [{ label: "Reopen", detail: "Unlocks a shipped release to change what's in it." }],
    notes: ["Forecast: On track, At risk (within 3 days of the date), Late, or No forecast yet."],
  },
  {
    id: "import-flow",
    title: "Importing from another tool",
    summary: "The steps of Admin → Import.",
    nodes: [
      { label: "Source", detail: "Jira Cloud, Tuleap, or a file (Jira CSV, Tuleap export, any CSV / Excel)." },
      { label: "Connect / upload", detail: "Test the connection, or upload the file." },
      { label: "Projects", detail: "Into a new project or an existing one." },
      { label: "Map", detail: "Statuses to columns (or + New board column), people to users, extra columns to fields (or + New field)." },
      { label: "Preview", detail: "Name clashes and duplicates are flagged: skip them or import anyway." },
      { label: "Import", detail: "Runs in steps with a progress bar; pause and resume." },
      { label: "Done", detail: "Counts of what came across. Undo removes it all." },
    ],
  },
  {
    id: "install-flow",
    title: "Installing on-prem",
    summary: "From an empty server to a team using it.",
    nodes: [
      { label: "Server", detail: "Linux with Docker and a DNS name." },
      { label: ".env", detail: "APP_URL and a database password." },
      { label: "docker compose up", detail: "Secrets generated, migrations applied, setup code printed." },
      { label: "Back up secrets", detail: "Copy secrets.env somewhere safe." },
      { label: "HTTPS", detail: "Caddy or your own proxy." },
      { label: "/setup", detail: "Create the first admin with the setup code." },
      { label: "Invite", detail: "Email, sign-up rules, then your team." },
    ],
  },
];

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
  { group: "Work items", term: "Sub-task", text: "A small step under a story or task." },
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
  { group: "Setup", term: "Section", text: "A part of a project (Backlog, Releases, Epics, Bugs, Goals…) that can be switched off or limited to some people." },
  { group: "Setup", term: "Menu rule", text: "Shows or hides a sidebar menu for some people or groups." },
  { group: "Setup", term: "Secrets file", text: "On self-hosted installs, the generated encryption key and other secrets. Without it the data can't be read: back it up." },
  { group: "Setup", term: "Setup code", text: "The one-time code printed in the log of a new install, needed on /setup to create the first admin." },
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
