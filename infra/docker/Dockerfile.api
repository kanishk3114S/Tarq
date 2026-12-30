# One image, two processes: the api and the worker differ only in their command (PRD 34).
FROM node:22.24.0-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY services/api/package.json services/api/
COPY packages/contracts/package.json packages/contracts/
COPY apps/web/package.json apps/web/
COPY e2e/package.json e2e/
RUN npm ci --ignore-scripts --omit=dev -w @tarq/api -w @tarq/contracts

FROM node:22.24.0-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /app/node_modules node_modules
COPY package.json ./
COPY config config
COPY packages/contracts packages/contracts
COPY services/api/package.json services/api/
COPY services/api/src services/api/src
USER node
WORKDIR /app/services/api
EXPOSE 4000
CMD ["node", "src/server.js"]
