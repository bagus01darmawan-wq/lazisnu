# syntax=docker/dockerfile:1
ARG NODE_BASE=node:24.15.0-alpine@sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f
FROM ${NODE_BASE} AS build
WORKDIR /app
RUN corepack enable

# The root packageManager pins pnpm; keep the staging lockfile and patches.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
COPY apps/pwa/package.json apps/pwa/
RUN pnpm --filter @lazisnu/pwa install --frozen-lockfile
COPY apps/pwa/index.html apps/pwa/tsconfig.json apps/pwa/vite.config.ts apps/pwa/
COPY apps/pwa/public/ apps/pwa/public/
COPY apps/pwa/src/ apps/pwa/src/
RUN pnpm --filter @lazisnu/pwa typecheck && pnpm --filter @lazisnu/pwa build

FROM ${NODE_BASE} AS runtime
WORKDIR /app
ARG PWA_REVISION=local
LABEL org.opencontainers.image.revision=$PWA_REVISION
ENV NODE_ENV=production PORT=4173 PWA_HOST=0.0.0.0 PWA_REVISION=$PWA_REVISION
COPY apps/pwa/server.mjs ./server.mjs
COPY --from=build /app/apps/pwa/dist ./dist
USER node
EXPOSE 4173
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/health', { signal: AbortSignal.timeout(3500) }).then(async r => { const j = await r.json(); if (!r.ok || j.data?.status !== 'ready' || j.data.revision !== process.env.PWA_REVISION) process.exitCode = 1; }).catch(() => { process.exitCode = 1; });"]
CMD ["node", "server.mjs"]
