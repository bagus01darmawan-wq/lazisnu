FROM node:24-alpine AS build
WORKDIR /app
COPY apps/whatsapp-gateway/package.json apps/whatsapp-gateway/package-lock.json ./
RUN npm ci --ignore-scripts --legacy-peer-deps --omit=optional --no-audit --no-fund
COPY apps/whatsapp-gateway/tsconfig.json ./
COPY apps/whatsapp-gateway/scripts ./scripts
COPY apps/whatsapp-gateway/audit ./audit
COPY apps/whatsapp-gateway/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production TZ=Asia/Jakarta
# The session lease requires util-linux flock, including its -E option.
RUN apk add --no-cache util-linux
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
CMD ["node", "dist/index.js"]
