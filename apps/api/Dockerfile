# Production images for the API. Build from the repository root, for example:
#   docker build -f apps/api/Dockerfile --target runtime -t vrinoor-api:<version> .
#   docker build -f apps/api/Dockerfile --target migrate -t vrinoor-migrate:<version> .

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN npm install -g pnpm@10.33.4
WORKDIR /repo

# Full install and build. Dev dependencies are needed to build and to run Prisma migrations.
FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter @jewellery/api...
RUN pnpm --filter @jewellery/api... run build

# Runs `prisma migrate deploy` once per release, before the new API container starts.
FROM build AS migrate
WORKDIR /repo/packages/database
CMD ["pnpm", "run", "db:deploy"]

# Production dependencies only.
# Clear the full install first: pnpm will not replace node_modules non-interactively. Then reinstall
# production dependencies only. The postinstall step regenerates the Prisma client here.
FROM build AS prod-deps
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules \
 && CI=true pnpm install --frozen-lockfile --prod --filter @jewellery/api...

# Runtime: built output and production dependencies, run as the unprivileged node user.
FROM base AS runtime
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=3001
WORKDIR /repo
COPY --from=prod-deps /repo/package.json ./
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=prod-deps /repo/apps/api/package.json ./apps/api/
COPY --from=prod-deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=prod-deps /repo/apps/api/dist ./apps/api/dist
COPY --from=prod-deps /repo/packages/database/package.json ./packages/database/
COPY --from=prod-deps /repo/packages/database/node_modules ./packages/database/node_modules
COPY --from=prod-deps /repo/packages/database/dist ./packages/database/dist
USER node
WORKDIR /repo/apps/api
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.API_PORT || 3001) + '/api/v1/health/live').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]
