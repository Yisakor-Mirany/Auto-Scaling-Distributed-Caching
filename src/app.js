'use strict';

const path = require('node:path');
const express = require('express');
const { cpuWork, clampIterations } = require('./compute');

// IDs become part of a Redis key, so keep them short and predictable.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class TimeoutError extends Error {
  constructor(ms) {
    super(`operation timed out after ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

/** Reject if `promise` does not settle within `ms`. Always clears its timer. */
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Simulated expensive operation (e.g. slow database query or external API).
 * It only WAITS; it does not use CPU. That is why /api/compute exists separately.
 */
async function loadFromSource(id, delayMs, instanceId) {
  await sleep(delayMs);
  return {
    id,
    value: `Expensive result for "${id}"`,
    generatedAt: new Date().toISOString(),
    generatedBy: instanceId,
  };
}

/**
 * Build the Express app. Dependencies are injected so tests can supply a fake
 * cache. In production `cache` is always the shared Redis client (src/redisCache.js);
 * the app never keeps cached data in process memory.
 */
function createApp({ cache, config, state = { shuttingDown: false }, logger = console }) {
  const app = express();
  app.disable('x-powered-by');

  // Identify the replica on every response, including static files and errors.
  app.use((req, res, next) => {
    res.set('X-Instance', config.instanceId);
    next();
  });

  app.use(express.static(path.join(__dirname, '..', 'public')));

  // ---------- Probes ----------

  // Liveness: the process is up and the event loop is responsive.
  // Deliberately does NOT check Redis; restarting pods would not fix Redis.
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', instance: config.instanceId, uptimeSeconds: Math.round(process.uptime()) });
  });

  // Readiness: should this pod receive traffic right now?
  app.get('/ready', async (req, res) => {
    let redis = 'unavailable';
    try {
      if (cache.isReady()) {
        await withTimeout(cache.ping(), config.redisCommandTimeoutMs);
        redis = 'ok';
      }
    } catch {
      redis = 'unavailable';
    }

    const ready = !state.shuttingDown && (redis === 'ok' || !config.readyRequiresRedis);
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'not-ready',
      shuttingDown: state.shuttingDown,
      redis,
      instance: config.instanceId,
    });
  });

  // ---------- Cache-Aside endpoint ----------

  app.get('/api/data/:id', async (req, res) => {
    const started = process.hrtime.bigint();
    const { id } = req.params;
    if (!ID_PATTERN.test(id)) {
      return res.status(400).json({ error: 'id must be 1-64 characters: letters, digits, "-" or "_"' });
    }

    const key = `data:${id}`;
    const elapsedMs = () => Number(process.hrtime.bigint() - started) / 1e6;
    let cacheError = null;

    // 1. Try the shared cache first (bounded by a timeout).
    try {
      if (!cache.isReady()) throw new Error('redis not connected');
      const cached = await withTimeout(cache.get(key), config.redisCommandTimeoutMs);
      if (cached !== null && cached !== undefined) {
        const payload = JSON.parse(cached);
        res.set('X-Cache', 'HIT');
        return res.json({ ...payload, cache: 'HIT', servedBy: config.instanceId, latencyMs: Math.round(elapsedMs()) });
      }
    } catch (err) {
      cacheError = err;
      logger.warn(`[cache] GET ${key} failed: ${err.message}`);
    }

    // 2. Cache miss (or Redis unavailable): do the expensive work.
    const payload = await loadFromSource(id, config.expensiveDelayMs, config.instanceId);

    // 3. Populate the cache with a TTL. Failure here must not fail the request.
    if (!cacheError) {
      try {
        await withTimeout(cache.set(key, JSON.stringify(payload), config.cacheTtlSeconds), config.redisCommandTimeoutMs);
      } catch (err) {
        cacheError = err;
        logger.warn(`[cache] SET ${key} failed: ${err.message}`);
      }
    }

    res.set('X-Cache', 'MISS');
    if (cacheError) res.set('X-Cache-Error', 'redis-unavailable');
    return res.json({
      ...payload,
      cache: 'MISS',
      cacheAvailable: !cacheError,
      servedBy: config.instanceId,
      latencyMs: Math.round(elapsedMs()),
    });
  });

  // ---------- CPU-bound endpoint (drives the HPA) ----------

  app.get('/api/compute', (req, res) => {
    const iterations = clampIterations(req.query.iterations, {
      defaultIterations: config.computeDefaultIterations,
      maxIterations: config.computeMaxIterations,
    });
    if (iterations === null) {
      return res.status(400).json({ error: 'iterations must be a positive integer' });
    }
    const started = process.hrtime.bigint();
    const hash = cpuWork(iterations);
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    return res.json({
      iterations,
      maxIterations: config.computeMaxIterations,
      hash,
      durationMs: Math.round(durationMs * 100) / 100,
      servedBy: config.instanceId,
    });
  });

  app.use((req, res) => res.status(404).json({ error: 'not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    logger.error(`[error] ${err.stack || err.message}`);
    res.status(500).json({ error: 'internal server error' });
  });

  return app;
}

module.exports = { createApp, withTimeout, TimeoutError, ID_PATTERN };
