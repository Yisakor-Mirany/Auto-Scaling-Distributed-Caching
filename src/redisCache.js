'use strict';

const { createClient } = require('redis');

/**
 * Thin wrapper around the official node-redis client.
 *
 * - disableOfflineQueue: commands fail immediately while disconnected instead
 *   of piling up in memory and waiting for a reconnect.
 * - reconnectStrategy: capped exponential back-off, never gives up.
 * - connectTimeout: bounds each connection attempt.
 *
 * Per-command timeouts are applied by the caller (see withTimeout in app.js)
 * so that the same logic can be unit tested with a fake store.
 */
function createRedisCache({ url, connectTimeoutMs, logger = console }) {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: connectTimeoutMs,
      reconnectStrategy: (retries) => Math.min(100 * 2 ** retries, 5000),
    },
  });

  let lastErrorLog = 0;
  client.on('error', (err) => {
    // Rate-limit error logs; reconnect loops can be noisy.
    const now = Date.now();
    if (now - lastErrorLog > 5000) {
      lastErrorLog = now;
      logger.warn(`[redis] ${err.message}`);
    }
  });
  client.on('ready', () => logger.log('[redis] connected and ready'));
  client.on('reconnecting', () => logger.log('[redis] reconnecting...'));

  return {
    async connect() {
      // Do not crash the process if Redis is down at startup; the client
      // keeps retrying in the background.
      client.connect().catch((err) => logger.warn(`[redis] initial connect failed: ${err.message}`));
    },
    isReady: () => client.isReady,
    get: (key) => client.get(key),
    set: (key, value, ttlSeconds) => client.set(key, value, { EX: ttlSeconds }),
    ping: () => client.ping(),
    async close() {
      if (client.isOpen) {
        try {
          await client.quit();
        } catch {
          client.destroy();
        }
      }
    },
  };
}

module.exports = { createRedisCache };
