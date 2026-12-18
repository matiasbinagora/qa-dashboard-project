FROM node:22-bookworm-slim
WORKDIR /pilot
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
ENV NEXT_TELEMETRY_DISABLED=1
COPY app/ app/
COPY lib/ lib/
COPY public/ public/
COPY agents/ agents/
COPY tsconfig.json next.config.ts ./
RUN npm run build
USER node
CMD ["node_modules/.bin/next","start","--hostname","0.0.0.0"]
