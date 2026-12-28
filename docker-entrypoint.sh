#!/bin/sh
set -e

# unRAID-style user mapping (default: nobody/users)
PUID="${PUID:-99}"
PGID="${PGID:-100}"

if [ "$(id -u)" = "0" ]; then
  chown -R "$PUID:$PGID" /config 2>/dev/null || true
  exec su-exec "$PUID:$PGID" node /app/server/dist/index.js
fi

exec node /app/server/dist/index.js
