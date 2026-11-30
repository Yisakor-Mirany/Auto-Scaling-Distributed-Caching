'use strict';

/**
 * Sustained CPU load for GET /api/compute, used to trigger the HPA.
 * Run it long enough (default 180 s) for metrics-server to report the
 * higher CPU usage (it scrapes roughly every 15-60 s) and for the HPA to react.
 *
 * Examples:
 *   npm run load:cpu -- --url "$(minikube service cache-app --url)" --connections 20 --duration 180
 *   npm run load:cpu -- --url http://127.0.0.1:3000 --iterations 40000
 */
const { readOptions, runLoad, printTally } = require('./lib/loadtest');

async function main() {
  const opts = readOptions({ url: 'http://127.0.0.1:3000', connections: 20, duration: 180, iterations: 20000, reconnectRate: 20 });
  const requests = [{ method: 'GET', path: `/api/compute?iterations=${opts.iterations}` }];
  const run = await runLoad({ title: 'Sustained CPU load test (GET /api/compute)', ...opts, requests });
  printTally(run, { showCache: false });
  console.log('\nNow watch scale-down: the HPA waits 120 s (stabilization window) after load stops.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
