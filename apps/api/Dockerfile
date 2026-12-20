# syntax=docker/dockerfile:1
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile=false
RUN pnpm --filter "./packages/**" build && pnpm --filter @specferry/api build
# swagger-jsdoc builds the API docs from the route annotations at startup, so ship those sources too.
RUN pnpm --filter @specferry/api deploy --prod --legacy /out && cp -r apps/api/dist /out/dist \
    && mkdir -p /out/src && cp -r apps/api/src/routes apps/api/src/docs /out/src/

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY --from=build /out .
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:4000/api/v1/health || exit 1
CMD ["node", "dist/server.js"]
