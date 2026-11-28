# Ponnomela (পণ্য মেলা) Production Dockerfile for Google Cloud Run
# Multi-stage build: compiles Vite frontend & native SQLite bindings in Stage 1,
# then copies only production runtime artifacts into a minimal Node 22 Stage 2 image.

# ---------------- Stage 1: Build & Prune Dependencies ----------------
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Native build toolchain for better-sqlite3 compilation if prebuilds are unavailable
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts server.ts ./
COPY server ./server
COPY src ./src

# Build Vite client bundle (/app/dist + /app/dist/src/assets) and prune devDependencies
RUN npm run build && npm prune --omit=dev

# ---------------- Stage 2: Production Runtime ----------------
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV DATA_DIR=/app/data

# Copy production dependencies, compiled Vite output, and TypeScript server files
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json tsconfig.json server.ts ./
COPY --chown=node:node validate_deployment.sh ./
COPY --chown=node:node server ./server
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node src/data ./src/data

# Prepare /app/data (SQLite ponnomela.db + WAL files) and /app/data/uploads (media)
RUN mkdir -p /app/data /app/data/uploads \
    && chown -R node:node /app/data \
    && chmod -R 755 /app/data \
    && chmod 755 /app/validate_deployment.sh

VOLUME ["/app/data"]

USER node

# Google Cloud Run routes external HTTP traffic to PORT (8080 by default)
EXPOSE 8080

# Launch tsx directly as PID 1 so Cloud Run SIGTERM signals trigger a clean shutdown
CMD ["./node_modules/.bin/tsx", "server.ts"]

