# syntax=docker/dockerfile:1

FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run typecheck && npm run build:node

FROM node:22-slim AS runtime
WORKDIR /app

LABEL org.opencontainers.image.title="Trust Me Bro Center" \
      org.opencontainers.image.description="Self-hosted trust center with public portal, admin UI, gated document sharing, and MCP server." \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production \
    NODE_OPTIONS=--no-warnings \
    HOST=0.0.0.0 \
    PORT=8787 \
    DATA_DIR=/data \
    DATABASE_PATH=/data/trust-center.sqlite \
    STORAGE_DIR=/data/documents \
    PUBLIC_DIR=/app/public \
    MIGRATIONS_DIR=/app/migrations \
    POSTGRES_MIGRATIONS_DIR=/app/migrations-postgres

RUN mkdir -p /data/documents && chown -R node:node /data

COPY --from=builder --chown=node:node /app/dist-node/server.mjs ./dist-node/server.mjs
COPY --chown=node:node public ./public
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node migrations-postgres ./migrations-postgres

USER node

EXPOSE 8787
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["node", "/app/dist-node/server.mjs"]
