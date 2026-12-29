# syntax=docker/dockerfile:1
#
# Team Tracker: self-hosted image.
#   docker compose up -d          (see docker-compose.yml and docs/self-hosting.md)
#
# Build:  docker build -t team-tracker .
# Needs internet access at build time only (npm packages, Google Fonts are
# downloaded once and served by the app itself). The running container
# contacts nothing unless an admin turns integrations on.

ARG NODE_IMAGE=node:24-alpine

# ── 1. Dependencies (incl. dev tools needed to build) ─────────────────────────
FROM ${NODE_IMAGE} AS deps
WORKDIR /src
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ── 2. Build ──────────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS build
WORKDIR /src
RUN apk add --no-cache libc6-compat
COPY --from=deps /src/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 \
    BUILD_STANDALONE=1 \
    NODE_ENV=production
# No database at build time: migrations run when the container starts.
RUN env -u DATABASE_URL npx next build
# The migration script runs before the server, outside Next's bundle: bundle
# it with its dependencies (drizzle-orm, pg, Neon driver) into one file.
RUN npx esbuild scripts/migrate.mjs --bundle --platform=node --format=esm --target=node22 \
      --external:pg-native --log-level=warning \
      --banner:js="import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);" \
      --outfile=/out/migrate.mjs
# Licence texts of the packages the app uses (the minimal server leaves them out).
RUN node scripts/third-party-notices.mjs /out/THIRD-PARTY-NOTICES.txt

# ── 3. Runtime ────────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS runner
# tini: signal handling for a clean shutdown. postgresql17-client: pg_dump for
# the safety backup taken before migrations (works with PostgreSQL 13–17;
# newer servers fall back to a JSON backup).
RUN apk add --no-cache tini postgresql17-client \
 && mkdir -p /data && chown node:node /data
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP_DIR=/app \
    DATA_DIR=/data \
    SCHEDULER=on

# Minimal server produced by `output: "standalone"` (its traced node_modules
# include the native/WASM packages: @node-rs/argon2, @electric-sql/pglite,
# exceljs, jspdf, sharp), plus static assets, migrations and scripts.
COPY --from=build --chown=node:node /src/.next/standalone ./
COPY --from=build --chown=node:node /src/.next/static ./.next/static
COPY --from=build --chown=node:node /src/public ./public
COPY --from=build --chown=node:node /src/drizzle ./drizzle
COPY --from=build --chown=node:node /out/migrate.mjs ./scripts/migrate.mjs
COPY --from=build --chown=node:node /out/THIRD-PARTY-NOTICES.txt ./THIRD-PARTY-NOTICES.txt
COPY --chown=node:node --chmod=755 scripts/docker-entrypoint.sh ./scripts/docker-entrypoint.sh

USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1

ENTRYPOINT ["/sbin/tini", "--", "/app/scripts/docker-entrypoint.sh"]
