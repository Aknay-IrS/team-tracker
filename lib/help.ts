// Contextual help content, keyed by route. Client-safe (no server imports).
// Keep every statement true to the app's actual behaviour; when a feature
// changes, update its entry here in the same change.

export type HelpTopic = {
  title: string;
  /** Paragraphs. */
  body?: string[];
  /** Bulleted points, rendered after the paragraphs. */
  points?: string[];
};

export type HelpPage = {
  title: string;
  summary: string;
  topics: HelpTopic[];
  tips?: string[];
};

const TIMEZONE_TIP = "Days or weeks rolling over at the wrong time? Set your time zone in Settings → Profile.";

export type HelpArea = "Your work" | "Projects" | "Reports" | "Account" | "Admin" | "Signing in";

type HelpEntry = {
  match: (path: string) => boolean;
  page: HelpPage;
  /** Where the screen is, for the user guide; null for screens that need an id (a project, a task). */
  href: string | null;
  area: HelpArea;
};

const PAGES: HelpEntry[] = [
  /* ── App ─────────────────────────────────────────────────────────────── */
  {
    match: (p) => p === "/dashboard",
    href: "/dashboard",
    area: "Your work",
    page: {
      title: "Today",
      summary: "Your day at a glance: daily routines, this week's goals, and the one-off tasks assigned to you.",
      topics: [
        {
          title: "Daily and weekly check-ins",
          body: [
            "Daily tasks reset every day at midnight in your time zone. Weekly tasks reset every Monday (weeks run Monday to Sunday).",
          ],
          points: [
            "Click the circle next to a task to check it off for today or this week. Click again to undo.",
            "The small bars show the last 7 days (or weeks). Filled bars are completed periods.",
            "Use Add daily or Add weekly to create a new routine.",
          ],
        },
        {
          title: "The summary strip",
          points: [
            "Daily and Weekly check-ins: how many of your routines are done for the current period.",
            "Open tasks: your one-off tasks that aren't done yet, and how many are open across everything you can see.",
            "Overdue: one-off tasks past their due date that aren't done.",
          ],
        },
        {
          title: "Up next",
          body: [
            "Your open one-off tasks. Change a task's status from the status menu on the right of its row, or click the title to open and edit it.",
          ],
        },
        {
          title: "Team rhythm",
          body: [
            "The share of daily check-ins completed on each of the last 7 days, across the daily tasks you can see. It shows whether routines are being kept up.",
          ],
        },
        {
          title: "Projects",
          body: [
            "Active projects you belong to, with progress: completed one-off tasks out of all one-off tasks in the project.",
          ],
        },
      ],
      tips: [TIMEZONE_TIP],
    },
  },
  {
    match: (p) => p === "/tasks",
    href: "/tasks",
    area: "Your work",
    page: {
      title: "Tasks",
      summary: "Every task you can see, one-off and recurring, across your projects and your personal tasks.",
      topics: [
        {
          title: "Task types",
          points: [
            "One-off: a single piece of work with a status (To do, In progress, Blocked, Done) and an optional due date.",
            "Daily and Weekly: routines you check off each day or week. They don't have a status; they're either done for the current period or not.",
          ],
        },
        {
          title: "Finding tasks",
          points: [
            "Use the tabs to show all tasks or only one type.",
            "Search looks in task titles and notes.",
            "Filter by project, status, priority and assignee. Filters combine.",
            "Filter by label to see tasks tagged with any of the chosen labels.",
            "Turn on Show paused to see recurring tasks that have been paused.",
            "Press ⌘K (Ctrl+K on Windows) anywhere to jump to a task by its ID or title, or to a project, person or page.",
          ],
        },
        {
          title: "Task IDs and the task panel",
          points: [
            "Every task has an ID like WEB-12: the project's key and a number. Personal tasks use T, like T-4.",
            "Click a task's title to open it in a panel on the right. Edit fields, add a checklist, labels, comments and files, log time, and see its full history.",
            "Log time on a one-off task straight from its row: hover it and click the clock (Log time), without opening it.",
            "Use the link icon next to the ID to copy a shareable link to the task.",
          ],
        },
        {
          title: "Editing and bulk changes",
          points: [
            "Tick the checkboxes on the left to select several tasks, then use the toolbar to change their status or delete them.",
            "Deleting is permanent and also removes the task's check-in history.",
          ],
        },
        {
          title: "Pausing a routine",
          body: [
            "Open a daily or weekly task, click Edit, and choose Pause. Paused routines stop appearing in Today and This week, and keep their history. Resume them the same way.",
          ],
        },
        {
          title: "Who can see and change what",
          points: [
            "You see tasks in projects you're a member of, plus personal tasks (no project) that you created or are assigned to. Admins see everything.",
            "In a project, tasks can only be assigned to that project's members.",
            "You can delete tasks you created, or any task in a project you own. Admins can delete any task.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/projects",
    href: "/projects",
    area: "Projects",
    page: {
      title: "Projects",
      summary: "Group related tasks, choose who can see them, and track progress toward a target date.",
      topics: [
        {
          title: "Creating a project",
          points: [
            "Click New project, give it a name and colour, and optionally a start and target date.",
            "You become the project's owner. Add members: only members (and admins) can see the project and be assigned its tasks.",
          ],
        },
        {
          title: "Reading the list",
          points: [
            "Progress: completed one-off tasks out of all one-off tasks. Routines don't count toward progress.",
            "Target date turns amber when it's close and red when it has passed.",
            "Status: Active, On hold, Completed or Archived. Archived projects are hidden from task lists unless you filter for them.",
          ],
        },
        {
          title: "Who can edit a project",
          body: [
            "The owner and admins can rename it, change its status and dates, manage members, or delete it. The owner always stays a member.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => /^\/projects\/[^/]+$/.test(p),
    href: null,
    area: "Projects",
    page: {
      title: "Project",
      summary: "Everything in one project: a board of one-off tasks, its routines, and the full task list.",
      topics: [
        {
          title: "Board",
          points: [
            "One-off tasks are grouped by status: To do, In progress, Blocked and Done.",
            "Drag a card to move it to another column or reorder it. On a phone, press and hold a card first.",
            "With a keyboard, focus a card's grip handle, press Space to pick it up, use the arrow keys to move it, then Space to drop it or Escape to cancel.",
            "You can also open a card's ••• menu and choose Move to.",
            "Log time straight from a task's ••• menu (Log time), without opening it.",
            "Cards show the task type (epic, story, bug or sub-task; plain tasks have no icon), story points, labels, checklist progress, and a Waiting badge when the task is waiting on another task.",
            "Use + at the top of a column, or New task, to add a task to this project.",
            "Click a card's title to open and edit it.",
          ],
        },
        {
          title: "Your own columns",
          body: [
            "The owner or an admin can click Columns to rename, add, reorder or remove board columns, like Review or QA. Each column counts as one of the four statuses (To do, In progress, Blocked, Done), so progress and reports keep working.",
          ],
        },
        {
          title: "Backlog, releases and sprints",
          points: [
            "On the project's Backlog, the top backlog on the left holds open work not planned yet; the releases on the right are what you plan into. Drag an item onto a release, or use its ••• menu → Move to.",
            "Open a release (its name, or Planning) to plan it. Its Planning tab shows the release backlog on the left and the release's sprints on the right. New sprint creates a sprint inside the release; drag items from the release backlog onto a sprint.",
            "An item in a sprint is in that sprint's release. Moving it back to the release backlog keeps it in the release; moving it to the top backlog takes it out.",
            "A release also has Overview (progress, burnup, release notes) and Taskboard. A sprint has Overview (report and burndown), Taskboard, and Review & retro.",
            "Sprints run 1 to 4 weeks; only one can be active at a time. Complete sprint moves unfinished work into the release's next planned sprint, or back to the release backlog if there isn't one. Sprints past their end date complete automatically each morning, and the next planned sprint starts.",
            "Older sprints that aren't in a release show on the Backlog under Sprints without a release. Edit a planned one to put it in a release.",
            "Give tasks story points from a task's ••• menu or its panel. Points count once, at the highest level that has them. Log time straight from the ••• menu.",
            "The burndown chart shows the work remaining each day against an ideal straight line, in story points or hours (the owner or an admin picks which in Reports → Effort and burndown).",
          ],
        },
        {
          title: "Scrum rules the app keeps",
          points: [
            "The sprint goal can be changed only while the sprint is planned. Once it starts the goal is fixed; if it no longer makes sense, the Product Owner can cancel the sprint (Cancel on the running sprint). Unfinished work goes back to the release backlog, and a cancelled sprint doesn't count towards velocity.",
            "Adding an item to a sprint that is already running asks first (Add anyway), since that changes the team's commitment.",
            "Turn on Done means Done in Scrum settings to stop items moving to Done until every Definition of Done check is ticked.",
            "On a board, the owner or an admin can set a work-in-progress limit per column (gauge icon). The count turns red when a column holds more than its limit.",
          ],
        },
        {
          title: "Taskboard and impediments",
          points: [
            "A release or sprint Taskboard has one row per item (story, bug, task), with its tasks and sub-tasks as cards across the status columns. Drag cards between columns; workflow rules still apply. Add a task to a row in place, collapse rows, or hide finished rows.",
            "The sprint Overview lists impediments: items marked Blocked and items waiting on unfinished work, with who has them and for how many days.",
            "It also shows load vs capacity: estimated hours assigned to each person against the hours they have this sprint (from Capacity in sprint planning). Over capacity shows in red with a warning icon.",
          ],
        },
        {
          title: "Forecasts, burnup and timelines",
          points: [
            "Forecasts use the team's pace: the average points finished in the last 3 sprints. Each release shows On track, At risk (within 3 days of its date), Late, or No forecast yet if no sprint has finished.",
            "A release's Overview shows the forecast with its burnup and burndown. Reports → Effort and burndown shows the project burnup from start to target date, with the forecast as a dashed line and the due date marked, plus points done per person per sprint.",
            "Reports → Timeline of all projects puts every project, its releases and its sprints on one time line, with a Today line and the forecast past any date that will be missed.",
          ],
        },
        {
          title: "Scrum",
          points: [
            "Scrum settings (on the Backlog, for the owner or an admin) sets the Product Owner, the Scrum Master, the Product Goal and the Definition of Done.",
            "The backlog is in priority order. The Product Owner (or the owner or an admin) drags rows by the handle to reorder them, or focuses the handle and uses the arrow keys.",
            "Sprints run 1–4 weeks and can have a sprint goal. The Product Owner and Scrum Master can plan, start and complete sprints, as well as the owner and admins.",
            "Plan on a sprint shows the team's recent velocity, each person's days off and focus hours, and warns when the sprint holds more than the team usually finishes.",
            "Review & retro opens the sprint page: a sprint report (committed, added after the start, completed, not completed), the burndown, the sprint review (was the goal met, notes, what to demo) and the retrospective.",
            "In the retrospective everyone adds cards to Went well, To improve and Actions, and votes. Make task turns an action into a task in the next planned sprint.",
            "The Definition of Done shows as a checklist in each story, task and bug. You're warned if something is marked done with items unticked.",
            "Estimate together (in a task's panel) runs planning poker: everyone picks a card in secret, Show votes reveals them, then accept the suggested points or vote again.",
          ],
        },
        {
          title: "Fields and workflow",
          points: [
            "Fields & workflow (project header, for the owner or an admin) adds custom fields to the project's tasks: text, number, pick-list, date or yes/no. A field can be needed before a task is marked Done.",
            "The Workflow tab can limit status moves, for example so a task must go through In progress before Done. Moves that aren't allowed are refused on the board, in the panel and through the API.",
          ],
        },
        {
          title: "Agile menu and creating work where you are",
          points: [
            "The Agile group in the sidebar lists the projects you're on. Open one to jump to its Board, Backlog, Releases, Epics, Bugs, Goals or Members, and to its current releases with their current sprints.",
            "Create work where you stand: the backlog and every sprint have an add box with a kind picker (story, task, bug, epic). A release has New item. An epic has Story, Task and Bug. A story or task's panel has Add under this, under Type and effort.",
            "Members lists who is on the project, added by hand or through a group. Only people on a project can see it and everything in it; admins see every project. The owner or an admin adds and removes people and groups there.",
            "Sections (owner or admin) switches a project's sections off, or shows a section only to some groups or people, or hides it from some.",
          ],
        },
        {
          title: "Releases",
          points: [
            "A release is a version you ship, like v1.4. The owner or an admin creates one with New release and can give it a start and a release date.",
            "New item creates a story, task, bug or epic straight in the release. Add existing puts epics, stories, bugs or tasks already in the project into it.",
            "Children come along, so putting an epic in v1.4 puts its stories in too. You can also pick a release in a task's panel, under Planning.",
            "Each release shows items done, points done, epics and stories done, open and fixed bugs, and the sprints that hold its work. Burnup shows work done each day against everything in the release.",
            "Start work marks a release in progress. Mark released ships it: release notes are drafted from the work that's done (What's new, Fixed, Not finished). Open Release notes to edit, copy or redraft them.",
            "A shipped release is locked. Reopen it to change what's in it.",
          ],
        },
        {
          title: "Epics",
          points: [
            "Epics lists the project's epics, each with how much of the work beneath it is done, its points and any open bugs.",
            "Show items lists the stories, tasks and bugs directly under an epic, each with its own progress. + Story and + Bug create one already under that epic.",
            "New epic creates an epic. Move an existing story under an epic from the story's panel (Parent).",
          ],
        },
        {
          title: "Bugs",
          points: [
            "Bugs lists every bug in the project: open, high or urgent, fixed in the last 30 days and fixed in total.",
            "Filter by open or fixed, and by release, to see what's left before you ship. Report a bug creates one.",
          ],
        },
        {
          title: "Goals",
          body: [
            "A goal groups tasks under an outcome, like \"Launch new pricing\". Create one with New goal, then Add tasks to link the project's tasks. Progress is linked tasks done out of all linked tasks. Mark achieved when it's done.",
          ],
        },
        {
          title: "Recurring and All tasks",
          points: [
            "Recurring lists the project's daily and weekly routines. Check them off here or on Today.",
            "All tasks shows every task in the project as a list.",
            "Log time on a one-off task straight from its row: hover it and click the clock (Log time), without opening it.",
          ],
        },
        {
          title: "The numbers at the top",
          points: [
            "Progress: completed one-off tasks out of all one-off tasks.",
            "Recurring this period: routines checked off today (daily) or this week (weekly).",
            "Blocked: tasks waiting on something. Overdue: tasks past their due date and not done.",
          ],
        },
        {
          title: "Manage and Export",
          points: [
            "Manage (owner or admin) edits the name, key, colour, dates, status and members. The key is the prefix of the project's task IDs, like WEB in WEB-12.",
            "Export downloads this project's tasks in the format you choose.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => /^\/t\/[^/]+$/.test(p),
    href: null,
    area: "Your work",
    page: {
      title: "Task",
      summary: "One task with everything about it. Share this page's link with anyone who can see the task.",
      topics: [
        {
          title: "What's on a task",
          points: [
            "Type and effort: epic, story, task, bug or sub-task; its parent; story points; an estimate in hours; time logged against it; and what's left.",
            "When you create a one-off task you can set its work type, story points and estimate straight away; Schedule picks one-off, daily or weekly.",
            "Estimates accept 6, 6h, 1h 30m or 2d (a day is 8 hours). An epic can hold stories, tasks and bugs; a story can hold tasks, bugs and sub-tasks.",
            "Planning: goal and sprint.",
            "Checklist: small steps. Promote to task turns an item into its own task, linked as a sub-task.",
            "Labels: tags shared across the workspace. Type a new name to create one.",
            "Dependencies: tasks this one is waiting on. A task can't wait on itself or create a loop.",
            "Attachments: files up to 4 MB, stored encrypted.",
            "Time: log time like 1h 30m or 45m against a day.",
            "Comments and activity: discussion, plus an automatic history of every change.",
          ],
        },
        {
          title: "Mentions and watching",
          points: [
            "Type @ in a comment to mention someone who can see the task. They get a notification and, if they've allowed it, an email.",
            "You automatically watch tasks you create, are assigned to, comment on or are mentioned in. Watchers hear about new comments and status changes. Use Watch to follow or unfollow.",
          ],
        },
      ],
      tips: ["Press ⌘K (Ctrl+K) to jump to any task by its ID."],
    },
  },
  {
    match: (p) => p === "/inbox",
    href: "/inbox",
    area: "Your work",
    page: {
      title: "Inbox",
      summary: "Everything that needs your attention: mentions, assignments, and updates on tasks you watch.",
      topics: [
        {
          title: "What you're notified about",
          points: [
            "Someone mentions you in a comment, or assigns a task to you.",
            "New comments and status changes on tasks you watch.",
            "Project owners: tasks stuck as blocked or overdue for 2+ days, and the weekly report.",
            "You're never notified about your own actions.",
          ],
        },
        {
          title: "Using the inbox",
          points: [
            "Click an item to open the task. It's marked as read.",
            "Mark all read clears everything at once.",
            "The bell in the top bar shows your unread count and the latest items.",
          ],
        },
        {
          title: "Emails",
          body: [
            "Mentions and assignments are also emailed straight away, and a daily digest summarises anything unread. Turn either off in Settings → Notifications.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/standup",
    href: "/standup",
    area: "Reports",
    page: {
      title: "Stand-up",
      summary: "Your team's stand-up, written automatically from what everyone actually did. No meeting needed.",
      topics: [
        {
          title: "How it's written",
          points: [
            "Yesterday: tasks completed or moved, comments, routines checked off and time logged on the previous working day. On Mondays it covers Friday to Sunday.",
            "Today: tasks in progress, tasks due today, and daily routines not yet done.",
            "Blocked: tasks marked Blocked, or waiting on another task that isn't done.",
            "It only includes tasks you're allowed to see, and comment text is never shown, only that someone commented.",
          ],
        },
        {
          title: "Blocker radar",
          body: [
            "The strip at the top lists tasks that have been blocked, or overdue, for 2 days or more. Project owners are also notified about them each morning.",
          ],
        },
        {
          title: "Sharing it",
          body: [
            "Use the copy buttons to paste one person's update, or everyone's, into Slack, Teams or email. Pick a different date to see an earlier stand-up, or filter by project.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/reports",
    href: "/reports",
    area: "Reports",
    page: {
      title: "Reports",
      summary: "A weekly report for each project, ready to send to your manager or client, plus effort against estimates and burndown charts.",
      topics: [
        {
          title: "What's in a report",
          points: [
            "Tasks completed, in progress, blocked, overdue and newly created that week (Monday to Sunday).",
            "Hours logged, per person.",
            "Progress of the active sprint (in points) and of the project's goals.",
          ],
        },
        {
          title: "Effort and burndown",
          points: [
            "Pick a sprint to see its burndown (work left each day) and burnup (work done against total scope), in story points or hours.",
            "Velocity shows the points committed and done in each of the last 8 completed sprints, with hours logged.",
            "Flow and forecast shows a cumulative flow chart (how many items were in each status each day for the last 30 days) and how many sprints the open work needs at the team's recent velocity.",
            "Tables compare estimates with time logged for each epic and story (including everything under them), each person and each type. Amber means more than 10% over the estimate.",
            "Took longer than estimated lists the tasks furthest over their estimate.",
            "Remaining is a task's estimate minus time logged, unless someone set it by hand in the task panel. Done tasks have nothing left.",
          ],
        },
        {
          title: "Sharing it",
          points: [
            "Download PDF for a file to attach, Print for paper or Save as PDF, or copy the summary as text.",
            "Every Friday, project owners get an email with the week's summary and a link to the full report.",
          ],
        },
      ],
      tips: ["Hours only appear if your team logs time on tasks (the Time section in the task panel)."],
    },
  },
  {
    match: (p) => p === "/why",
    href: "/why",
    area: "Account",
    page: {
      title: "Why Team Tracker",
      summary: "How Team Tracker differs from large enterprise trackers and self-hosted suites. Anyone can open this page, signed in or not.",
      topics: [
        {
          title: "Reading the table",
          points: [
            "Yes: built in and ready to use.",
            "Partly: possible, but needs setup, a special edition, rules or add-ons.",
            "No: not usually available.",
          ],
        },
        {
          title: "Coming from another tracker",
          body: ["An admin can bring projects across from Admin → Import, preview them first, and undo the whole import if needed."],
        },
      ],
    },
  },
  {
    match: (p) => p === "/export",
    href: "/export",
    area: "Reports",
    page: {
      title: "Export",
      summary: "Download tasks and check-in history to share with your manager or clients, or to keep a record.",
      topics: [
        {
          title: "Building an export",
          points: [
            "1. Choose a format.",
            "2. Choose one project, several, or everything you can see.",
            "3. Narrow it down with filters. An empty filter group includes everything.",
            "4. Pick a date range. It decides which daily and weekly check-ins are included and how completion rates are calculated.",
          ],
        },
        {
          title: "Which format?",
          points: [
            "Excel: a formatted workbook with Tasks, Check-ins and Projects sheets.",
            "CSV: plain rows for any spreadsheet. Choose Tasks or Check-in history.",
            "PDF: a print-ready report grouped by project.",
            "Calendar (.ics): due dates as events for Google, Apple or Outlook Calendar.",
            "Markdown, JSON and HTML: for docs and wikis, scripts, or an emailable report.",
          ],
        },
        {
          title: "Keep exports safe",
          body: [
            "Tasks are encrypted inside the app, but an exported file is not. Store and share it with care. Every export is recorded in the audit log.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/settings",
    href: "/settings",
    area: "Account",
    page: {
      title: "Settings",
      summary: "Your profile, how the app looks on this device, and how you sign in.",
      topics: [
        {
          title: "Profile",
          points: [
            "Your name is shown on tasks and projects.",
            "To change your email address, ask an admin.",
            "Time zone decides when your day and week roll over. Use the target button to detect it automatically.",
          ],
        },
        {
          title: "Appearance",
          body: [
            "Choose light, dark or your system's setting, and an accent colour. These are saved on this device only, so set them again on other devices.",
          ],
        },
        {
          title: "Desk buddy",
          body: [
            "A tiny character that walks along the bottom of the screen every so often, does a short gag and leaves. It never blocks clicks or typing, and it waits while a dialog is open or you are typing.",
            "Under Desk buddy, pick a character, choose how often it appears, or set it to Off. The choice is saved on this device only, and if your device asks for reduced motion it starts Off.",
          ],
        },
        {
          title: "Install the app",
          body: [
            "Team Tracker can sit on your phone's home screen or your computer's dock like any app, with no app store. It opens full-screen and can show notifications.",
          ],
          points: [
            "Android (Chrome, Edge, Samsung Internet): tap Install when the banner appears, or open the browser menu and choose Install app / Add to Home screen.",
            "iPhone and iPad (iOS 16.4 or later): in Safari, tap Share, then Add to Home Screen. Notifications on iPhone only work from the Home Screen app.",
            "Computer (Chrome or Edge): click the install icon at the right of the address bar.",
            "Then turn on Notifications on this device under Notifications. Each phone or browser is turned on separately.",
          ],
        },
        {
          title: "Notifications",
          body: [
            "Everything always lands in your Inbox. Choose what also reaches you by email, on your phone or browser, and in chat.",
          ],
          points: [
            "Mentions and assignments by email: sent straight away. Daily digest: one email with anything unread.",
            "Reminders by email: one email a day with your tasks due tomorrow, due today and overdue, plus daily check-ins you haven't done (weekly ones on Fridays). Paused and done tasks are left out.",
            "Reminder time: the hour your daily reminder arrives, in your own time zone. If your workspace only runs scheduled jobs once a day, it arrives at that time instead.",
            "Phone and browser notifications: mentions, assignments, comments on tasks you follow and your daily reminder, on each device where you've turned them on.",
            "Messages in Slack, Microsoft Teams or Google Chat: shown when an admin has set up a chat app. You're matched by your email address.",
          ],
        },
        {
          title: "Password and sessions",
          points: [
            "Passwords need at least 10 characters, mixing three of: lowercase, uppercase, numbers, symbols.",
            "Changing your password signs you out on every other device.",
            "Lost a device or used a shared computer? Use Sign out other sessions.",
            "After 5 wrong passwords in a row, an account is locked for 15 minutes.",
          ],
        },
        {
          title: "API tokens",
          body: [
            "A personal API token lets your own scripts and tools use Team Tracker's REST API (/api/v1). It acts as you: it sees only the projects and tasks you can see, and can't do admin tasks.",
          ],
          points: [
            "Create one under API tokens: give it a name, pick Read only or Read and write, and when it expires (30, 90 or 365 days, or never).",
            "The token is shown once. Copy it straight away; only a fingerprint of it is stored.",
            "Send it in the Authorization header: Bearer tt_…. Each token can make 600 requests per 10 minutes.",
            "Revoke a token you no longer use, or one that may have leaked. Admins can also revoke any token. Tokens stop working if your account is disabled.",
            "You can have up to 20 tokens. Your admin has the full API reference (docs/api.md).",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/admin",
    href: "/admin",
    area: "Admin",
    page: {
      title: "Users",
      summary: "Add people, set their role, and handle account problems. Only admins see this page.",
      topics: [
        {
          title: "Inviting someone",
          body: [
            "Click Invite a teammate and enter their name and email. They get an email with a code that's valid for 24 hours, and they use it to set their password. If it expires, resend the invite.",
          ],
        },
        {
          title: "Roles",
          points: [
            "Members see projects they belong to and their own personal tasks.",
            "Admins see and manage everything, including users, workspace settings and the audit log. Change a role with Make admin or Make member.",
            "There must always be at least one active admin.",
          ],
        },
        {
          title: "Fixing account problems",
          points: [
            "Locked out after wrong passwords: Unlock.",
            "Never received the sign-up code: Mark email verified.",
            "Lost device or suspected misuse: Sign out everywhere.",
          ],
        },
        {
          title: "Disable or delete?",
          body: [
            "Disable account blocks sign-in immediately and signs the person out, but keeps their account so you can turn it back on with Enable account. Delete removes the account permanently. Prefer disabling when someone leaves. You can't delete yourself or the last admin.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/admin/settings",
    href: "/admin/settings",
    area: "Admin",
    page: {
      title: "Workspace",
      summary: "Workspace-wide settings that apply to everyone. Only admins see this page.",
      topics: [
        {
          title: "Who can sign up",
          points: [
            "Open: anyone with the link can create an account.",
            "Domain only: only email addresses on your company domain can sign up.",
            "Invite only: admins add every account from the Users page.",
          ],
          body: [
            "Any signed-in person can see the names and emails of everyone in the workspace (for assigning tasks), so for a company workspace choose Domain only or Invite only.",
          ],
        },
        {
          title: "Desk buddy",
          body: [
            "Allow desk buddy lets people show a small walking character in their own Settings; turn it off and it never appears for anyone. The change is recorded in the audit log.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/admin/branding",
    href: "/admin/branding",
    area: "Admin",
    page: {
      title: "Branding",
      summary: "Make Team Tracker look like your company's own tool: name, logo, colour and a few texts. Only admins see this page.",
      topics: [
        {
          title: "What changes",
          points: [
            "Workspace name: the sidebar, browser tab titles, emails and PDF reports.",
            "Logo: the sign-in pages, emails and PDF reports. The app icon (sidebar, browser tab, home screen) is made from it unless you upload a square icon.",
            "Brand colour: buttons, links and highlights for everyone who hasn't picked their own accent in Settings.",
            "Sign-in message and email footer: short texts, for example \"Use your company email\" or your company address.",
            "Home page: show the Team Tracker product page at the site address, or go straight to sign-in.",
            "The product page and \"Why Team Tracker\" always keep Team Tracker's own look.",
          ],
        },
        {
          title: "Images",
          points: [
            "PNG, JPEG or WebP, up to 1 MB. SVG isn't accepted because it can contain code.",
            "Every image is checked, resized to at most 512 pixels and saved again as a clean PNG, without its metadata (such as camera or location details).",
            "The logo is public so the sign-in page and emails can show it. Don't upload anything confidential.",
          ],
        },
        {
          title: "Colours",
          body: [
            "Button text is white, so a custom colour must be dark enough to read it (WCAG AA, a contrast of at least 4.5:1). Lighter colours are refused with a message.",
          ],
        },
      ],
      tips: [
        "Changes apply straight away on this server; other servers pick them up within 30 seconds.",
        "Reset to defaults removes your images and brings back the Team Tracker look. Every change is in the audit log.",
      ],
    },
  },
  {
    match: (p) => p === "/admin/chat",
    href: "/admin/chat",
    area: "Admin",
    page: {
      title: "Chat & reminders",
      summary: "Post task updates to team chat channels, send people personal chat messages, and set up daily reminders. Only admins see this page.",
      topics: [
        {
          title: "Channel posts",
          points: [
            "Add channel: pick Slack, Microsoft Teams or Google Chat, paste the channel's incoming-webhook URL (the setup steps are in the form), choose every project or one project, and what to post.",
            "Instant posts: task created, status changed, moved to done, assigned, comment added, task blocked. Daily posts (UTC): due-date list, summary counts, stand-up summary on weekdays, and the weekly report on Fridays.",
            "Posts contain only task keys, titles, project names, status, people's names and a link. Notes and comment text are never posted, and personal tasks never are.",
            "A channel for every project shows task titles from all projects to everyone in that chat channel. Use a project channel when that's not OK.",
            "Use Test to send a test message. Failed deliveries show the error under the channel. Use the switch to pause a channel.",
          ],
        },
        {
          title: "Microsoft Teams",
          body: [
            "Teams' old Incoming Webhook connectors were retired by Microsoft. Create the webhook with the Workflows app instead: template \"Post to a channel when a webhook request is received\". Its URL is on logic.azure.com or api.powerplatform.com.",
          ],
        },
        {
          title: "Personal messages",
          points: [
            "Slack: create your own Slack app with the bot scopes chat:write, users:read, users:read.email and im:write, install it, and paste the Bot User OAuth Token (xoxb-…). Test checks the token and sends you a message.",
            "People are found by email address, so their chat email must match their Team Tracker email.",
            "Microsoft Teams and Google Chat use their own apps; follow the steps on their cards.",
            "Each person can turn chat messages off in Settings → Notifications.",
          ],
        },
        {
          title: "Reminders",
          body: [
            "Once a day, at the hour each person picks (in their own time zone), they get one message listing their tasks due tomorrow, due today and overdue, and recurring check-ins not done yet. It goes by email, phone notification and chat, as each person chooses.",
            "Turn on the stand-up prompt to also remind everyone on weekdays to post their stand-up.",
          ],
        },
        {
          title: "Personal messages in Microsoft Teams",
          points: [
            "In the Azure portal, create an Azure Bot (Single Tenant). Set its messaging endpoint to the URL shown on the card and add the Microsoft Teams channel.",
            "Paste the Microsoft App ID, tenant ID and a client secret into the card, switch it on and save. The secret is stored encrypted and never shown again.",
            "Download the Teams app package and upload it in the Teams admin center (Teams apps → Manage apps). Install it for people with a setup policy, or let them add it.",
            "Each person opens the app in Teams once, or sends it any message. Their Teams email must match an active, verified account here.",
            "Use Send me a test message to check it works. Disconnect removes the settings and everyone's connection.",
          ],
        },
        {
          title: "Personal messages in Google Chat",
          points: [
            "In Google Cloud, enable the Google Chat API and create a service account with a JSON key.",
            "In the Chat API configuration, turn on Receive 1:1 messages, choose HTTP endpoint URL and paste the URL shown on the card. Make the app visible to people in your domain.",
            "Paste the key file and the project number into the card. Set the authentication audience to match the Chat API setting. Add your email domains so only your people can connect.",
            "Each person finds the app in Google Chat and sends it any message. Their Google email must match an active, verified account here.",
          ],
        },
      ],
      tips: [
        "Webhook URLs and tokens are encrypted, never shown again, and saving them asks for your password. Every change is in the audit log.",
        "If your hosting only runs scheduled jobs once a day, reminders arrive once a day at that time instead of at each person's hour.",
      ],
    },
  },
  {
    match: (p) => p === "/admin/integrations",
    href: "/admin/integrations",
    area: "Admin",
    page: {
      title: "Integrations",
      summary: "Keep your data in your own PostgreSQL database, send email through your own service, and let people sign in with Google, Microsoft, any OpenID Connect provider or SAML. Only admins see this page.",
      topics: [
        {
          title: "Using your own database",
          points: [
            "Step 1, Connect: paste your PostgreSQL connection URL. Encrypted connections (TLS) are required unless you explicitly allow otherwise for a private network.",
            "Step 2, Test: checks the server is reachable, is PostgreSQL 13 or newer, and that the account can create tables.",
            "Step 3, Prepare: creates all of Team Tracker's tables in your database.",
            "Step 4, Copy: copies all existing data across and checks every table's row count matches.",
            "Step 5, Switch: from now on the app reads and writes your database. You can switch back at any time.",
            "Every step asks for your password and is recorded in the audit log.",
          ],
        },
        {
          title: "Before you start",
          points: [
            "PostgreSQL only. Your database must accept connections from the app's servers: allow them in your firewall, or use a self-hosted install of Team Tracker inside your network.",
            "Switch during a quiet time: for up to 30 seconds after switching, some requests may still use the old database.",
            "Very large databases may take too long to copy in one go. Contact your developer if the copy times out.",
            "Data stays encrypted in your database with the same key as before.",
          ],
        },
        {
          title: "Using your own email",
          points: [
            "Microsoft 365 / Outlook (recommended for Microsoft 365): register an app in Microsoft Entra, give it the Mail.Send application permission with admin consent, then enter the tenant ID, client ID, client secret and the mailbox to send from.",
            "SMTP: for in-house Exchange, Gmail, Zoho and others. Enter the host, port, security, username, password and from address.",
            "Use Send test email to check it works. It goes to your own address and shows the exact error if something's wrong.",
            "Microsoft has been retiring basic SMTP sign-in for Microsoft 365, so prefer the Microsoft 365 option there.",
          ],
        },
        {
          title: "Single sign-on (Google, Microsoft)",
          points: [
            "Lets people who already have a verified account sign in with their company Google or Microsoft account. It never creates accounts, and disabled, locked or unverified accounts can't use it.",
            "Accounts are matched by email address, so the Google or Microsoft email must be the same as the one used here.",
            "Google: in Google Cloud Console create an OAuth client ID (Web application), add the redirect URI shown on the card, then paste the client ID and secret. Optionally list your company domains so only Google Workspace accounts in them can sign in.",
            "Microsoft: register a single-tenant app in Microsoft Entra with the redirect URI shown on the card, create a client secret, then paste the Application (client) ID, Directory (tenant) ID and secret. List your company domains: this is required.",
            "Check settings confirms the values look right and the provider can be reached. Then try a real sign-in from a private window.",
            "Microsoft client secrets expire. Put a reminder in your calendar to renew it.",
          ],
        },
        {
          title: "Single sign-on (Okta, Auth0, Keycloak and other OpenID Connect)",
          points: [
            "Create a web app (confidential client) in your provider with the redirect URI shown on the card. The card has short guides for Okta, Auth0, Keycloak, OneLogin, JumpCloud, Ping and Authentik.",
            "Enter a display name (the button says “Continue with …”), the issuer URL, client ID and secret. Match the client authentication method (Basic or Post) to your provider's app.",
            "Allowed email domains are required: only addresses in them can sign in, so list only domains your provider controls.",
            "By default the provider must say it verified the email (email_verified). Turn that off only if your provider doesn't send it and you manage every account in those domains.",
            "Changing the issuer or client ID needs the client secret again, so a saved secret is never sent to a different server.",
          ],
        },
        {
          title: "Single sign-on (SAML 2.0: AD FS, Okta, Entra ID, OneLogin, Google Workspace)",
          points: [
            "Give your identity provider this app's entity ID and ACS URL, or its metadata URL / downloaded metadata file. Guides for each provider are on the card.",
            "Then paste your provider's metadata URL or XML into “Fill in from metadata”, or enter its sign-in URL, entity ID and signing certificate by hand. Add a second certificate while your provider rolls over to a new one.",
            "Your provider must send the user's email (as the Name ID in email format, or an attribute you name) and must sign the assertion with SHA-256 or stronger. Encrypted assertions aren't supported: leave encryption off.",
            "Sign-in must start from the sign-in page. Sign-in started from the identity provider's portal is refused.",
            "Turn on “Sign authentication requests” only if your provider requires it; then download the metadata again so it gets this app's certificate.",
          ],
        },
      ],
      tips: ["Saved passwords and secrets are encrypted and never shown again. Leave a secret field blank to keep the saved one."],
    },
  },
  {
    match: (p) => p === "/admin/api",
    href: "/admin/api",
    area: "Admin",
    page: {
      title: "API & webhooks",
      summary: "Connect your company's other tools: they can read and update Team Tracker through the API, and be told about changes through webhooks.",
      topics: [
        {
          title: "Webhooks",
          body: [
            "A webhook sends an HTTPS POST with a JSON body to a URL you control whenever one of the chosen events happens: task created, updated, status changed, assigned or deleted, comment added, project created.",
          ],
          points: [
            "Add webhook: name, URL (https only), events, and optionally one project. Saving asks for your password.",
            "Each webhook has a signing secret, shown once. Every request carries X-TeamTracker-Signature: sha256=HMAC of \"timestamp.body\", so your receiver can check it came from here. Use Roll secret if it leaks.",
            "By default events carry the task key, title, status, priority, assignee, project, due date and a link, but not task notes or comment text. Tick Include content to send those too.",
            "Personal tasks (without a project) are never sent.",
            "Send test event posts a ping right away and shows the result.",
          ],
        },
        {
          title: "Deliveries and retries",
          points: [
            "Events are sent right after the change. A delivery counts as delivered when your URL answers with a 2xx status within 10 seconds. Redirects are not followed.",
            "Failed deliveries are retried after 1 min, 5 min, 30 min, 2 h and 12 h (6 tries in all) by the scheduled job.",
            "After 20 failed deliveries in a row a webhook is turned off and admins get a notification. Fix the receiver, then switch it back on.",
            "Redeliver sends a past event again with the same event id, so your receiver can ignore duplicates. Deliveries are kept for 30 days.",
          ],
        },
        {
          title: "API tokens",
          body: [
            "People create their own tokens in Settings → API tokens. Each token acts as its owner with that person's access, read only or read and write. This list shows every active token; Revoke stops one immediately.",
          ],
        },
      ],
      tips: ["The full API reference with examples is in docs/api.md of your Team Tracker install."],
    },
  },
  {
    match: (p) => p === "/admin/import",
    href: "/admin/import",
    area: "Admin",
    page: {
      title: "Import",
      summary: "Bring tasks over from Jira, Tuleap, Trello, Asana, Monday or any spreadsheet. Only admins see this page.",
      topics: [
        {
          title: "Steps",
          points: [
            "Source: connect Jira Cloud or Tuleap, or upload a file (Jira CSV export, Tuleap tracker export, or any CSV / Excel file).",
            "Connect or upload: test the connection first. Saving an API token or access key asks for your password.",
            "Projects: pick what to import and whether it goes into a new project or an existing one.",
            "Map: match each status to ours and each person to a Team Tracker user. People are matched by email where possible.",
            "Preview: check the first items, then start. The import runs in small steps with a progress bar. You can pause, close the page and resume later.",
          ],
        },
        {
          title: "Making new columns and fields while you map",
          points: [
            "Each status dropdown offers our four statuses, the board columns the destination project already has, and + New board column…. Name the new column and say which status it counts as; it is added to the board when the import runs. A board that only had the standard columns keeps them and gains the new one.",
            "Spreadsheets: columns no built-in field takes are listed under Other columns. Send each to an existing field, to + New field… (text, number, choice list or date), or leave it out. New values in a choice list become choices.",
            "If a name you type already exists (a column or field in the destination project, or two columns going into one field), you see a warning under the dropdown, and once more before the preview. Continue anyway puts the items into what is already there.",
          ],
        },
        {
          title: "Duplicates",
          points: [
            "The preview looks for items whose title is already in the destination project, or appears more than once in what you import, and lists examples.",
            "Choose Skip duplicates and start, or Import anyway. Skipped duplicates are counted in the summary.",
          ],
        },
        {
          title: "What comes across",
          points: [
            "Issues become tasks, with priority, due date, labels, story points, type (story, bug or task) and the original and remaining estimates.",
            "Epics become goals, sprints stay sprints, and sub-tasks become checklist items on their parent.",
            "\"Blocks\" links become dependencies. Comments and attachments up to 4 MB come across from Jira Cloud and Tuleap.",
            "Each task's notes end with where it came from, e.g. \"Imported from ABC-123 (Jira)\", and the original assignee when they weren't matched.",
            "Nobody gets notifications or emails for imported items.",
          ],
        },
        {
          title: "Getting your token or export",
          points: [
            "Jira API token: id.atlassian.com → Security → API tokens.",
            "Jira file: Filters → Export → CSV (all fields). Use this for Jira Server or Data Center.",
            "Tuleap access key: avatar → Preferences → Access keys, with the REST scope.",
            "Tuleap file: open the tracker, then Export.",
          ],
        },
        {
          title: "Running it again, and undo",
          points: [
            "Items imported before are skipped, so you can safely import the same project or file again to pick up new items.",
            "Undo this import deletes everything that import created, including comments people added since. New projects are removed unless someone added their own tasks.",
            "Tokens, access keys and uploaded files are deleted when an import finishes.",
          ],
        },
      ],
      tips: ["CSV files can be any size. Excel files can be up to 4 MB; save bigger ones as CSV."],
    },
  },
  {
    match: (p) => p === "/admin/licence",
    href: "/admin/licence",
    area: "Admin",
    page: {
      title: "Licence & support",
      summary: "Your licence, this copy's version, updates and support. Only admins see this page.",
      topics: [
        {
          title: "Adding your licence",
          points: [
            "Paste the licence key from your supplier (it starts with TTL1.), click Check key to see what it covers, then Install licence.",
            "Use Replace licence when you renew, and Remove to go back to evaluation mode.",
            "Without a licence the copy runs as an evaluation. Everything works.",
          ],
        },
        {
          title: "How licensing works",
          points: [
            "The key is verified on your own server. Nothing is sent anywhere, and there's no remote switch.",
            "The app never locks you out of your data. If a licence expires, admins see a reminder to renew for updates and support, and everyone keeps working.",
            "Seats count every account that isn't disabled. When all seats are in use, new people can't be added until you disable an account or get more seats.",
            "A free licence is a full licence. A lifetime free licence never expires.",
            "Unless your licence is locked to a web address, moving to another server or address needs no new key.",
          ],
        },
        {
          title: "Updates",
          points: [
            "Check for updates is off by default. When on, your server asks once a day which version is the latest and shows admins a notice when there's a newer one.",
            "It's a plain request that sends nothing about you, your people or your data. Check now works even when the switch is off.",
          ],
        },
        {
          title: "Getting support",
          body: [
            "Download diagnostics saves a small file to attach to your support request: version, database type, which integrations are on, licence status and rough sizes. It has no names, emails, task titles, passwords or keys.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/admin/licence/issue",
    href: "/admin/licence/issue",
    area: "Admin",
    page: {
      title: "Issue licences",
      summary: "Create signed licence keys for clients. Only the product owner sees this page.",
      topics: [
        {
          title: "Issuing",
          points: [
            "Fill in the company name, type, seats and expiry, then Preview. Issue asks for your password and shows the key once, with a Copy button.",
            "Paid licences need an expiry date. Free licences can be left without one. A lifetime free licence is free, unlimited and never expires, and can't be revoked.",
            "Lock to web address only if you need to. Without a lock, clients can move servers without a new key.",
          ],
        },
        {
          title: "Register",
          points: [
            "Every licence issued here is kept, encrypted. Search it, filter for free licences, Copy again, or Renew to prefill the form with the same terms.",
            "Each issue is recorded in the audit log, without the key.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/admin/audit",
    href: "/admin/audit",
    area: "Admin",
    page: {
      title: "Audit log",
      summary: "A record of security-relevant activity, for spotting problems and answering \"who did what, when\".",
      topics: [
        {
          title: "What's recorded",
          points: [
            "Sign-ins, failed sign-ins and account lockouts, with the IP address.",
            "Sign-ups, email verification, password changes and resets.",
            "Admin actions: invites, role and status changes, user actions, workspace settings.",
            "Project creation and deletion, task deletion, and every export.",
          ],
        },
        {
          title: "Reading it",
          points: [
            "Times are shown in your local time.",
            "Use the filter to focus on one kind of event.",
            "Many failed sign-ins for one account, or from one IP address, can mean someone is guessing passwords.",
          ],
        },
      ],
    },
  },

  /* ── Sign-in pages ───────────────────────────────────────────────────── */
  {
    match: (p) => p === "/admin/groups",
    href: "/admin/groups",
    area: "Admin",
    page: {
      title: "Groups",
      summary: "Groups of people you can put on projects, or use to show and hide menus and project sections.",
      topics: [
        {
          title: "Making a group",
          points: [
            "New group: give it a name and add people. A person can be in several groups.",
            "Put a group on a project from the project's Members tab: everyone in it becomes a member, and people added to the group later join too.",
            "Removing someone from the group takes them off its projects, unless they were also added to the project by hand.",
          ],
        },
        {
          title: "Where groups are used",
          points: [
            "Admin → Menus: show a sidebar menu only to some groups, or hide it from them.",
            "A project's Sections: show a section (Backlog, Releases, Bugs…) only to some groups.",
            "Deleting a group takes its people off the projects they were on only through it.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/admin/menus",
    href: "/admin/menus",
    area: "Admin",
    page: {
      title: "Menus",
      summary: "Turn sidebar menus on or off for everyone, or show them only to some people or groups.",
      topics: [
        {
          title: "Rules",
          points: [
            "Each menu (Inbox, Tasks, Projects, Agile, Stand-up, Reports, Export, Why) can be switched off for everyone.",
            "Or show it only to chosen people and groups, or hide it from some of them.",
            "Someone who can't see a menu can't open its page either: typing its address takes them to Today.",
            "Admins always see every menu.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => /^\/projects\/[^/]+\/releases\/[^/]+$/.test(p),
    href: null,
    area: "Projects",
    page: {
      title: "Release",
      summary: "One release (a version you ship): plan its sprints, follow its progress and forecast, and work its taskboard.",
      topics: [
        {
          title: "Planning",
          points: [
            "Left: the release backlog, the release's work not in a sprint yet. Right: its sprints.",
            "New sprint makes a sprint inside this release. Drag items from the release backlog onto a sprint, or use an item's ••• menu → Move to.",
            "Adding to a sprint that is already running asks first (Add anyway).",
          ],
        },
        {
          title: "Overview",
          points: [
            "Will it ship on time?: open points, the team's pace, the forecast finish day and the release date, with On track, At risk, Late or No forecast yet.",
            "Burnup (work done each day against everything in the release) and burndown (work left each day), when the release has dates.",
            "The release card: counts, items, Start work, Mark released and release notes.",
          ],
        },
        {
          title: "Taskboard",
          points: [
            "One row per item, its tasks as cards across the status columns. Drag cards to move them; workflow rules apply.",
            "Add task adds a task under that row's item. Hide finished rows to focus on what's left.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => /^\/projects\/[^/]+\/sprints\/[^/]+$/.test(p),
    href: null,
    area: "Projects",
    page: {
      title: "Sprint",
      summary: "One sprint: its goal, progress, impediments and team load, its taskboard, and the review and retrospective.",
      topics: [
        {
          title: "Overview",
          points: [
            "The sprint goal can be edited while the sprint is planned; it is fixed once the sprint starts.",
            "Sprint report (committed, added after the start, completed, not completed), burndown and burnup.",
            "Impediments: items marked Blocked or waiting on unfinished work, who has them and for how long.",
            "Load vs capacity: estimated hours assigned to each person against the hours they have this sprint.",
          ],
        },
        {
          title: "Taskboard",
          points: ["One row per item in the sprint, its tasks and sub-tasks as cards. Drag cards across columns; add a task to a row in place."],
        },
        {
          title: "Review & retro",
          points: [
            "Review: was the goal met, notes, what to demo.",
            "Retrospective: cards under Went well, To improve and Actions, with votes. Make task turns an action into a task in the next planned sprint.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/reports/timeline",
    href: "/reports/timeline",
    area: "Reports",
    page: {
      title: "Timeline",
      summary: "Every project you can see, with its releases and sprints, on one time line.",
      topics: [
        {
          title: "Reading it",
          points: [
            "A project's bar runs from its start to its target date (or to today, if it has none). Releases sit below it; sprints are the small marks under the bar.",
            "Each row shows its forecast: On track, At risk, Late, Done, No forecast yet or No date set.",
            "A dashed red box shows how far past its date the work is forecast to run.",
            "Hover a bar for its dates and forecast. Open Table below the chart for the same as a list.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/guide",
    href: "/guide",
    area: "Account",
    page: {
      title: "User guide",
      summary: "Step-by-step guides, workflows, what each term means, and what every screen does.",
      topics: [
        {
          title: "Using the guide",
          points: [
            "How to: pick a guide and follow it step by step. Each step has a button that opens the right screen. Ticked steps are remembered on this device.",
            "Workflows: how work moves, from backlog to release, and how a task moves from To do to Done.",
            "What is: short explanations of the words the app uses.",
            "Every screen: what each page does, the same text as its Help panel.",
            "Search looks through all of it.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/login",
    href: "/login",
    area: "Signing in",
    page: {
      title: "Signing in",
      summary: "Sign in with the email and password you used to create your account.",
      topics: [
        {
          title: "Can't sign in?",
          points: [
            "Forgot your password: use Forgot password? to get a reset code by email.",
            "After 5 wrong passwords in a row the account is locked for 15 minutes. Wait, or ask an admin to unlock it.",
            "If your account hasn't been verified yet, you'll be asked for the code from your sign-up email.",
          ],
        },
        {
          title: "Continue with Google, Microsoft or your company account",
          points: [
            "Shown only if your admin has turned on single sign-on. Your company's sign-in may be listed under its own name.",
            "It works for accounts that already exist here and whose email is verified. The email on your company account must match the one you use here.",
            "It doesn't create accounts. New here? Create an account or ask an admin to invite you first.",
            "Your password still works too.",
          ],
        },
      ],
      tips: ["Codes come from tracker@wehelpdevs.com. If one doesn't arrive within a minute, check your junk or spam folder."],
    },
  },
  {
    match: (p) => p === "/signup",
    href: "/signup",
    area: "Signing in",
    page: {
      title: "Creating an account",
      summary: "Create your account, then confirm your email with the 6-digit code we send you.",
      topics: [
        {
          title: "Password rules",
          body: ["At least 10 characters, mixing three of: lowercase, uppercase, numbers, symbols."],
        },
        {
          title: "Sign-up not allowed?",
          body: [
            "Your workspace may only accept company email addresses or invited people. Ask your admin to invite you.",
          ],
        },
      ],
      tips: ["Finish the confirmation in this same browser: the code only works where you set your password."],
    },
  },
  {
    match: (p) => p === "/verify",
    href: "/verify",
    area: "Signing in",
    page: {
      title: "Confirming your email",
      summary: "Enter the 6-digit code from your email to finish setting up your account.",
      topics: [
        {
          title: "Didn't get the code?",
          points: [
            "Check your junk or spam folder. Codes come from tracker@wehelpdevs.com.",
            "Codes expire after 10 minutes and work once. Ask for a new one if needed.",
            "You can request up to 5 codes an hour.",
          ],
        },
        {
          title: "Code not accepted?",
          body: [
            "Use the newest code, and enter it in the same browser where you created your account.",
          ],
        },
      ],
    },
  },
  {
    match: (p) => p === "/forgot-password" || p === "/reset-password",
    href: "/forgot-password",
    area: "Signing in",
    page: {
      title: "Resetting your password",
      summary: "We email you a 6-digit code; enter it with a new password.",
      topics: [
        {
          title: "How it works",
          points: [
            "Enter your email. If it has an account, a reset code is sent. For privacy, the page looks the same either way.",
            "Codes expire after 10 minutes and work once.",
            "Resetting your password signs you out on all devices.",
            "Invited by an admin? Use the code from your invite email here to set your first password. Invite codes last 24 hours.",
          ],
        },
      ],
      tips: ["No email? Check junk or spam for a message from tracker@wehelpdevs.com."],
    },
  },
  {
    match: (p) => p === "/setup" || p === "/setup/done",
    href: "/setup",
    area: "Signing in",
    page: {
      title: "First-run setup",
      summary: "Shown once, on a brand-new install with no accounts yet. It creates the first admin.",
      topics: [
        {
          title: "The four steps",
          points: [
            "Site address: check the address people will use. It comes from APP_URL in the server settings; change it there and restart if it's wrong.",
            "Admin account: your name, email and password. The setup code (if asked) is printed in the server log when the app starts.",
            "Email: optional, in Admin → Integrations. Until it's set up, sign-up and reset codes are only printed in the server log.",
            "Back up your key: copy the file that holds DATA_ENCRYPTION_KEY somewhere safe. Without it, encrypted content can't be recovered.",
          ],
        },
        {
          title: "Why no email code for the admin?",
          body: [
            "Email usually isn't configured yet on a new install, so the first admin is marked verified at setup. Everyone who joins later verifies by email or is invited.",
          ],
        },
        {
          title: "After setup",
          body: ["Once an account exists, this page is gone for good. Sign in at /login."],
        },
      ],
    },
  },
];

/** Every screen's help, for the user guide. */
export function helpScreens(): { page: HelpPage; href: string | null; area: HelpArea }[] {
  return PAGES.map(({ page, href, area }) => ({ page, href, area }));
}

export function helpFor(pathname: string): HelpPage | null {
  return PAGES.find((e) => e.match(pathname))?.page ?? null;
}
