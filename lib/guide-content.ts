import "server-only";
import type { Guide, Workflow } from "./guide";

/**
 * The guides and workflows. Server-only: the page sends each person only what they may see
 * (admin and install guides go to admins only), so hidden text never reaches other browsers.
 * Keep it true to what the app does.
 */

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
          "My work: Today, Inbox and My tasks (your personal tasks, not tied to any project).",
          "Team: Projects, Stand-up, Reports and Export.",
          "Project: one project at a time. Under it: Dashboard, Backlog (with the current release and sprint), User Stories, Bugs and Releases.",
          "Inside a project, Switch to… at the top right moves you to another project.",
          "Admins see an Admin button beside the project name for its Administration.",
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
        link: { href: "/tasks", label: "Open My tasks" },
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
          "New task in My tasks makes a personal task: no project, no work type, no story points. Schedule picks one-off, daily or weekly. Personal tasks use IDs like T-4.",
          "New task in a project: set its type (story, task, bug, epic or sub-task), story points and an estimate (6h, 1h 30m, 2d).",
          "In a project, pick where it goes: its parent (the epic or story it belongs to), a release, and a sprint or the backlog. New sprint under Sprint makes one on the spot.",
          "A sub-task always needs a parent: pick the story, task or bug it belongs to.",
        ],
        link: { href: "/tasks", label: "Open My tasks" },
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
    summary: "Create a project, add the team, and set it up in its Administration: columns, fields, workflow and menu sections.",
    audience: "Admin",
    kind: "use",
    steps: [
      {
        title: "Create the project",
        points: [
          "Projects → New project: name, colour, and optionally start and target dates.",
          "The key (like WEB) becomes the prefix of its task IDs; change it later in Administration → Project details. You become the owner.",
          "Everything else about the project is in its Administration: the Admin button beside the project name in the sidebar (admins only).",
        ],
        link: { href: "/projects", label: "Open Projects" },
      },
      {
        title: "Add members and groups",
        body: "In the project's Administration → Members, add people or whole groups. Only members (and admins) can see the project and be assigned its tasks. People added to a group later join too.",
      },
      {
        title: "Choose which sections show",
        body: "Administration → Menu sections switches parts of the project off (Dashboard, Backlog, User Stories, Bugs, Releases), or shows a section only to some groups or people.",
      },
      {
        title: "Shape the board",
        points: [
          "Administration → Statuses and taskboard: add your own statuses (like QA or In review), rename, reorder or remove them. Each counts as To do, In progress, Blocked or Done, so reports keep working.",
          "The eye on each status chooses whether it shows as a column on the sprint and release taskboard. Items in a hidden status are counted under the board.",
          "Gauge icon on a column: set a work-in-progress limit. The count turns red when the column holds more.",
        ],
      },
      {
        title: "Add fields and a workflow",
        points: [
          "Administration → Fields & workflow → Fields: text, number, pick-list, date or yes/no. A field can be required before Done.",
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
        body: "Open the release → Planning → New sprint (1 to 4 weeks, with a goal). Drag items from the release backlog onto the sprint. No release? New sprint is also on the project's Backlog, and in the New task window under Sprint.",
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
        body: "From the sidebar (under Backlog, the current release and its sprint), or the project's Backlog. The sprint page has Overview, Taskboard, and Review & retro.",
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
        title: "Chart bugs and stories",
        body: "In Bugs or User Stories, open the Charts view and choose Add a chart: Pie, Bar, Gantt or Burndown. Charts count what the filters above select. Admins can make a chart for everyone on the project and add it to the project Dashboard from its menu.",
      },
      {
        title: "Shape the project dashboard",
        body: "The Dashboard starts with Project milestones: the roadmap, what's hot (days to go, effort left, open sprints, burnup) and recently closed releases. Admins use Add widget to put project charts beside it, and the arrows and × to move or remove widgets. Anyone can fold a widget away.",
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
    adminOnly: true,
    steps: [
      {
        title: "Check the requirements",
        points: [
          "A Linux server (Ubuntu 24.04, Debian 12 or RHEL 9) with Docker Engine 24+ and the Compose plugin.",
          "1 vCPU and 1 GB memory at least; 2 vCPU, 2–4 GB and 20 GB disk for up to ~200 people.",
          "A DNS name (e.g. tracker.example.com) and a TLS certificate, or let Caddy get one.",
          "PostgreSQL 13+ if you use your own; otherwise PostgreSQL 17 comes bundled.",
          "Internet access once, to download the base images. Nothing is compiled on the server.",
        ],
      },
      {
        title: "Unpack the install kit",
        body: "Copy the install kit you received (a .tar.gz file and its .sha256 checksum) to the server, check it, unpack it and go into the folder. It holds the built app, its Dockerfile, docker-compose.yml, .env.example and INSTALL.md.",
        code: "shasum -a 256 -c team-tracker-*.tar.gz.sha256\ntar -xzf team-tracker-*.tar.gz\ncd team-tracker-*/",
      },
      {
        title: "Create the settings file",
        body: "Set at least the address people will use and a database password. Leave DATA_ENCRYPTION_KEY, AUTH_SECRET and CRON_SECRET empty: they are generated on first start.",
        code: "cp .env.example .env\nchmod 600 .env\n# then edit .env:\nAPP_URL=https://tracker.example.com\nPOSTGRES_PASSWORD=$(openssl rand -hex 24)",
      },
      {
        title: "Start it",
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
        body: "The app container reports healthy once it's up and connected to its database.",
        code: "docker compose ps\n# app   …   Up (healthy)",
      },
      {
        title: "Create the first admin",
        body: "Open APP_URL in a browser. On a new install every page leads to the first-run setup: confirm the address, enter the setup code from the log, and create the admin account. After that the setup page is gone for good.",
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
    adminOnly: true,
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
        body: "Open the site straight away: the first-run setup creates the first admin with your SETUP_CODE.",
      },
      {
        title: "Add your domain, email and scheduled jobs",
        points: [
          "Vercel → Domains: point your own domain at the project and set APP_URL to it.",
          "Email: set RESEND_API_KEY and EMAIL_FROM, or configure Microsoft 365 / SMTP in Admin → Integrations.",
          "vercel.json runs the daily jobs at 03:00 UTC (digests, reports, sprint roll-over). On the free plan that's once a day, so personal reminders all arrive then; for hourly runs use Vercel Pro or an hourly scheduler with CRON_SECRET (see the cloud deploy guide that comes with the app).",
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
    adminOnly: true,
    steps: [
      {
        title: "Back up the database every night",
        code: "# crontab, bundled PostgreSQL\n15 2 * * * cd /opt/team-tracker && docker compose exec -T db sh -c 'pg_dump -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\" --format=custom' > backups/tracker-$(date +\\%F).dump",
        body: "With your own PostgreSQL, use its usual backups (snapshots, point-in-time recovery, pg_dump). Keep the secrets file backed up too.",
      },
      {
        title: "Upgrade",
        body: "Unpack the new install kit, copy your .env (and any docker-compose.yml changes) into its folder, then start it from there. Keep the same Compose project name so the data is reused. The app backs up the database, applies migrations in one transaction, then starts.",
        code: "tar -xzf team-tracker-<new version>.tar.gz\ncp team-tracker-<old version>/.env team-tracker-<new version>/\ncd team-tracker-<new version>/\ndocker compose up -d --build\ndocker compose logs -f app",
      },
      {
        title: "If an upgrade fails",
        body: "A failed migration changes nothing. Go back to the previous kit's folder and run docker compose up -d --build there.",
      },
      {
        title: "Restore",
        code: "docker compose stop app\ndocker compose exec -T db sh -c 'dropdb -U \"$POSTGRES_USER\" --force \"$POSTGRES_DB\" && createdb -U \"$POSTGRES_USER\" \"$POSTGRES_DB\"'\ndocker compose exec -T db sh -c 'pg_restore -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\" --no-owner' < backups/tracker-2026-01-31.dump\ndocker compose up -d",
        body: "Restore the secrets file that belongs to the backup first. The full steps are in the self-hosting guide that comes with the app.",
      },
    ],
  },
  {
    id: "install-demo",
    title: "A separate demo site",
    summary: "Show people how it looks, with sample data and charts, without exposing your live site or its data.",
    audience: "IT team",
    kind: "install",
    adminOnly: true,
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
    adminOnly: true,
    title: "Installing on-prem",
    summary: "From an empty server to a team using it.",
    nodes: [
      { label: "Server", detail: "Linux with Docker and a DNS name." },
      { label: ".env", detail: "APP_URL and a database password." },
      { label: "docker compose up", detail: "Secrets generated, migrations applied, setup code printed." },
      { label: "Back up secrets", detail: "Copy secrets.env somewhere safe." },
      { label: "HTTPS", detail: "Caddy or your own proxy." },
      { label: "First-run setup", detail: "Create the first admin with the setup code." },
      { label: "Invite", detail: "Email, sign-up rules, then your team." },
    ],
  },
];

