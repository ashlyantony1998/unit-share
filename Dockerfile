FROM node:22-alpine
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
WORKDIR /app
RUN apk add --no-cache su-exec
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts
RUN mkdir -p /data && chown -R node:node /app
EXPOSE 3000
VOLUME /data
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
# Start as root only to fix ownership of the mounted volume (Fly/other hosts mount it root-owned), then drop to the node user.
CMD ["sh", "-c", "chown -R node:node \"$DATA_DIR\" && exec su-exec node node --disable-warning=ExperimentalWarning server.js"]
