'use strict';

/**
 * Cache latency test for GET /api/data/:id.
 *
 * Requests are spread over a small pool of ids (--keys). The first request
 * for each id is a MISS (~500 ms); later requests within 60 s are HITs.
 *
 * Examples:
 *   npm run load:cache -- --url http://127.0.0.1:3000 --connections 10 --duration 20
 *   npm run load:cache -- --url "$(minikube service cache-app --url)" --keys 50
 */
const { readOptions, runLoad, printTally } = require('./lib/loadtest');

async function main() {
  const opts = readOptions({ url: 'http://127.0.0.1:3000', connections: 10, duration: 20, keys: 20, reconnectRate: 50 });
  const requests = [
    {
      method: 'GET',
      setupRequest(req) {
        const id = `load-${Math.floor(Math.random() * opts.keys)}`;
        return { ...req, path: `/api/data/${id}` };
      },
    },
  ];
  const run = await runLoad({ title: 'Cache-Aside latency test (GET /api/data/:id)', ...opts, requests });
  printTally(run, { showCache: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
