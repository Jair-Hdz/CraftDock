# ==============================================================================
# Stage 1: Build React + Vite web frontend
# ==============================================================================
FROM oven/bun:1-debian AS builder

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY index.html tsconfig.json vite.config.ts tailwind.config.ts postcss.config.js ./
COPY shared ./shared
COPY src ./src
COPY server ./server

RUN bun run build:web

# ==============================================================================
# Stage 2: Production Linux x64 runtime (Bun + Java/Bedrock/playit support)
# ==============================================================================
FROM oven/bun:1-debian AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    tar \
    gzip \
    libcurl4 \
    libssl3 \
    zlib1g \
    tini \
    gosu \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --shell /bin/bash --uid 1000 craftdock

WORKDIR /app

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/bun.lock ./bun.lock
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/shared ./shared
COPY --from=builder /app/server ./server
COPY --from=builder /app/dist/web ./dist/web

ENV NODE_ENV=production
ENV CRAFTDOCK_VPS_MODE=1
ENV CRAFTDOCK_HOST=0.0.0.0
ENV CRAFTDOCK_PORT=3847
ENV CRAFTDOCK_DATA_DIR=/data
ENV CRAFTDOCK_NO_BROWSER=1

EXPOSE 3847

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3847/api/auth/me > /dev/null || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "mkdir -p \"${CRAFTDOCK_DATA_DIR:-/data}\" && chown -R craftdock:craftdock \"${CRAFTDOCK_DATA_DIR:-/data}\" && exec gosu craftdock bun server/index.ts"]
