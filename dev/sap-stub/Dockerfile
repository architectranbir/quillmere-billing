FROM node:24-alpine
WORKDIR /app
COPY server.mjs .
USER node
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD wget -qO- http://127.0.0.1:4004/health || exit 1
CMD ["node", "server.mjs"]
