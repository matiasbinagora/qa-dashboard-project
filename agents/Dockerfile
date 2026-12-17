FROM node:22-bookworm-slim
WORKDIR /opt/daymark
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY agents/package.json agents/contracts.ts agents/roles.ts agents/worker.ts agents/codex-smoke.ts ./agents/
USER node
WORKDIR /workspace
ENTRYPOINT ["/opt/daymark/node_modules/.bin/tsx", "/opt/daymark/agents/worker.ts"]
