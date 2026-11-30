'use strict';

const crypto = require('node:crypto');

/**
 * Genuinely CPU-bound work: repeatedly SHA-256 hash a buffer.
 * Unlike setTimeout-based delays (which leave the CPU idle), this consumes
 * real CPU time, so it moves the pod's CPU metric and can trigger the HPA.
 *
 * Note: this runs on the main event loop and blocks it for its duration.
 * That is intentional for a simple demo and is bounded by COMPUTE_MAX_ITERATIONS.
 */
function cpuWork(iterations) {
  let digest = Buffer.from('ad371-week07');
  for (let i = 0; i < iterations; i += 1) {
    digest = crypto.createHash('sha256').update(digest).digest();
  }
  return digest.toString('hex');
}

function clampIterations(raw, { defaultIterations, maxIterations }) {
  if (raw === undefined || raw === '') return defaultIterations;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return null; // invalid
  return Math.min(n, maxIterations);
}

module.exports = { cpuWork, clampIterations };
