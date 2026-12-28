# ---------- build ----------
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY server server
COPY web web
RUN npm run build

# ---------- runtime ----------
FROM node:24-alpine
RUN apk add --no-cache su-exec
ENV NODE_ENV=production \
    ROMICLE_DOCKER=1
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
RUN npm ci --omit=dev --workspace server && npm cache clean --force
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

# shown under System → Status; last so it doesn't invalidate the layers above
ARG GIT_SHA=
ENV ROMICLE_COMMIT=$GIT_SHA

EXPOSE 8484
VOLUME ["/config", "/roms", "/downloads"]
ENTRYPOINT ["/docker-entrypoint.sh"]
