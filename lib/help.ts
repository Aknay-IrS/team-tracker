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
            "Turn on Show paused to see recurring tasks that have been paused.",
          ],
        },
        {
          title: "Editing and bulk changes",
          points: [
            "Click a task's title to open it and edit any field.",
            "Tick the checkboxes on the left to select several tasks, then use the toolbar to change their status or delete them.",
            "Deleting is permanent and also removes the task's check-in history.",
          ],
        },
        {
          title: "Pausing a routine",
          body: [
            "Open a daily or weekly task and choose Pause. Paused routines stop appearing in Today and This week, and keep their history. Resume them the same way.",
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
            "To move a card, open its ••• menu and choose Move to.",
            "Use + at the top of a column, or New task, to add a task to this project.",
            "Click a card's title to open and edit it.",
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
            "Manage (owner or admin) edits the name, colour, dates, status and members.",
            "Export downloads this project's tasks in the format you choose.",
          ],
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
