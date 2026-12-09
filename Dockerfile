FROM node:22-bookworm-slim
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
WORKDIR /app/server
COPY server/package.json ./
COPY server/src ./src
COPY server/scripts ./scripts
COPY server/migrations ./migrations
COPY shared /app/shared
RUN node --input-type=module -e "await import('../shared/contact.js')"
USER node
CMD ["node", "src/index.mjs"]
