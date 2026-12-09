FROM node:24-trixie-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates chromium fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --chown=node:node server.js report.js ./
COPY --chown=node:node public ./public
RUN chown node:node /app

ENV NODE_ENV=production CHROMIUM_PATH=/usr/bin/chromium PORT=3000
USER node
EXPOSE 3000
CMD ["node", "--env-file-if-exists=.env", "server.js"]
