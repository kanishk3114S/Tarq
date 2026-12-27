# Public values are fixed at build time, so each environment builds its own image.
FROM node:22.24.0-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/web/package.json apps/web/
COPY services/api/package.json services/api/
COPY packages/contracts/package.json packages/contracts/
COPY e2e/package.json e2e/
RUN npm ci --ignore-scripts -w @tarq/web
COPY config config
COPY apps/web apps/web
ARG VITE_API_BASE_URL
ARG VITE_APP_ENV
ARG VITE_ERROR_TRACKER_DSN=
ARG VITE_RELEASE=local
RUN npm run build -w @tarq/web

FROM node:22.24.0-slim
WORKDIR /app
COPY infra/web-server/server.mjs server.mjs
COPY --from=build /app/apps/web/dist dist
ENV NODE_ENV=production WEB_ROOT=dist HOST=0.0.0.0 PORT=5173
USER node
EXPOSE 5173
CMD ["node", "server.mjs"]
