# Production image for the storefront. Build from the repository root:
#   docker build -f apps/storefront/Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://<domain>/api/v1 -t vrinoor-storefront:<version> .
# NEXT_PUBLIC_* values are inlined into the browser bundle at build time, so the public API URL is a build argument.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@10.33.4
WORKDIR /repo

FROM base AS build
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
COPY . .
RUN pnpm install --frozen-lockfile --filter @jewellery/storefront...
RUN pnpm --filter @jewellery/storefront run build

# Clear the full install first: pnpm will not replace node_modules non-interactively.
FROM build AS prod-deps
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules \
 && CI=true pnpm install --frozen-lockfile --prod --filter @jewellery/storefront...

FROM base AS runtime
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /repo
COPY --from=prod-deps /repo/package.json ./
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=prod-deps /repo/apps/storefront ./apps/storefront
USER node
WORKDIR /repo/apps/storefront
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/').then(r => process.exit(r.status < 500 ? 0 : 1), () => process.exit(1))"]
CMD ["./node_modules/.bin/next", "start", "--port", "3000"]
