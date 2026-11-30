'use strict';

const { parseArgs } = require('node:util');
const autocannon = require('autocannon');

/**
 * Shared helpers for the Autocannon load scripts.
 * Options can come from CLI flags (--url ...) or environment variables
 * (URL=...), so the scripts work the same on Windows, macOS and Linux.
 */
function readOptions(defaults) {
  const { values } = parseArgs({
    options: {
      url: { type: 'string' },
      connections: { type: 'string' },
      duration: { type: 'string' },
      keys: { type: 'string' },
      iterations: { type: 'string' },
      'reconnect-rate': { type: 'string' },
    },
    allowPositionals: false,
  });
  const pick = (flag, env, fallback) => values[flag] ?? process.env[env] ?? fallback;
  const toInt = (v) => Number.parseInt(v, 10);
  return {
    url: String(pick('url', 'TARGET_URL', defaults.url)).replace(/\/$/, ''),
    connections: toInt(pick('connections', 'CONNECTIONS', defaults.connections)),
    duration: toInt(pick('duration', 'DURATION', defaults.duration)),
    keys: toInt(pick('keys', 'KEYS', defaults.keys ?? 20)),
    iterations: toInt(pick('iterations', 'ITERATIONS', defaults.iterations ?? 20000)),
    // Close and reopen each connection after N requests so kube-proxy can
    // re-balance it onto a (possibly new) pod. 0 disables.
    reconnectRate: toInt(pick('reconnect-rate', 'RECONNECT_RATE', defaults.reconnectRate ?? 0)),
  };
}

/** Header array from http-parser-js is flat: [name, value, name, value, ...]. */
function headerValue(rawHeaders, name) {
  const lower = name.toLowerCase();
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if (String(rawHeaders[i]).toLowerCase() === lower) return String(rawHeaders[i + 1]);
  }
  return undefined;
}

/**
 * Run autocannon and tally X-Instance (which replica answered) and X-Cache
 * (HIT/MISS) for every response, plus latency per cache result.
 */
async function runLoad({ title, url, connections, duration, reconnectRate, requests }) {
  const tally = {
    instances: new Map(),
    cache: { HIT: { count: 0, totalMs: 0 }, MISS: { count: 0, totalMs: 0 } },
    redisErrors: 0,
  };
  const lastByClient = new WeakMap();

  const opts = {
    title,
    url,
    connections,
    duration,
    requests,
    timeout: 30,
    setupClient(client) {
      client.on('headers', ({ headers }) => {
        lastByClient.set(client, {
          instance: headerValue(headers, 'x-instance') || 'unknown',
          cache: headerValue(headers, 'x-cache'),
          redisError: headerValue(headers, 'x-cache-error'),
        });
      });
    },
  };
  if (reconnectRate > 0) opts.reconnectRate = reconnectRate;

  console.log(`\n${title}\n  target=${url} connections=${connections} duration=${duration}s reconnectRate=${reconnectRate || 'off'}\n`);

  const instance = autocannon(opts);
  instance.on('response', (client, statusCode, resBytes, responseTime) => {
    const last = lastByClient.get(client);
    if (!last) return;
    tally.instances.set(last.instance, (tally.instances.get(last.instance) || 0) + 1);
    if (last.cache && tally.cache[last.cache]) {
      tally.cache[last.cache].count += 1;
      tally.cache[last.cache].totalMs += responseTime;
    }
    if (last.redisError) tally.redisErrors += 1;
  });
  autocannon.track(instance, { renderProgressBar: process.stdout.isTTY });

  const result = await instance;
  return { result, tally };
}

function printTally({ result, tally }, { showCache }) {
  console.log('\nResponses per replica (X-Instance):');
  const total = [...tally.instances.values()].reduce((a, b) => a + b, 0);
  for (const [name, count] of [...tally.instances.entries()].sort()) {
    console.log(`  ${name.padEnd(45)} ${String(count).padStart(8)}  (${((count / total) * 100).toFixed(1)}%)`);
  }
  if (tally.instances.size <= 1) {
    console.log('  NOTE: only one replica answered. If you used kubectl port-forward, that is expected;');
    console.log('        see README "Why port-forward only hits one pod".');
  }
  if (showCache) {
    const { HIT, MISS } = tally.cache;
    const avg = (c) => (c.count ? (c.totalMs / c.count).toFixed(1) : '-');
    const ratio = HIT.count + MISS.count ? ((HIT.count / (HIT.count + MISS.count)) * 100).toFixed(1) : '-';
    console.log('\nCache results (X-Cache):');
    console.log(`  HIT : ${HIT.count} responses, avg ${avg(HIT)} ms`);
    console.log(`  MISS: ${MISS.count} responses, avg ${avg(MISS)} ms`);
    console.log(`  Hit ratio: ${ratio}%`);
    if (tally.redisErrors) console.log(`  Responses with X-Cache-Error (Redis unavailable): ${tally.redisErrors}`);
  }
  console.log(`\nNon-2xx responses: ${result.non2xx}, errors: ${result.errors}, timeouts: ${result.timeouts}`);
}

module.exports = { readOptions, runLoad, printTally };
