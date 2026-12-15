# Run Team Tracker in your own cloud accounts (no servers needed)

For small teams without servers: the app runs in **your own Vercel account**
and the data lives in **your own PostgreSQL** (Neon or Supabase, both with free
plans). Nobody else, including the vendor, has access to either account.

Have servers or a private cloud? Use [self-hosting.md](self-hosting.md) (Docker) instead.

What you'll need (about 30 minutes):

- the Team Tracker source code in a Git repository you control (GitHub,
  GitLab or Bitbucket), as provided to you;
- a Vercel account (https://vercel.com);
- a Neon (https://neon.tech) **or** Supabase (https://supabase.com) account;
- optionally a domain name and an email provider (SMTP or Resend).

## Step 1. Create the database

**Neon (recommended)**

1. In the Neon console, create a project. Pick the region closest to your
   team, and remember it (you'll choose the same region in Vercel).
2. On the project dashboard, click **Connect** and copy the connection string.
   It looks like `postgresql://user:password@ep-xxxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`.

**Or Supabase**

1. Create a project (choose a strong database password and a region).
2. Click **Connect** → **Transaction pooler** and copy the URI
   (port `6543`). Replace `[YOUR-PASSWORD]` with your database password.
3. You'll also set `DATABASE_SSL=require` in step 3 (Supabase certificates are
   issued by Supabase's own certificate authority; to verify them fully,
   download their CA certificate and use `DATABASE_SSL=verify` with
   `DATABASE_SSL_CA`, which on Vercel means adding the file to the repository).

PostgreSQL 13 or newer is required; both services run newer versions.

## Step 2. Generate the secrets

On any computer with Node.js, run this three times and keep the three values:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

They become `DATA_ENCRYPTION_KEY`, `AUTH_SECRET` and `CRON_SECRET`.

> **Store `DATA_ENCRYPTION_KEY` in your password manager now.** Your task and
> project content is encrypted with it. If it's lost, the content can't be
> recovered, not even from a database backup. Never change it later.

Also make up a setup code (any 12+ letters and digits), for step 5.

## Step 3. Create the Vercel project

1. In Vercel, click **Add New → Project** and import your repository.
2. Framework preset: **Next.js** (detected). Leave the build command as is:
   `npm run build` first applies the database migrations, then builds.
3. Open **Environment Variables** and add (for Production, and Preview if you use it):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the connection string from step 1 |
   | `DATA_ENCRYPTION_KEY` | secret 1 from step 2 |
   | `AUTH_SECRET` | secret 2 |
   | `CRON_SECRET` | secret 3 |
   | `APP_URL` | `https://<your-project>.vercel.app` for now (or your domain, step 6) |
   | `SETUP_CODE` | your setup code |
   | `DATABASE_SSL` | `require` (Supabase only) |

4. Optional: in `vercel.json`, change `"regions": ["sin1"]` to the Vercel
   region closest to your database (e.g. `fra1` for Frankfurt, `iad1` for
   US East). Keeping app and database close makes the app noticeably faster.
5. Click **Deploy**. The build log shows `[migrate] … migrated` lines.

## Step 4. Check it's running

Open `https://<your-project>.vercel.app/api/health`. You should see
`{"ok":true,…,"db":"ok"}`.

## Step 5. First-run setup

Open `https://<your-project>.vercel.app`. You're taken to **/setup**:

1. confirm the site address;
2. enter the setup code from step 2, then your name, email and password: this
   creates the first admin (marked verified right away, because email isn't set
   up yet);
3. optionally set up email (Admin → Integrations);
4. confirm you've stored the encryption key.

Do this right after the first deploy. Without `SETUP_CODE`, whoever opens the
site first could create the admin account.

## Step 6. Your own domain (optional)

1. Vercel → Project → **Settings → Domains** → add `tracker.example.com` and
   create the DNS record it shows. HTTPS is automatic.
2. Change `APP_URL` to `https://tracker.example.com` and **redeploy**
   (Deployments → … → Redeploy), so email links use the new address.

## Step 7. Email (recommended)

Admin → Integrations → Email: enter your SMTP server (Microsoft 365, Google
Workspace, …) or a Resend API key, and send a test email. Until then, people
can't receive sign-up codes. (On Vercel, codes printed "to the log" appear in
Vercel → Project → Logs.)

## Step 8. Scheduled jobs (reminders, digests, reports)

`vercel.json` already registers a **Vercel Cron** job that calls
`/api/cron/daily` every day at 03:00 UTC. Vercel sends `CRON_SECRET`
automatically, so there's nothing to set up beyond step 3. Each call runs the
daily jobs (weekly cycles, blocker radar, digests, Friday reports) and then the
hourly jobs once.

**The once-a-day limit.** On Vercel's free (Hobby) plan, cron jobs can run at
most once a day. Personal reminders are hourly jobs: they're meant to arrive at
each person's chosen hour in their time zone. With one run a day, everyone gets
their reminders at the same moment (03:00 UTC), whatever hour they picked. To
get reminders on time, run the endpoint every hour by either:

- **Vercel Pro**: in `vercel.json`, change the schedule to `"0 * * * *"` and
  redeploy. (Every job is safe to repeat: the daily jobs simply skip
  themselves after their first run of the day.)
- **Any external scheduler** you already use (a server's crontab, your CI's
  scheduled pipelines, an uptime/cron service), calling once an hour:

  ```bash
  curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://tracker.example.com/api/cron/daily
  ```

  The response is `{"ok":true,…}`. Keep `CRON_SECRET` secret: it's the only
  thing protecting this endpoint.

## Backups

- **Database**: Neon keeps a restore history (point-in-time restore, length
  depends on plan); Supabase takes daily backups on paid plans. For your own
  copy, run regularly from any computer with PostgreSQL 17 tools:

  ```bash
  pg_dump "postgresql://user:password@host/db?sslmode=require" --format=custom --file=tracker-$(date +%F).dump
  ```

- **Encryption key**: `DATA_ENCRYPTION_KEY` in your password manager (step 2).
  A database backup without the key can't be read.

Restore with `pg_restore --no-owner -d "<connection string of an empty database>" tracker-YYYY-MM-DD.dump`,
point `DATABASE_URL` at it and redeploy. The app must keep the same `DATA_ENCRYPTION_KEY`.

## Upgrades

Push the new release to your repository (or merge it). Vercel builds and
deploys it; `npm run build` applies any new database migrations first. To be
safe, take a database backup (or a Neon branch / Supabase backup) before.
If a migration fails, the build fails and the previous deployment keeps
running unchanged.

## What leaves your accounts

The app talks only to your database, plus the services an admin switches on
(email, single sign-on, chat, webhooks, push, imports, the update check). See
[self-hosting.md → What leaves your network](self-hosting.md#what-leaves-your-network).
Vercel and your database provider host your data under their terms; for full
control, use the Docker install instead.
