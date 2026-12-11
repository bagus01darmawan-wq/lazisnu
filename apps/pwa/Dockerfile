FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
COPY apps/pwa/package.json apps/pwa/
RUN pnpm --filter @lazisnu/pwa install --frozen-lockfile

COPY apps/pwa/index.html apps/pwa/tsconfig.json apps/pwa/vite.config.ts apps/pwa/
COPY apps/pwa/public/ apps/pwa/public/
COPY apps/pwa/src/ apps/pwa/src/
RUN pnpm --filter @lazisnu/pwa build

FROM node:24-alpine AS runner
WORKDIR /app
ARG PWA_REVISION=local
LABEL org.opencontainers.image.revision=$PWA_REVISION
ENV NODE_ENV=production PORT=4173 PWA_HOST=0.0.0.0 PWA_REVISION=$PWA_REVISION

COPY apps/pwa/server.mjs ./
COPY --from=build /app/apps/pwa/dist ./dist

USER node
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "require('node:http').get('http://127.0.0.1:' + process.env.PORT + '/health', response => { response.resume(); process.exitCode = response.statusCode === 200 ? 0 : 1; }).on('error', () => { process.exitCode = 1; });"]
CMD ["node", "server.mjs"]
