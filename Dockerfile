FROM node:22-bookworm-slim
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/src ./src
COPY server/scripts ./scripts
COPY server/migrations ./migrations
COPY shared /app/shared
USER node
CMD ["node", "src/index.mjs"]
