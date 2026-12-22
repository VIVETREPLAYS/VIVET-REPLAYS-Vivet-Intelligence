FROM node:22-slim AS legacy-build

WORKDIR /app

# El lector de replays .hbr es C nativo; se compila aquí y se copia al runtime.
RUN apt-get update \
    && apt-get install -y --no-install-recommends gcc libc6-dev zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

COPY scripts ./scripts
COPY server/legacy ./server/legacy

RUN node scripts/build-legacy.js

FROM node:22-slim

ENV NODE_ENV=production \
    PORT=3000 \
    VIVET_DATA_DIR=/app/data

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends zlib1g \
    && rm -rf /var/lib/apt/lists/*

COPY . .

# El motor ya viaja en vendor/; postinstall lo detecta y no descarga nada.
RUN npm ci --omit=dev \
    && mkdir -p /app/data /app/server/legacy/bin \
    && chown -R node:node /app/data

# Sobrescribe cualquier binario local con el compilado para Linux.
COPY --from=legacy-build /app/server/legacy/bin/hbr-export /app/server/legacy/bin/hbr-export
RUN chmod 755 /app/server/legacy/bin/hbr-export

USER node

EXPOSE 3000
VOLUME ["/app/data"]

CMD ["node", "--max-old-space-size=400", "server/server.js"]
