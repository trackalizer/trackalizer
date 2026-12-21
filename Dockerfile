# syntax=docker/dockerfile:1

# Base images are pinned by digest; Renovate updates the digests by pull request (renovate.json).
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN npm install -g pnpm@12.29.0
WORKDIR /app

# Only the manifests, so dependency layers are cached between source changes
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/

# Production dependencies of the server, on Alpine like the runtime (better-sqlite3 ships musl
# binaries; the build tools are only a fallback). Better Auth lists build and test tools
# (vitest, drizzle-kit, react-dom …) as optional peers that pnpm installs along – the server never
# loads them, so they are removed – as are better-sqlite3's sources and its binaries for other
# systems (only the musl ones are used). Type definitions, source maps, TypeScript sources and
# READMEs of the packages go as well: node never loads them (it strips types only outside
# node_modules).
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS prod-deps
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN npm install -g pnpm@12.29.0 && apk add --no-cache python3 make g++
WORKDIR /app
COPY --from=manifests /app ./
RUN pnpm install --frozen-lockfile --prod --filter @trackalizer/server... \
 && cd node_modules/.pnpm \
 && rm -rf vitest@* @vitest+* vite@* rolldown@* @rolldown+* lightningcss* esbuild@* @esbuild+* @esbuild-kit+* \
    drizzle-kit@* @drizzle-team+brocli@* react@* react-dom@* scheduler@* @types+* typescript@* tsx@* jiti@* \
    chai@* tinybench@* why-is-node-running@* postcss@* terser@* \
 && find . -type f \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' \
    -o -name '*.ts' -o -name '*.mts' -o -name '*.cts' -o -iname '*.md' \) -delete \
 && cd better-sqlite3@*/node_modules/better-sqlite3 \
 && rm -rf deps src prebuilds/darwin-* prebuilds/win32-* prebuilds/linux-x64.node prebuilds/linux-arm64.node

# Build the web app
FROM manifests AS build
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @trackalizer/web...
COPY packages packages
COPY apps/web apps/web
RUN pnpm --filter @trackalizer/web build

# Code update for the Android app (JavaScript bundle, Expo Updates): built with every image, so
# a deploy also updates the installed apps. Only the export goes into the final image.
FROM manifests AS mobile-update
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @trackalizer/mobile...
COPY packages packages
COPY apps/mobile apps/mobile
RUN node apps/mobile/scripts/export-update.mjs /app/mobile-update

# Alpine keeps the image small; setpriv (util-linux) is what the entrypoint drops privileges with.
# tini runs as PID 1: it passes signals on to Trackalizer and reaps processes left behind (the
# watchdogs of busybox `timeout` in the entrypoint), which node as PID 1 never does.
# The package managers of the base image (npm, npx, corepack, yarn) are removed: nothing runs them
# at runtime, and their bundled dependencies only add findings to vulnerability scans. apk upgrade
# brings in Alpine's security fixes (zlib, OpenSSL, busybox …) published after the base image.
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS runtime
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && apk upgrade --no-cache \
 && apk add --no-cache setpriv tini
# UV_THREADPOOL_SIZE: libuv's threadpool (default 4) also serves password hashing and DNS lookups;
# a hanging backup share can occupy up to three threads (see apps/server/src/backup.ts).
ENV NODE_ENV=production \
    HOME=/tmp \
    UV_THREADPOOL_SIZE=8 \
    PORT=3000 \
    DATABASE_PATH=/data/trackalizer.db \
    BACKUP_PATH=/backups \
    APP_PATH=/data/app \
    UPDATES_PATH=/app/mobile-update \
    WEB_DIST=/app/apps/web/dist
WORKDIR /app
COPY --from=prod-deps /app ./
COPY packages packages
COPY apps/server apps/server
COPY --from=build /app/apps/web/dist apps/web/dist
COPY --from=mobile-update /app/mobile-update /app/mobile-update
COPY deploy/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
VOLUME ["/data", "/backups"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
WORKDIR /app/apps/server
# -s: also reaps when it is not PID 1 (`init: true` / `docker run --init` put docker-init first)
ENTRYPOINT ["/sbin/tini", "-s", "--", "docker-entrypoint.sh"]
CMD ["node", "src/index.ts"]
