# Self-hosted build of the site (see deploy/README.md).
# Node 24 ships npm 11, which the lockfile was written with: `npm ci` fails on npm 10.
FROM node:24-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# The public pages are prerendered at build time, so the build reads the
# database: the .env file is mounted as a build secret (never copied into an
# image layer). NEXT_PUBLIC_* values are inlined into the browser bundle here.
FROM deps AS build
COPY . .
RUN --mount=type=secret,id=env,target=/run/secrets/env \
    set -a && . /run/secrets/env && set +a && \
    BUILD_STANDALONE=1 npm run build

# `docker compose run --rm migrate` applies pending Prisma migrations.
FROM build AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

FROM base AS runner
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
