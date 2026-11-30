# syntax=docker/dockerfile:1

# ---------- Stage 1: install production dependencies only ----------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# ---------- Stage 2 (optional target): in-cluster load generator ----------
# Build with:  docker build --target loadtest -t cache-app-loadtest:1.0 .
# Includes autocannon (a devDependency) so load can be generated INSIDE the
# cluster against the ClusterIP Service. Not used by the app Deployment.
FROM node:22-alpine AS loadtest
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node scripts ./scripts
USER node
ENTRYPOINT ["node"]
CMD ["scripts/load-cpu.js"]

# ---------- Stage 3 (default): minimal runtime image ----------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app

# Copy only what the app needs at runtime; files are owned by root and
# read-only for the app user, which cannot modify its own code.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public

# The official Node image ships a non-root "node" user (uid 1000).
USER node

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||3000)+'/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

# Run node directly (not via npm) so SIGTERM reaches the app for graceful shutdown.
CMD ["node", "src/server.js"]
