# Documentation site: a standalone Next.js build from the monorepo.
# Build with the repository root as the context:
#   docker build -f apps/docs/Dockerfile -t mengbot-docs .
FROM node:24-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
RUN npm install -g pnpm@10.33.0 && npm config set registry https://registry.npmmirror.com
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/docs/package.json apps/docs/package.json
COPY cloudflare/control-plane/package.json cloudflare/control-plane/package.json
# package.json's prepare script must load, even though it no-ops without .git.
COPY scripts/install-git-hooks.mjs scripts/install-git-hooks.mjs
RUN pnpm install --frozen-lockfile --filter @mengbot/docs...
COPY public/app-icon.svg public/app-icon.svg
COPY apps/docs apps/docs
RUN cd apps/docs && NEXT_STANDALONE=1 pnpm build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/docs/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/docs/.next/static ./apps/docs/.next/static
COPY --from=build --chown=node:node /repo/apps/docs/public ./apps/docs/public
USER node
EXPOSE 3000
CMD ["node", "apps/docs/server.js"]
