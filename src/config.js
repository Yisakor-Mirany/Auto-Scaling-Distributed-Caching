'use strict';

const os = require('node:os');

function intFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function boolFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

const config = {
  port: intFromEnv('PORT', 3000),
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  // Cache-Aside settings (assignment: 60-second TTL, 500 ms expensive operation)
  cacheTtlSeconds: intFromEnv('CACHE_TTL_SECONDS', 60),
  expensiveDelayMs: intFromEnv('EXPENSIVE_DELAY_MS', 500),
  // Every Redis command is bounded by this timeout so a slow/unreachable
  // Redis can never hang a request.
  redisCommandTimeoutMs: intFromEnv('REDIS_COMMAND_TIMEOUT_MS', 250),
  redisConnectTimeoutMs: intFromEnv('REDIS_CONNECT_TIMEOUT_MS', 2000),
  // /api/compute bounds (keeps the CPU endpoint from being abused)
  computeDefaultIterations: intFromEnv('COMPUTE_DEFAULT_ITERATIONS', 20000),
  computeMaxIterations: intFromEnv('COMPUTE_MAX_ITERATIONS', 200000),
  // If true, /ready returns 503 when Redis is unreachable. Default false:
  // the app still serves (slowly) without Redis, and failing readiness on a
  // shared dependency would remove EVERY pod from the Service at once.
  readyRequiresRedis: boolFromEnv('READY_REQUIRES_REDIS', false),
  // In Kubernetes POD_NAME is injected via the Downward API; hostname is the
  // pod name anyway, so it is a safe fallback (and the container ID in Docker).
  instanceId: process.env.POD_NAME || os.hostname(),
};

module.exports = config;
