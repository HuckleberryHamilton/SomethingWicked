# SomethingWicked shard. No runtime dependencies, so no npm install is needed.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data STATIC=dist NODE_NO_WARNINGS=1
COPY package.json ./
COPY shared ./shared
COPY client ./client
COPY server ./server
COPY web ./web
COPY tools ./tools
RUN node tools/build.js && mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server/index.js"]
