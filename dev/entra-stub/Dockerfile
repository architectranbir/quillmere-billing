FROM node:24-alpine
# Newest fixes, and no package manager: this image only runs one file.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn*
WORKDIR /app
COPY server.mjs .
USER node
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD wget -qO- http://127.0.0.1:4005/health || exit 1
CMD ["node", "server.mjs"]
