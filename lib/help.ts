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

const PAGES: { match: (path: string) => boolean; page: HelpPage }[] = [
  /* ── App ─────────────────────────────────────────────────────────────── */
  {
    match: (p) => p === "/dashboard",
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
            "Cards show labels, size, checklist progress, and a Waiting badge when the task is waiting on another task.",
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
          title: "Backlog and cycles",
          points: [
            "A cycle is a 1- or 2-week block of planned work. The owner or an admin creates cycles with New cycle and starts one with Start cycle. Only one can be active at a time.",
            "The Backlog is every unfinished one-off task that isn't in a cycle. Use a task's Move to menu to put it in a cycle or back in the backlog.",
            "Sizes S, M and L count as 1, 2 and 3 points. The active cycle shows points done and days left.",
            "Complete cycle moves unfinished tasks into the next planned cycle, or back to the backlog if there isn't one. Cycles whose end date has passed are completed automatically each morning, and the next planned cycle starts.",
            "The burndown chart shows the points remaining each day against an ideal straight line.",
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
    page: {
      title: "Task",
      summary: "One task with everything about it. Share this page's link with anyone who can see the task.",
      topics: [
        {
          title: "What's on a task",
          points: [
            "Planning: size (S, M, L), goal and cycle.",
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
    page: {
      title: "Reports",
      summary: "A weekly report for each project, ready to send to your manager or client.",
      topics: [
        {
          title: "What's in a report",
          points: [
            "Tasks completed, in progress, blocked, overdue and newly created that week (Monday to Sunday).",
            "Hours logged, per person.",
            "Progress of the active cycle (in points) and of the project's goals.",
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
          title: "Notifications",
          body: [
            "Choose whether to get an email straight away when you're mentioned or assigned a task, and whether to get a daily digest of anything unread.",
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
      ],
    },
  },
  {
    match: (p) => p === "/admin",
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
      ],
    },
  },
  {
    match: (p) => p === "/admin/integrations",
    page: {
      title: "Integrations",
      summary: "Keep your data in your own PostgreSQL database, send email through your own service, and let people sign in with Google or Microsoft. Only admins see this page.",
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
      ],
      tips: ["Saved passwords and secrets are encrypted and never shown again. Leave a secret field blank to keep the saved one."],
    },
  },
  {
    match: (p) => p === "/admin/import",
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
          title: "What comes across",
          points: [
            "Issues become tasks, with priority, due date, labels and size (story points: 1–2 small, 3–5 medium, more large).",
            "Epics become goals, sprints become cycles, and sub-tasks become checklist items on their parent.",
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
    match: (p) => p === "/admin/audit",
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
    match: (p) => p === "/login",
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
          title: "Continue with Google or Microsoft",
          points: [
            "Shown only if your admin has turned on single sign-on.",
            "It works for accounts that already exist here and whose email is verified. The email on your Google or Microsoft account must match the one you use here.",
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
];

export function helpFor(pathname: string): HelpPage | null {
  return PAGES.find((e) => e.match(pathname))?.page ?? null;
}
