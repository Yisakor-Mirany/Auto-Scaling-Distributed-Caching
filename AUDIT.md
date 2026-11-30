# Scalability Audit Checklist

How to use this file:

- **Design status** describes what the repository *contains* (code/manifest location given as evidence). It was filled in when the project was generated.
- **Verified?** must be filled in by the student after running the checks on Minikube. Everything starts as `NOT VERIFIED`.
- **Corrections made** must list only changes you actually made after your own audit. It is intentionally empty.
- If your course provides its own audit checklist, copy any missing items into the table below.

## 1. Statelessness and shared cache

| # | Check | Design status / evidence | Verified? |
|---|---|---|---|
| 1.1 | No process-local cache (no in-memory Map/LRU holding data) | `src/app.js` reads/writes only through the injected Redis wrapper (`src/redisCache.js`). The only in-memory store is the fake in `tests/app.test.js`. | NOT VERIFIED |
| 1.2 | All replicas use the same external Redis | `REDIS_URL=redis://redis:6379` in `k8s/app-deployment.yaml` | NOT VERIFIED |
| 1.3 | A value cached by one pod is a HIT on another pod | Response body `generatedBy` vs `X-Instance` header | NOT VERIFIED |
| 1.4 | Cache keys namespaced and inputs validated | Key `data:<id>`, id regex `^[A-Za-z0-9_-]{1,64}$` | NOT VERIFIED |
| 1.5 | TTL is 60 s | `SET ... EX 60` (`CACHE_TTL_SECONDS`); check with `redis-cli TTL` | NOT VERIFIED |
| 1.6 | X-Cache HIT/MISS and X-Instance headers present | `src/app.js` | NOT VERIFIED |

## 2. Resilience

| # | Check | Design status / evidence | Verified? |
|---|---|---|---|
| 2.1 | Redis commands bounded by a timeout | `withTimeout(..., REDIS_COMMAND_TIMEOUT_MS=250)` in `src/app.js` | NOT VERIFIED |
| 2.2 | Commands fail fast while disconnected | `disableOfflineQueue: true` in `src/redisCache.js` | NOT VERIFIED |
| 2.3 | Redis outage does not fail requests | Falls back to source, returns MISS + `X-Cache-Error` | NOT VERIFIED |
| 2.4 | App reconnects after Redis recovers | `reconnectStrategy` capped back-off | NOT VERIFIED |
| 2.5 | Liveness does not depend on Redis | `/health` checks only the process | NOT VERIFIED |
| 2.6 | Readiness fails during shutdown | `/ready` → 503 when `shuttingDown` | NOT VERIFIED |
| 2.7 | Graceful shutdown on SIGTERM | `src/server.js` + `preStop: sleep 5`, `terminationGracePeriodSeconds: 30` | NOT VERIFIED |

## 3. Autoscaling configuration

| # | Check | Design status / evidence | Verified? |
|---|---|---|---|
| 3.1 | HPA uses `autoscaling/v2` | `k8s/hpa.yaml` | NOT VERIFIED |
| 3.2 | minReplicas 2, maxReplicas 6 | `k8s/hpa.yaml` | NOT VERIFIED |
| 3.3 | CPU target 50 % average utilisation | `k8s/hpa.yaml` | NOT VERIFIED |
| 3.4 | Scale-down stabilization 120 s (explicit) | `behavior.scaleDown.stabilizationWindowSeconds: 120` | NOT VERIFIED |
| 3.5 | Pods have CPU requests (required for % utilisation) | requests 100m / limits 500m CPU; 128Mi / 256Mi memory | NOT VERIFIED |
| 3.6 | Load is genuinely CPU bound | `/api/compute` SHA-256 loop (`src/compute.js`); `/api/data` delay is *not* CPU bound | NOT VERIFIED |
| 3.7 | CPU endpoint is bounded | iterations clamped to `COMPUTE_MAX_ITERATIONS` (200 000) | NOT VERIFIED |
| 3.8 | metrics-server installed and reporting | `minikube addons enable metrics-server`; `kubectl top pods` | NOT VERIFIED |
| 3.9 | HPA scaled up under load (record max replicas reached) | Observe `kubectl get hpa -w` | NOT VERIFIED |
| 3.10 | HPA scaled down to 2 after ≥120 s of low load | Observe `kubectl get hpa -w` | NOT VERIFIED |

## 4. Load distribution and testing

| # | Check | Design status / evidence | Verified? |
|---|---|---|---|
| 4.1 | Load goes through the Service, not port-forward | In-cluster Jobs target `http://cache-app`; README explains port-forward | NOT VERIFIED |
| 4.2 | Multiple `X-Instance` values seen during load | "Responses per replica" output of the scripts | NOT VERIFIED |
| 4.3 | Concurrency and duration configurable | `--connections`, `--duration` flags/env vars | NOT VERIFIED |
| 4.4 | HIT latency clearly lower than MISS latency | `load-cache.js` HIT/MISS averages | NOT VERIFIED |

## 5. Security and image

| # | Check | Design status / evidence | Verified? |
|---|---|---|---|
| 5.1 | Redis not exposed outside the cluster | `ClusterIP` Service, no NodePort/LoadBalancer; no host port in Compose | NOT VERIFIED |
| 5.2 | Containers run as non-root | `USER node` in Dockerfile; `runAsNonRoot`, `runAsUser` in manifests | NOT VERIFIED |
| 5.3 | Privilege escalation disabled, capabilities dropped, read-only root FS | `securityContext` in both Deployments | NOT VERIFIED |
| 5.4 | Multi-stage build, dev dependencies excluded from runtime | `deps` stage uses `npm ci --omit=dev` | NOT VERIFIED |
| 5.5 | No secrets in the image or repository | `.dockerignore` / `.gitignore` exclude `.env*` | NOT VERIFIED |
| 5.6 | Fixed image tag, not `latest` | `cache-app:1.0`, `redis:7.4-alpine` | NOT VERIFIED |

## Known limitations (identified at design time — not corrections)

These are honest trade-offs kept to make the project simple. They are candidates for discussion in your write-up.

1. **Single Redis instance, no persistence.** Redis is a single point of failure for *caching* (the app keeps working but every request becomes a 500 ms MISS). Production would use a managed or replicated Redis.
2. **No Redis authentication or TLS.** Acceptable inside a local Minikube cluster; production would require `requirepass`/ACLs, TLS, and a NetworkPolicy (an optional one is in `k8s/optional/`, enforced only with a CNI such as Calico).
3. **Cache stampede.** When many requests miss the same key at once, each computes the value. A lock (`SET NX`) or request coalescing would fix this.
4. **`/api/compute` blocks the event loop.** While hashing, the pod cannot answer other requests, including probes. Probe timeouts are generous and the work is bounded, but very heavy load could still cause probe failures. `worker_threads` would avoid this.
5. **Per-connection load balancing.** kube-proxy balances TCP connections, not requests; keep-alive clients can stick to one pod. The scripts mitigate this with `--reconnect-rate`.
6. **`replicas: 2` in the Deployment.** Re-applying the manifest briefly resets the replica count until the HPA corrects it.
7. **Single-node Minikube.** Six pods with 500m limits can exceed the node's CPUs; extra pods may stay `Pending`. This is a test-environment limit, not an app limit.

## Corrections made after audit

_Record only changes you actually made after performing this audit (what was wrong, what you changed, how you verified it). None have been recorded._

| # | Issue found | Change made | Evidence of fix |
|---|---|---|---|
| | | | |
