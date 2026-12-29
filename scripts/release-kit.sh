#!/bin/sh
# Builds the self-hosted install kit for an operations team.
#
#   scripts/release-kit.sh [git-ref] [output-dir]
#
# git-ref     a commit or tag (default HEAD). Only committed files are packed;
#             uncommitted changes and git history are never included.
# output-dir  where the .tar.gz and its .sha256 go (default ./release).
#
# The kit is the source the Dockerfile builds from, minus internal files and the
# licence-issuing tool, plus INSTALL.md. Operators run `docker compose up -d --build`.
set -eu

REF="${1:-HEAD}"
OUT="${2:-release}"
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

SHA="$(git rev-parse --short=7 "$REF^{commit}")"
VERSION="$(git show "$REF:package.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).version))')"
NAME="team-tracker-$VERSION-$SHA"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/$NAME" "$OUT"
OUT="$(cd "$OUT" && pwd)"

git archive "$REF" | tar -x -C "$WORK/$NAME"

# Internal files that operators don't need.
cd "$WORK/$NAME"
rm -rf scripts/license scripts/release-kit.sh scripts/compiled-kit.sh AGENTS.md vercel.json .vercelignore \
  docs/feature-spec.md docs/foundation-contracts.md

printf '%s\n' "$VERSION ($SHA)" > VERSION

cat > Caddyfile.example <<'EOF'
# HTTPS with automatic certificates. Copy to Caddyfile, change the host name,
# and uncomment the caddy service in docker-compose.yml.
tracker.example.com {
    reverse_proxy app:3000 {
        # Overwrite (never append) client IP headers: rate limits use them.
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-For {remote_host}
    }
}
EOF

cat > INSTALL.md <<EOF
# Team Tracker $VERSION: install with Docker

This folder is everything needed to build and run Team Tracker on your own server.
Full reference: docs/self-hosting.md (HTTPS, your own PostgreSQL, backups, upgrades,
monitoring, several instances, every setting).

## Needs

- Linux server, 2 CPU, 2 GB RAM (4 GB while building), 10 GB disk.
- Docker Engine 24+ with the Compose plugin (\`docker compose version\`).
- Internet access while building (npm packages). The running app contacts nothing
  unless an admin turns on email, sign-in providers or update checks.
- A DNS name for the app and a TLS certificate (Caddy below gets one automatically).

## Install (about 10 minutes, most of it the first build)

\`\`\`bash
tar -xzf $NAME.tar.gz && cd $NAME
cp .env.example .env && chmod 600 .env
# edit .env: set APP_URL=https://<your host> and POSTGRES_PASSWORD=<openssl rand -hex 24>
docker compose up -d --build
docker compose logs -f app
\`\`\`

In the log, in order:

1. **NEW SECRETS GENERATED**: back up the secrets file at once and keep it off the server:
   \`docker compose cp app:/data/secrets.env ./team-tracker-secrets.env\`
   Without DATA_ENCRYPTION_KEY the content can't be read, not even from a database backup.
2. Database migrations applied.
3. \`First-run setup code: XXXX-XXXX-XXXX\`: needed once, for the first admin account.
4. \`Starting Team Tracker on port 3000\`.

Check: \`curl -s http://127.0.0.1:3000/api/health\` returns \`{"ok":true,...,"db":"ok"}\`.

## HTTPS

The app listens on 127.0.0.1:3000 only. Either:

- **Caddy**: copy Caddyfile.example to Caddyfile, set your host name, uncomment the
  \`caddy\` service in docker-compose.yml, open ports 80 and 443, \`docker compose up -d\`.
- **Your own proxy / load balancer**: forward to 127.0.0.1:3000 and overwrite
  X-Forwarded-For and X-Real-IP with the client address (see docs/self-hosting.md, section 4).

Then open APP_URL in a browser, enter the setup code and create the first admin.

## Every day

| Task | Command |
|---|---|
| Status | \`docker compose ps\` |
| Logs | \`docker compose logs --tail 200 app\` |
| Back up the database | \`docker compose exec -T db pg_dump -U tracker -Fc tracker > tracker-\$(date +%F).dump\` |
| Upgrade to a new kit | unpack it, copy your \`.env\` in, \`docker compose up -d --build\` (a database backup is taken before migrations) |
| Stop / start | \`docker compose stop\` / \`docker compose start\` |

Keep the same Compose project name (\`team-tracker\`) on upgrades so the data volumes are reused.
Restore steps: docs/self-hosting.md, section 7.

## Licence

The app works fully without a licence key. A key (from the product owner) is entered
by an admin in the app and only sets the number of people who can be added.
EOF

cd "$WORK"
# Refuse to ship anything that looks like a secret or a private file.
if grep -rIlE -e '-----BEGIN [A-Z ]*PRIVATE KEY-----$|github_pat_|npg_[A-Za-z0-9]{8,}|(^|[^A-Za-z0-9_])re_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}' "$NAME"; then
  echo "release-kit: refusing to pack: the files above look like they contain a secret." >&2
  exit 1
fi
find "$NAME" \( -name '.env' -o -name '*.pem' -o -name '*.key' -o -name 'secrets.env' \) | grep . && {
  echo "release-kit: refusing to pack a private file." >&2
  exit 1
}

COPYFILE_DISABLE=1 tar --no-xattrs -czf "$OUT/$NAME.tar.gz" "$NAME" 2>/dev/null || COPYFILE_DISABLE=1 tar -czf "$OUT/$NAME.tar.gz" "$NAME"
cd "$OUT"
shasum -a 256 "$NAME.tar.gz" > "$NAME.tar.gz.sha256"
echo "Kit: $(pwd)/$NAME.tar.gz"
cat "$NAME.tar.gz.sha256"
