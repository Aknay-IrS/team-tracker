# Self-hosting Team Tracker

This guide is for the IT team installing Team Tracker on your own server or
cloud account, with your own PostgreSQL database. Your data stays on your
infrastructure: the app contacts no outside service unless an admin turns one
on (see [What leaves your network](#what-leaves-your-network)).

No servers of your own? See [deploy-own-cloud.md](deploy-own-cloud.md)
(your own Vercel account plus a hosted PostgreSQL).

Contents

1. [Requirements](#1-requirements)
2. [Quick start with Docker Compose](#2-quick-start-with-docker-compose)
3. [First-run setup in the browser](#3-first-run-setup-in-the-browser)
4. [HTTPS](#4-https)
5. [Using an existing PostgreSQL](#5-using-an-existing-postgresql)
6. [Email and single sign-on](#6-email-and-single-sign-on)
7. [Backups and restore](#7-backups-and-restore)
8. [Upgrades](#8-upgrades)
9. [Scheduled jobs](#9-scheduled-jobs)
10. [Health checks and monitoring](#10-health-checks-and-monitoring)
11. [Running several app instances](#11-running-several-app-instances)
12. [Environment variable reference](#12-environment-variable-reference)
13. [Troubleshooting](#13-troubleshooting)
14. [What leaves your network](#what-leaves-your-network)

---

## 1. Requirements

| | Minimum | Recommended (up to ~200 people) |
|---|---|---|
| CPU | 1 vCPU | 2 vCPU |
| Memory | 1 GB (app ~300–500 MB, PostgreSQL the rest) | 2–4 GB |
| Disk | 5 GB | 20 GB+ (attachments are stored in the database) |
| OS | Any Linux that runs Docker (x86-64 or ARM64) | Ubuntu 24.04 LTS / Debian 12 / RHEL 9 |
| Software | Docker Engine 24+ with the Compose plugin | same |
| Database | PostgreSQL **13 or newer** (bundled: 17) | PostgreSQL 16 or 17 |
| Network | A DNS name and a TLS certificate (or let Caddy get one) | same |

Building the image needs internet access once (npm packages and the web
fonts, which are then served by the app itself). If your servers have no
internet access, build the image elsewhere and load it with
`docker save` / `docker load`.

Each user needs a modern browser (current Chrome, Edge, Firefox or Safari).

## 2. Quick start with Docker Compose

On the server, in a terminal:

1. Get the application files (the release archive or repository you received)
   and go into the folder:

   ```bash
   cd team-tracker
   ```

2. Create your settings file from the template:

   ```bash
   cp .env.example .env
   chmod 600 .env
   ```

3. Open `.env` in an editor and set at least:

   ```bash
   APP_URL=https://tracker.example.com        # the address people will use
   POSTGRES_PASSWORD=<paste the output of: openssl rand -hex 24>
   ```

   Leave `DATA_ENCRYPTION_KEY`, `AUTH_SECRET` and `CRON_SECRET` empty: they
   are generated on first start (step 5).

4. Build and start:

   ```bash
   docker compose up -d --build
   ```

5. Watch the first start:

   ```bash
   docker compose logs -f app
   ```

   You'll see, in order:
   - a box saying **NEW SECRETS GENERATED** and where they were saved
     (`/data/secrets.env` on the `app-data` volume). **Back this file up now**
     (see [Backups](#7-backups-and-restore)):

     ```bash
     docker compose cp app:/data/secrets.env ./team-tracker-secrets.env
     ```

     Store that copy somewhere safe and away from this server (password
     manager or secrets vault), then delete it from the server.
   - the database migrations being applied;
   - `First-run setup code: XXXX-XXXX-XXXX`. Note it for the next step.
   - `Starting Team Tracker on port 3000`.

   Press Ctrl+C to stop following the log (the app keeps running).

6. Check it's healthy:

   ```bash
   curl -s http://127.0.0.1:3000/api/health
   # {"ok":true,"version":"…","db":"ok"}
   ```

The app listens on `127.0.0.1:3000` only. Put HTTPS in front of it next
([section 4](#4-https)), then open `APP_URL` in a browser.

## 3. First-run setup in the browser

On a new install (no accounts yet) every page leads to **/setup**:

1. **Site address**: confirms `APP_URL`. If the address in your browser is
   different, fix `APP_URL` in `.env`, run `docker compose up -d`, reload.
2. **Admin account**: enter the setup code from the log, your name, email and
   a password (10+ characters, three of: lowercase, uppercase, digits,
   symbols). This first admin is marked as verified straight away, because
   email usually isn't configured yet. Everyone else verifies by email or is
   invited.
3. **Email** (optional): link to Admin → Integrations ([section 6](#6-email-and-single-sign-on)).
4. **Back up your encryption key**: reminds you where the key file is. The
   key is never shown in the browser.

Once the first account exists, `/setup` is gone for good (it returns 404).
Two people submitting at the same moment can't both become admin: only one
submission wins. Attempts are rate limited.

## 4. HTTPS

HTTPS is required: sign-in cookies are marked `Secure` and the app sends
`Strict-Transport-Security`. Plain `http://` only works on `localhost`.

Always use a reverse proxy in front of the app, and make it **overwrite** the
client-IP headers (`X-Real-IP`, `X-Forwarded-For`): sign-in rate limits are
keyed on them, so a proxy that passes client-supplied values through would let
an attacker dodge the limits.

### Option A: Caddy (automatic certificates)

1. Point your DNS name (e.g. `tracker.example.com`) at the server and open
   ports 80 and 443 in the firewall.
2. In `docker-compose.yml`, uncomment the `caddy` service and the two `caddy-*`
   volumes at the bottom.
3. Create `Caddyfile` next to `docker-compose.yml`:

   ```caddy
   tracker.example.com {
       reverse_proxy app:3000 {
           header_up X-Real-IP {remote_host}
           header_up X-Forwarded-For {remote_host}
       }
   }
   ```

4. Set `APP_URL=https://tracker.example.com` in `.env`, then:

   ```bash
   docker compose up -d
   ```

Caddy obtains and renews a Let's Encrypt certificate automatically. For an
internal CA, replace the site block's first line with
`tracker.example.com { tls /path/cert.pem /path/key.pem` and mount the files.

### Option B: nginx (or any existing proxy / load balancer)

```nginx
server {
    listen 443 ssl http2;
    server_name tracker.example.com;
    ssl_certificate     /etc/ssl/tracker.crt;
    ssl_certificate_key /etc/ssl/tracker.key;

    client_max_body_size 10m;          # attachments and imports

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;   # overwrite, don't append
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffering off;              # pages stream
    }
}
server {
    listen 80;
    server_name tracker.example.com;
    return 301 https://$host$request_uri;
}
```

## 5. Using an existing PostgreSQL

Use your managed or existing database (PostgreSQL 13+, e.g. Amazon RDS, Azure
Database for PostgreSQL, Google Cloud SQL, an on-prem cluster) instead of the
bundled one.

1. Create a database and a user that owns it:

   ```sql
   CREATE USER tracker WITH PASSWORD 'a-long-random-password';
   CREATE DATABASE tracker OWNER tracker;
   ```

   The user needs to create tables in the `public` schema and a `drizzle`
   schema (for the migration history). No superuser rights are needed.

2. In `.env`:

   ```bash
   DATABASE_URL=postgresql://tracker:a-long-random-password@db.internal.example.com:5432/tracker
   DATABASE_SSL=verify          # verify | require | disable
   # DATABASE_SSL_CA=/data/db-ca.pem   # if your server uses a private CA
   ```

   - `verify` (the default for any non-local host): TLS with full certificate
     and host-name checks. Use it whenever the certificate comes from a public
     or your own CA (set `DATABASE_SSL_CA` to a PEM file for your own CA; put
     the file on the `/data` volume or mount it).
   - `require`: TLS, but the certificate isn't checked (self-signed servers).
   - `disable`: no TLS. Only on a private network you trust.
   - Percent-encode special characters in the password (`@` → `%40`, `/` → `%2F`, `:` → `%3A`).

3. In `docker-compose.yml`, delete the `DATABASE_URL:` and `DATABASE_SSL:`
   lines under `app.environment`, the `depends_on:` block, and the whole `db`
   service (and the `db-data` volume).

4. `docker compose up -d --build`. Migrations create the tables on first start.

Not using Docker? Docker is the supported route, but a machine with Node.js
22+ can run the app from the project folder: `npm ci`, then
`BUILD_STANDALONE=1 npx next build`, `cp -r public .next/standalone/ && cp -r .next/static .next/standalone/.next/`,
then on each start `node scripts/migrate.mjs --verify-key` followed by
`SCHEDULER=on node .next/standalone/server.js`, with every variable from
[section 12](#12-environment-variable-reference) set (generate the secrets
yourself) and `DB_BACKUP_DIR` set if you want pre-migration backups.

## 6. Email and single sign-on

Both are configured in the browser by an admin, and stored encrypted in the
database.

- **Email** (Admin → Integrations → Email): your own SMTP server or relay
  (Microsoft 365, Google Workspace, Postfix, …) or Resend. Without email,
  sign-up and reset codes are only printed in the server log
  (`docker compose logs app`), so people can't join on their own: invite them
  from Admin → Users and read them their code, or set up email first.
  An SMTP relay on the same machine (127.0.0.1) also needs
  `INTEGRATIONS_ALLOW_LOCALHOST=1`; private addresses (10.x, 192.168.x) work
  as they are.
- **Single sign-on** (Admin → Integrations → Single sign-on): Google,
  Microsoft Entra ID, any OpenID Connect provider or SAML. The redirect URLs
  shown there are based on `APP_URL`, so set that correctly first.

## 7. Backups and restore

You need to back up **two things**. One without the other is useless.

| What | Where | How often |
|---|---|---|
| The database | the PostgreSQL database | daily (more if you like) |
| The secrets file | `/data/secrets.env` on the `app-data` volume (or your `.env` if you set the keys there) | once, and again if you change keys |

> **Losing `DATA_ENCRYPTION_KEY` means losing the data.** Task titles, notes,
> project names, comments and attachments are encrypted with it before they
> reach the database. Without the key, a database backup can't be read, by
> you or by us.

### Back up the database (bundled PostgreSQL)

```bash
mkdir -p backups
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  > backups/tracker-$(date +%F).dump
```

Schedule it with cron, e.g. `crontab -e`:

```cron
15 2 * * * cd /opt/team-tracker && docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > backups/tracker-$(date +\%F).dump
```

Copy the `backups/` folder off the server (your normal backup tool). With your
own PostgreSQL, use your existing database backup (snapshots, PITR, pg_dump).

### Back up the secrets file

```bash
docker compose cp app:/data/secrets.env ./team-tracker-secrets.env
```

Keep it in a password manager or secrets vault, not next to the database backups
on the same disk.

### Automatic backup before upgrades

Every start checks for pending database migrations. If there are any, the app
first writes a backup to `/data/backups` (on the `app-data` volume) with
`pg_dump` (file `team-tracker-before-<migration>-<time>.dump`). If `pg_dump`
can't be used (e.g. a PostgreSQL newer than 17), it writes a JSON copy of
every table instead (folder `…-json`). The newest 10 are kept
(`DB_BACKUP_KEEP`). If a backup was requested and couldn't be written at all,
the app does not migrate and does not start; the log says why. Set
`DB_BACKUP_DIR=` (empty) to turn these backups off, e.g. when your database
already has point-in-time recovery.

```bash
docker compose exec app ls -l /data/backups
```

### Restore

1. Stop the app: `docker compose stop app`
2. Put the secrets back (only if the volume was lost):

   ```bash
   docker compose run --rm -T --no-deps --entrypoint sh app -c 'cat > /data/secrets.env && chmod 600 /data/secrets.env' < team-tracker-secrets.env
   ```

3. Restore the database into an empty database:

   ```bash
   docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
   docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' < backups/tracker-2026-01-31.dump
   ```

   (An automatic pre-upgrade backup is restored the same way: copy it out with
   `docker compose cp app:/data/backups/<file>.dump .` first.)

4. Start: `docker compose up -d`, then check `curl -s http://127.0.0.1:3000/api/health`.

The app refuses to start if `DATA_ENCRYPTION_KEY` doesn't match the database
("is not the key this database was set up with"): that protects you from
silently running with the wrong key. Restore the right secrets file.

## 8. Upgrades

1. Back up (the database and, if not already done, the secrets file).
2. Get the new release files into the same folder (keep your `.env` and
   `docker-compose.yml` changes), then:

   ```bash
   docker compose up -d --build
   docker compose logs -f app
   ```

On start, the app takes a backup (above), applies the new database migrations
(in one transaction, so a failure changes nothing), then starts. If a
migration fails, the old data is untouched and the container keeps
restarting with the error in the log: go back to the previous release files
and run `docker compose up -d --build` again.

If you use a prebuilt image from a registry instead of building, replace
`build: .` with your `image:` and run `docker compose pull && docker compose up -d`.

## 9. Scheduled jobs

The image runs a built-in scheduler (`SCHEDULER=on`):

- **Hourly** (on the hour, UTC): personal reminders in each person's time
  zone, webhook retries.
- **Daily** at `DAILY_JOBS_HOUR` (UTC, default 3): weekly cycles, blocker
  radar, digests, Friday reports, chat digests, the update check (only if an
  admin enabled it).

The log shows one line per run, e.g.
`[scheduler] daily 2026-01-31 ok in 812 ms: …`. If the app was down at the
daily hour, the daily jobs run when it comes back later the same day. With
several app instances, each run happens exactly once (a lease in the
database). No cron or `CRON_SECRET` setup is needed for Docker; the
`/api/cron/daily` endpoint still exists for external schedulers.

## 10. Health checks and monitoring

`GET /api/health` (no sign-in) returns:

- `200 {"ok":true,"version":"0.1.0","db":"ok"}` when the app and database work;
- `503 {"ok":false,…,"db":"unreachable"}` when the database can't be reached
  within 3 seconds.

It reveals no secrets, counts or host names. The Docker image's
`HEALTHCHECK` uses it (`docker compose ps` shows `healthy`). Point your uptime
monitor or load balancer at `https://tracker.example.com/api/health`.

Logs go to standard output: `docker compose logs app`. Admins also see
diagnostics in the app under Admin → Licence & support.

## 11. Running several app instances

The app is stateless apart from the database, so you can run several
containers behind a load balancer (e.g. `docker compose up -d --scale app=2`
behind your proxy, or Kubernetes). Then:

- Set `DATA_ENCRYPTION_KEY`, `AUTH_SECRET`, `CRON_SECRET` and `SETUP_CODE`
  in `.env` yourself (identical for every instance) instead of relying on a
  generated file per instance.
- Run every instance from the same image (server actions are tied to a build).
- Migrations are safe: instances starting together take turns (a PostgreSQL
  advisory lock), and the scheduler runs each job once.
- Remove the fixed `ports:` mapping when scaling with Compose and let your
  proxy reach the containers on the Docker network.

## 12. Environment variable reference

Set these in `.env`. **Bold** = required in production.

| Variable | Default | What it does |
|---|---|---|
| **`APP_URL`** | `http://localhost:3000` | The public address (https://…). Used in email links and SSO redirect URLs. |
| `APP_NAME` | `Team Tracker` | Product name in emails (the in-app name is set in Admin → Branding). |
| `ADMIN_EMAILS` | – | Comma-separated emails always promoted to admin when they sign up. |
| **`DATABASE_URL`** | set by Compose | `postgresql://user:password@host:5432/db`. Hosts ending in `neon.tech` use Neon's HTTP driver; anything else uses a regular connection pool. |
| `POSTGRES_PASSWORD` / `POSTGRES_USER` / `POSTGRES_DB` | – / `tracker` / `tracker` | Bundled database only (docker-compose.yml). |
| `DATABASE_SSL` | `verify` (non-local hosts), `disable` (localhost) | `verify`, `require` or `disable`. Overrides `sslmode` in the URL. |
| `DATABASE_SSL_CA` | – | PEM file of your CA for `verify`. |
| `DATABASE_POOL_MAX` | `10` | Database connections per app instance. |
| `DB_DRIVER` | auto | `pg` or `neon` to override driver detection. |
| **`DATA_ENCRYPTION_KEY`** | generated into `/data/secrets.env` | 32 random bytes, base64. Encrypts content at rest. **Never lose or change it.** |
| **`AUTH_SECRET`** | generated | 32 random bytes, base64. Keys verification-code hashes. |
| `CRON_SECRET` | generated | Bearer token for `/api/cron/daily` (external schedulers / Vercel). |
| `SECRETS_FILE` | `/data/secrets.env` | Where generated secrets are kept. |
| `DATA_DIR` | `/data` | The data volume (secrets file, backups). |
| `SETUP_CODE` | new random code per start | Code required on `/setup`. Set your own for several instances. `SETUP_CODE_DISABLED=1` turns the code off (not recommended). |
| `MIGRATE_ON_START` | `1` | `0` skips migrations at start (run `node scripts/migrate.mjs` yourself). |
| `DB_BACKUP_DIR` | `/data/backups` | Pre-migration backups; empty = off. |
| `DB_BACKUP_KEEP` | `10` | How many pre-migration backups to keep. |
| `SCHEDULER` | `on` (image) | Built-in scheduler; `off` if something else calls `/api/cron/daily`. |
| `DAILY_JOBS_HOUR` | `3` | UTC hour for the daily jobs. |
| `SCHEDULER_TICK_SECONDS` | `60` | How often the scheduler checks whether a run is due (min 5). |
| `PORT` | `3000` | Port inside the container. |
| `LISTEN_HOST` | `0.0.0.0` | Interface to listen on inside the container. |
| `RESEND_API_KEY`, `EMAIL_FROM` | – | Email via Resend from the environment. Usually set in Admin → Integrations instead. |
| `INTEGRATIONS_ALLOW_LOCALHOST` | – | `1` lets integrations reach 127.0.0.1 (e.g. a local SMTP relay). |
| `UPDATE_CHECK_URL` | – | Where the optional update check asks (off until an admin enables it). |
| `BUILD_SHA`, `BUILD_DATE`, `RELEASED_AT`, `RELEASE_NOTES_URL` | – | Version details shown to admins. |
| `ALLOW_PGLITE` | – | Development only: allows the embedded database with `NODE_ENV=production`. Never in production. |

Build-time only: `BUILD_STANDALONE=1` (set by the Dockerfile).

## 13. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Container restarts; log: `DATABASE_URL is not set` | Set it in `.env` (or keep the Compose line for the bundled DB). |
| `Set POSTGRES_PASSWORD in .env` when running Compose | Add `POSTGRES_PASSWORD=` with a value to `.env`. |
| `Could not connect to PostgreSQL … ECONNREFUSED` | Wrong host/port, database not running, or a firewall. From the server: `docker compose exec app wget -qO- http://127.0.0.1:3000/api/health`. |
| `The server does not support SSL connections` | Your PostgreSQL has no TLS: enable it, or (private network only) `DATABASE_SSL=disable`. |
| `self-signed certificate` / `unable to verify` | Use `DATABASE_SSL_CA=<your CA file>`, or `DATABASE_SSL=require`. |
| `password authentication failed` | Wrong user/password; percent-encode special characters in the URL. |
| `is not the key this database was set up with` | `DATA_ENCRYPTION_KEY` changed or the secrets file was lost. Restore the original secrets file (section 7). Nothing was changed. |
| `A new DATA_ENCRYPTION_KEY was just generated, but this database already has accounts` | The data volume was recreated. Restore `/data/secrets.env` from your backup. |
| `The safety backup failed …` | The backup folder isn't writable or the disk is full. Free space or fix `DB_BACKUP_DIR`; nothing was migrated. |
| Sign-in does nothing / you're sent back to sign-in | You're on `http://` (cookies need HTTPS), or `APP_URL` doesn't match the address in the browser. |
| "Someone else is finishing setup right now" | Another setup submission is in progress. Wait a minute and sign in; if no account was created, reload `/setup`. |
| Wrong setup code | Each start prints a new code: use the latest from `docker compose logs app`, or set `SETUP_CODE` in `.env`. |
| No emails arrive | Configure email in Admin → Integrations and use "Send test email". Meanwhile codes are in `docker compose logs app`. |
| Reminders/digests never arrive | Check the log for `[scheduler]` lines; make sure `SCHEDULER` isn't `off`. |
| Health shows `503` | The database is unreachable: `docker compose ps`, `docker compose logs db`. |

Still stuck? Admin → Licence & support → copy the diagnostics (it contains no
secrets) and send it to your support contact.

## What leaves your network

By default, **nothing**. The running app makes no outbound connections except
to your PostgreSQL. In particular: no telemetry, no analytics, no external
fonts or scripts in the browser.

Outbound connections happen only for features an admin turns on, to the
addresses the admin enters:

| Feature | Connects to |
|---|---|
| Email | your SMTP server, or Resend's API |
| Single sign-on | your identity provider (Google, Microsoft, OIDC/SAML) |
| Chat messages / reminders | Microsoft Teams / Google Chat webhooks or bots you configure |
| Webhooks | the URLs you register |
| Push notifications | the browser vendor's push service (encrypted payloads) |
| Imports | Jira / Tuleap servers you enter |
| Update check | `UPDATE_CHECK_URL`, sending only the version number |
| External database | the PostgreSQL you configure |

Building the image (not running it) downloads npm packages and Google Fonts.
