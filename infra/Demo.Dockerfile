FROM node:22-bookworm-slim
WORKDIR /pilot
ENV NEXT_TELEMETRY_DISABLED=1 DAYMARK_DB_HOST=127.0.0.1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && chown -R node:node .next
USER node
CMD ["node","scripts/demo.mjs"]
