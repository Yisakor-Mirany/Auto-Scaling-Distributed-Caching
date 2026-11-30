'use strict';

const config = require('./config');
const { createApp } = require('./app');
const { createRedisCache } = require('./redisCache');

const cache = createRedisCache({ url: config.redisUrl, connectTimeoutMs: config.redisConnectTimeoutMs });
const state = { shuttingDown: false };
const app = createApp({ cache, config, state });

cache.connect();

const server = app.listen(config.port, () => {
  console.log(`[server] ${config.instanceId} listening on port ${config.port} (redis: ${config.redisUrl})`);
});

// Keep-alive must outlive typical proxy idle timeouts to avoid reset connections.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// Graceful shutdown: Kubernetes sends SIGTERM before killing a pod (e.g. during
// HPA scale-down). Fail readiness first, finish in-flight requests, then exit.
function shutdown(signal) {
  if (state.shuttingDown) return;
  state.shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down gracefully`);

  const forceExit = setTimeout(() => {
    console.warn('[server] forcing exit after 10s');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async () => {
    await cache.close();
    console.log('[server] closed cleanly');
    process.exit(0);
  });
  // Close idle keep-alive sockets so server.close() can finish.
  server.closeIdleConnections();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
