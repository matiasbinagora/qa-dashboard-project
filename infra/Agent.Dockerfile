FROM node:22-bookworm-slim
WORKDIR /pilot
COPY package.json package-lock.json ./
COPY infra/package*.json ./infra/
RUN npm ci --no-audit --no-fund && npm ci --prefix infra --omit=dev --no-audit --no-fund
COPY agents/ agents/
COPY lib/ lib/
COPY infra/src/ infra/src/
USER node
ENTRYPOINT ["node", "--import", "tsx", "infra/src/worker.mts"]
