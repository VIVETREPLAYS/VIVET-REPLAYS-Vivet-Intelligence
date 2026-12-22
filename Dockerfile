FROM node:22-slim

ENV NODE_ENV=production \
    PORT=3000 \
    VIVET_DATA_DIR=/app/data

WORKDIR /app

COPY . .

# El motor ya viaja en vendor/; postinstall lo detecta y no descarga nada.
RUN npm ci --omit=dev \
    && mkdir -p /app/data \
    && chown -R node:node /app/data

USER node

EXPOSE 3000
VOLUME ["/app/data"]

CMD ["node", "--max-old-space-size=380 --expose-gc", "server/server.js"]
