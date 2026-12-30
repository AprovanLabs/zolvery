# The Zolvery server. Build from the repository root:
#   docker build --platform linux/amd64 -f deploy/Dockerfile -t zolvery:local .
# See deploy/README.md.

FROM node:24-trixie-slim AS build
RUN corepack enable
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=1
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY vendor ./vendor
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile && pnpm build && rm dist/cli.mjs

FROM node:24-trixie-slim
# Only Node is needed at run time. Nothing in the image can raise privileges.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* /usr/local/bin/corepack /usr/local/bin/npm \
      /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/docker-entrypoint.sh \
 && find / -xdev -type f -perm /6000 -exec chmod a-s {} + \
 && install -d -o 1000 -g 1000 -m 700 /data
WORKDIR /app
# Owned by root, so the server can't change its own code.
COPY --from=build /src/dist ./
COPY deploy/healthcheck.sh /usr/local/bin/zolvery-health
COPY deploy/zolvery-backup.sh /usr/local/bin/zolvery-backup

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3700 \
    DATA_DIR=/data \
    TRUSTED_PROXIES=private \
    MALLOC_ARENA_MAX=2
USER 1000:1000
EXPOSE 3700
ENTRYPOINT []
# The same flags as `pnpm start`.
CMD ["node", "--max-old-space-size=96", "--max-semi-space-size=4", "/app/server.mjs"]
