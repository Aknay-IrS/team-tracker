#!/bin/sh
# Team Tracker container entrypoint (self-hosted installs).
#
#  1. Loads (or, on the very first start, generates) the app secrets kept on the
#     data volume: DATA_ENCRYPTION_KEY, AUTH_SECRET, CRON_SECRET.
#  2. Checks the required settings.
#  3. Applies pending database migrations, taking a backup first (DB_BACKUP_DIR).
#  4. Starts the web server (with the built-in scheduler, SCHEDULER=on).
#
# Everything can be overridden with environment variables (see docs/self-hosting.md).
set -eu

APP_DIR="${APP_DIR:-/app}"
DATA_DIR="${DATA_DIR:-/data}"
SECRETS_FILE="${SECRETS_FILE:-$DATA_DIR/secrets.env}"
export SECRETS_FILE

say() { printf '%s\n' "[entrypoint] $*"; }
die() {
  printf '%s\n' "[entrypoint] ERROR: $*" >&2
  exit 1
}

# ── 1. Secrets ───────────────────────────────────────────────────────────────

gen_key() { node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64"))'; }

# Values set in the environment (.env / compose) always win over the file.
ENV_DATA_ENCRYPTION_KEY="${DATA_ENCRYPTION_KEY:-}"
ENV_AUTH_SECRET="${AUTH_SECRET:-}"
ENV_CRON_SECRET="${CRON_SECRET:-}"

if [ -f "$SECRETS_FILE" ]; then
  # The file only ever contains KEY=base64 lines written below.
  if grep -qvE '^(#.*|[A-Z_]+=[A-Za-z0-9+/=_-]*|)$' "$SECRETS_FILE"; then
    die "$SECRETS_FILE contains unexpected lines; refusing to load it."
  fi
  set -a
  # shellcheck disable=SC1090
  . "$SECRETS_FILE"
  set +a
  say "Loaded secrets from $SECRETS_FILE"
fi
[ -n "$ENV_DATA_ENCRYPTION_KEY" ] && DATA_ENCRYPTION_KEY="$ENV_DATA_ENCRYPTION_KEY"
[ -n "$ENV_AUTH_SECRET" ] && AUTH_SECRET="$ENV_AUTH_SECRET"
[ -n "$ENV_CRON_SECRET" ] && CRON_SECRET="$ENV_CRON_SECRET"

GENERATED=""
NEW_DATA_KEY=""
for name in DATA_ENCRYPTION_KEY AUTH_SECRET CRON_SECRET; do
  eval "current=\${$name:-}"
  if [ -z "$current" ]; then
    mkdir -p "$(dirname "$SECRETS_FILE")" || die "cannot create $(dirname "$SECRETS_FILE") (is the data volume mounted and writable?)"
    if [ ! -f "$SECRETS_FILE" ]; then
      (umask 077 && printf '# Team Tracker secrets, generated on first start (%s).\n# BACK THIS FILE UP. Losing DATA_ENCRYPTION_KEY means losing all encrypted content.\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$SECRETS_FILE") ||
        die "cannot write $SECRETS_FILE (is the data volume writable by uid $(id -u)?)"
    fi
    value="$(gen_key)"
    printf '%s=%s\n' "$name" "$value" >> "$SECRETS_FILE" || die "cannot write $SECRETS_FILE"
    eval "$name=\$value"
    GENERATED="$GENERATED $name"
    [ "$name" = "DATA_ENCRYPTION_KEY" ] && NEW_DATA_KEY=1
  fi
done
export DATA_ENCRYPTION_KEY AUTH_SECRET CRON_SECRET
[ -f "$SECRETS_FILE" ] && chmod 600 "$SECRETS_FILE" 2>/dev/null || true

if [ -n "$GENERATED" ]; then
  cat <<EOF

################################################################################
#  NEW SECRETS GENERATED:$GENERATED
#  Saved in: $SECRETS_FILE  (on the data volume, readable only by the app)
#
#  BACK THIS FILE UP NOW, somewhere safe and separate from this server
#  (password manager, secrets vault). For example:
#      docker compose cp app:$SECRETS_FILE ./team-tracker-secrets.env
#
#  DATA_ENCRYPTION_KEY encrypts your task and project content. If it is lost,
#  that content CANNOT be recovered, not even from a database backup.
################################################################################

EOF
fi

# ── 2. Required settings ─────────────────────────────────────────────────────

[ -n "${DATABASE_URL:-}" ] || die "DATABASE_URL is not set. Point it at your PostgreSQL database (see docs/self-hosting.md)."
if [ -z "${APP_URL:-}" ]; then
  say "WARNING: APP_URL is not set; links in emails will point to http://localhost:3000. Set it to the address people use (https://tracker.example.com)."
fi
case "${APP_URL:-}" in
  http://localhost* | http://127.0.0.1* | https://* | "") ;;
  http://*) say "WARNING: APP_URL uses http://. Sign-in cookies need HTTPS: put a reverse proxy with a certificate in front (see docs/self-hosting.md)." ;;
esac

# A one-time code for the first-run setup page (/setup), so only someone who can
# read this log can create the first admin. Not needed once an account exists.
if [ -z "${SETUP_CODE:-}" ] && [ "${SETUP_CODE_DISABLED:-}" != "1" ]; then
  SETUP_CODE="$(node -e 'const b=require("node:crypto").randomBytes(9).toString("base64").replace(/[^A-Za-z0-9]/g,"").toUpperCase().padEnd(12,"X").slice(0,12);process.stdout.write(b.match(/.{4}/g).join("-"))')"
  export SETUP_CODE
fi

# ── 3. Migrations (with a safety backup) ─────────────────────────────────────

if [ "${MIGRATE_ON_START:-1}" = "1" ]; then
  export DB_BACKUP_DIR="${DB_BACKUP_DIR-$DATA_DIR/backups}"
  [ -n "$DB_BACKUP_DIR" ] || unset DB_BACKUP_DIR
  say "Applying database migrations…"
  if [ -n "$NEW_DATA_KEY" ]; then
    node "$APP_DIR/scripts/migrate.mjs" --verify-key --new-key || die "database migration failed; the app was not started (see the messages above)."
  else
    node "$APP_DIR/scripts/migrate.mjs" --verify-key || die "database migration failed; the app was not started (see the messages above)."
  fi
else
  say "MIGRATE_ON_START=0: skipping migrations."
fi

if [ -n "${SETUP_CODE:-}" ]; then
  say "First-run setup code: $SETUP_CODE  (only needed on a new install: open ${APP_URL:-http://localhost:3000}/setup)"
fi

# ── 4. Start ─────────────────────────────────────────────────────────────────

export SCHEDULER="${SCHEDULER:-on}"
export PORT="${PORT:-3000}"
# Docker sets HOSTNAME to the container id; the server must listen on all interfaces.
export HOSTNAME="${LISTEN_HOST:-0.0.0.0}"
say "Starting Team Tracker on port $PORT (scheduler: $SCHEDULER)"
cd "$APP_DIR"
exec node server.js "$@"
