FROM node:22-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
WORKDIR /checks
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && npx playwright install --with-deps --only-shell chromium
USER node
WORKDIR /checks/project
