#!/bin/sh
# Builds the COMPILED install kit: no source code, only the built app.
#
#   scripts/compiled-kit.sh [git-ref] [output-dir]
#
# git-ref     commit, tag or `git stash create` snapshot (default HEAD)
# output-dir  where the .tar.gz and .sha256 go (default ./release)
#
# Builds the app here (Node 24), swaps the two native parts (argon2, sharp) for
# their Linux versions (x64 and arm64, Alpine/musl), and packs it with a small
# Dockerfile that only copies the built files into node:24-alpine. Operators run
# `docker compose up -d --build`; nothing is compiled on their side.
set -eu

REF="${1:-HEAD}"
OUT="${2:-release}"
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

SHA="$(git rev-parse --short=7 "$REF^{commit}")"
VERSION="$(git show "$REF:package.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).version))')"
NAME="team-tracker-$VERSION-$SHA-compiled"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
SRC="$WORK/build"
KIT="$WORK/$NAME"
mkdir -p "$SRC" "$KIT/app"

say() { printf '[compiled-kit] %s\n' "$*"; }

say "source $REF ($SHA) → $SRC"
git archive "$REF" | tar -x -C "$SRC"
cd "$SRC"
say "installing packages"
npm ci --no-audit --no-fund --loglevel=error
say "building"
env -u DATABASE_URL NEXT_TELEMETRY_DISABLED=1 BUILD_STANDALONE=1 NODE_ENV=production npx next build > "$WORK/build.log" 2>&1 || { tail -40 "$WORK/build.log"; exit 1; }
npx esbuild scripts/migrate.mjs --bundle --platform=node --format=esm --target=node22 \
  --external:pg-native --log-level=warning \
  --banner:js="import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);" \
  --outfile="$WORK/migrate.mjs"
node scripts/third-party-notices.mjs "$KIT/THIRD-PARTY-NOTICES.txt" > /dev/null

say "assembling"
A="$KIT/app"
cp -R .next/standalone/. "$A/"
mkdir -p "$A/.next" "$A/scripts"
cp -R .next/static "$A/.next/static"
cp -R public "$A/public"
cp -R drizzle "$A/drizzle"
cp "$WORK/migrate.mjs" "$A/scripts/migrate.mjs"
cp scripts/docker-entrypoint.sh "$A/scripts/docker-entrypoint.sh"
cp "$KIT/THIRD-PARTY-NOTICES.txt" "$A/THIRD-PARTY-NOTICES.txt"
find "$A" -name '*.map' -delete

say "native parts for Linux (x64 + arm64, musl)"
ver() { node -e 'const l=require("./package-lock.json").packages;process.stdout.write(l["node_modules/"+process.argv[1]].version)' "$1"; }
ARGON="$(ver @node-rs/argon2)"
SHARP="$(ver @img/sharp-linuxmusl-x64)"
VIPS="$(ver @img/sharp-libvips-linuxmusl-x64)"
rm -rf "$A"/node_modules/@node-rs/argon2-darwin-* "$A"/node_modules/@node-rs/argon2-win32-* \
       "$A"/node_modules/@img/sharp-darwin-* "$A"/node_modules/@img/sharp-libvips-darwin-* "$A"/node_modules/@img/sharp-win32-*
PK="$WORK/packs"; mkdir -p "$PK"
for spec in "@node-rs/argon2-linux-x64-musl@$ARGON" "@node-rs/argon2-linux-arm64-musl@$ARGON" \
            "@img/sharp-linuxmusl-x64@$SHARP" "@img/sharp-linuxmusl-arm64@$SHARP" \
            "@img/sharp-libvips-linuxmusl-x64@$VIPS" "@img/sharp-libvips-linuxmusl-arm64@$VIPS"; do
  name="${spec%@*}"
  file="$(cd "$PK" && npm pack --silent "$spec")"
  mkdir -p "$A/node_modules/$name"
  tar -xzf "$PK/$file" -C "$A/node_modules/$name" --strip-components=1
done

say "checks"
if grep -rlq 'TT_LICENCE_ISSUING' "$A/.next/server"; then
  echo "licence issuing switch was not fixed at build time; refusing." >&2; exit 1
fi
for f in $(find "$A" -path "$A/node_modules" -prune -o -type f \( -name '*.ts' -o -name '*.tsx' \) -print | grep -v '\.d\.ts$'); do
  echo "source file in kit: $f" >&2; exit 1
done
if grep -rIlE -e '-----BEGIN [A-Z ]*PRIVATE KEY-----$|github_pat_|npg_[A-Za-z0-9]{8,}|(^|[^A-Za-z0-9_])re_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}' "$KIT"; then
  echo "something that looks like a secret is in the kit; refusing." >&2; exit 1
fi

say "kit files"
cp "$SRC/docker-compose.yml" "$KIT/docker-compose.yml"
cp "$SRC/.env.example" "$KIT/.env.example"
printf '%s\n' "$VERSION ($SHA), compiled" > "$KIT/VERSION"
cat > "$KIT/.dockerignore" <<'EOF'
.env
.env.*
*.tar.gz
EOF
cat > "$KIT/Dockerfile" <<'EOF'
# syntax=docker/dockerfile:1
# Team Tracker, compiled: copies the built app into the image. No build step.
FROM node:24-alpine
RUN apk add --no-cache tini postgresql17-client libc6-compat \
 && mkdir -p /data && chown node:node /data
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP_DIR=/app \
    DATA_DIR=/data \
    SCHEDULER=on
COPY --chown=node:node app/ ./
RUN chmod 755 /app/scripts/docker-entrypoint.sh
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1
ENTRYPOINT ["/sbin/tini", "--", "/app/scripts/docker-entrypoint.sh"]
EOF
cat > "$KIT/Caddyfile.example" <<'EOF'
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
cat > "$KIT/INSTALL.md" <<EOF
# Team Tracker $VERSION: install with Docker (compiled)

This folder holds the built application (no source code) and what Docker needs
to run it with its own PostgreSQL database.

## Needs

- Linux server (x64 or arm64), 2 CPU, 2 GB RAM, 10 GB disk.
- Docker Engine 24+ with the Compose plugin (\`docker compose version\`).
- Internet access once, to download the base images (node:24-alpine, postgres:17).
- A DNS name for the app, and HTTPS in front of it (see below).

## Install (about 5 minutes)

\`\`\`bash
tar -xzf $NAME.tar.gz && cd $NAME
cp .env.example .env && chmod 600 .env
\`\`\`

Edit \`.env\` and set at least:

\`\`\`bash
APP_URL=https://tracker.your-company.com      # the address people will use
POSTGRES_PASSWORD=                              # paste the output of: openssl rand -hex 24
\`\`\`

Leave DATA_ENCRYPTION_KEY, AUTH_SECRET and CRON_SECRET empty: they are created on
first start. Then:

\`\`\`bash
docker compose up -d --build
docker compose logs -f app
\`\`\`

In the log, in order:

1. **NEW SECRETS GENERATED**. Back up the secrets file at once and keep the copy
   off the server (password manager or vault):
   \`docker compose cp app:/data/secrets.env ./team-tracker-secrets.env\`
   Without DATA_ENCRYPTION_KEY the content can't be read, not even from a database backup.
2. Database migrations applied.
3. \`First-run setup code: XXXX-XXXX-XXXX\`, needed once to create the first admin.
4. \`Starting Team Tracker on port 3000\`.

Check it: \`curl -s http://127.0.0.1:3000/api/health\` returns \`{"ok":true,...,"db":"ok"}\`.

## HTTPS

The app listens on 127.0.0.1:3000 only. Either:

- **Caddy** (automatic certificates): copy Caddyfile.example to Caddyfile, set your
  host name, uncomment the \`caddy\` service in docker-compose.yml, open ports 80
  and 443, run \`docker compose up -d\`.
- **Your own proxy or load balancer**: forward to 127.0.0.1:3000 and overwrite
  X-Forwarded-For and X-Real-IP with the client's address.

Sign-in needs HTTPS. Then open APP_URL in a browser, enter the setup code and
create the first admin. Email (SMTP or Resend) and single sign-on are set up in
the app by that admin.

## Trying it on a laptop

Docker Desktop, then the same steps with \`APP_URL=http://localhost:3000\`, and open
http://localhost:3000. Change the ports line in docker-compose.yml to
"3000:3000" only if another machine must reach it.

## Every day

| Task | Command |
|---|---|
| Status | \`docker compose ps\` |
| Logs | \`docker compose logs --tail 200 app\` |
| Back up the database | \`docker compose exec -T db pg_dump -U tracker -Fc tracker > tracker-\$(date +%F).dump\` |
| Stop / start | \`docker compose stop\` / \`docker compose start\` |
| Upgrade to a new kit | unpack it, copy your \`.env\` into it, \`docker compose up -d --build\`. A database backup is taken before migrations. |

Keep the Compose project name (\`team-tracker\`) the same on upgrades so the data
volumes are reused. Never delete the volumes (\`docker compose down -v\`) unless you
mean to erase everything.

## Restore a database backup

\`\`\`bash
docker compose stop app
docker compose exec -T db pg_restore -U tracker -d tracker --clean --if-exists < tracker-YYYY-MM-DD.dump
docker compose start app
\`\`\`

The secrets file must be the one from the same install.

## Licence

The app works fully without a licence key. A key from the product owner is
entered by an admin in the app and sets how many people can be added.
Third-party software and its licences: THIRD-PARTY-NOTICES.txt.
EOF

cd "$WORK"
COPYFILE_DISABLE=1 tar -czf "$OUT/$NAME.tar.gz" "$NAME"
cd "$OUT"
shasum -a 256 "$NAME.tar.gz" > "$NAME.tar.gz.sha256"
say "kit: $OUT/$NAME.tar.gz ($(du -h "$NAME.tar.gz" | cut -f1))"
cat "$NAME.tar.gz.sha256"
