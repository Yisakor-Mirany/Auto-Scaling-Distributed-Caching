# QA Checklist

Fill in **Actual result** and **Pass/Fail** with what *you* observed. Every row starts as `NOT TESTED`. Record the date, your environment, and attach your own screenshots or terminal output where your course requires them.

**Tester:** ______________________  **Date:** ______________

**Environment:** OS ______ · Node ______ · Docker ______ · Minikube ______ (driver ______) · kubectl ______

## A. Local / automated

| ID | Test | Steps | Expected result | Actual result | Pass/Fail |
|---|---|---|---|---|---|
| A1 | Install | `npm install` | Completes without errors | NOT TESTED | NOT TESTED |
| A2 | Unit tests | `npm test` | All tests pass, 0 failures | NOT TESTED | NOT TESTED |
| A3 | Docker build | `docker build -t cache-app:1.0 .` | Image builds successfully | NOT TESTED | NOT TESTED |
| A4 | Non-root image | `docker run --rm cache-app:1.0 id` | `uid=1000(node)` | NOT TESTED | NOT TESTED |
| A5 | Compose (optional) | `docker compose up --build`; GET `/api/data/item-1` on :3000 then :3001 | 1st MISS (app1), 2nd HIT on app2 with `generatedBy: app1` | NOT TESTED | NOT TESTED |

## B. Kubernetes deployment

| ID | Test | Steps | Expected result | Actual result | Pass/Fail |
|---|---|---|---|---|---|
| B1 | metrics-server | `minikube addons enable metrics-server`; `kubectl top pods` | CPU/memory values shown (after 1–2 min) | NOT TESTED | NOT TESTED |
| B2 | Images loaded | `minikube image ls` | `cache-app:1.0` and `cache-app-loadtest:1.0` listed | NOT TESTED | NOT TESTED |
| B3 | Apply manifests | `kubectl apply -f k8s/` | Deployments, Services, HPA created | NOT TESTED | NOT TESTED |
| B4 | Pods ready | `kubectl get pods` | 1 redis + 2 cache-app pods, `1/1 Running` | NOT TESTED | NOT TESTED |
| B5 | HPA config | `kubectl get hpa cache-app` | MINPODS 2, MAXPODS 6, target 50% | NOT TESTED | NOT TESTED |
| B6 | Redis internal | `kubectl get svc redis` | `TYPE ClusterIP`, no external port | NOT TESTED | NOT TESTED |
| B7 | Health | `curl <url>/health` | 200, `{"status":"ok",...}` | NOT TESTED | NOT TESTED |
| B8 | Ready | `curl <url>/ready` | 200, `"redis":"ok"` | NOT TESTED | NOT TESTED |

## C. Cache-Aside behaviour

| ID | Test | Steps | Expected result | Actual result | Pass/Fail |
|---|---|---|---|---|---|
| C1 | First request MISS | `curl -i <url>/api/data/qa-1` (new id) | `X-Cache: MISS`, ~500 ms+ | NOT TESTED | NOT TESTED |
| C2 | Repeat is HIT | Same request within 60 s | `X-Cache: HIT`, much faster (few ms + network) | NOT TESTED | NOT TESTED |
| C3 | X-Instance present | Inspect headers | Pod name, e.g. `cache-app-xxxxx-yyyyy` | NOT TESTED | NOT TESTED |
| C4 | TTL set | `kubectl exec deploy/redis -- redis-cli TTL data:qa-1` | Value between 1 and 60 | NOT TESTED | NOT TESTED |
| C5 | Expiry | Wait > 60 s, run C4 then C1 again | TTL `-2`; next request `MISS` | NOT TESTED | NOT TESTED |
| C6 | Shared across pods | Repeat requests until a HIT comes from a different `X-Instance` than `generatedBy` | HIT where `X-Instance` ≠ `generatedBy` | NOT TESTED | NOT TESTED |
| C7 | Invalid id | `curl -i "<url>/api/data/bad%20id"` | 400 | NOT TESTED | NOT TESTED |
| C8 | Redis outage | `kubectl scale deploy/redis --replicas=0`; request a new id | 200, `X-Cache: MISS`, `X-Cache-Error: redis-unavailable`, no hang | NOT TESTED | NOT TESTED |
| C9 | Redis recovery | `kubectl scale deploy/redis --replicas=1`; wait for Ready; request twice | MISS then HIT (cache empty after restart) | NOT TESTED | NOT TESTED |
| C10 | Dashboard | Open `<url>/` and use Fetch N times | HIT/MISS counters, latency and pod names shown | NOT TESTED | NOT TESTED |

## D. Load testing and autoscaling

| ID | Test | Steps | Expected result | Actual result | Pass/Fail |
|---|---|---|---|---|---|
| D1 | Cache load test | `kubectl apply -f k8s/loadtest/cache-load-job.yaml`; `kubectl logs -f job/cache-load` | High hit ratio; HIT avg ≪ MISS avg (~500 ms); 0 errors | NOT TESTED | NOT TESTED |
| D2 | Load reaches multiple pods | "Responses per replica" in D1/D3 output | ≥ 2 different pod names | NOT TESTED | NOT TESTED |
| D3 | CPU load test | `kubectl apply -f k8s/loadtest/cpu-load-job.yaml` | Job runs ~180 s | NOT TESTED | NOT TESTED |
| D4 | CPU rises | `kubectl top pods` during D3 | App pods well above 50m CPU | NOT TESTED | NOT TESTED |
| D5 | Scale up | `kubectl get hpa cache-app -w` | TARGETS > 50%; REPLICAS increases above 2 (max 6) | NOT TESTED | NOT TESTED |
| D6 | New pods receive traffic | `kubectl get pods -w`; D3 per-replica output | New pods become Ready and appear in per-replica counts | NOT TESTED | NOT TESTED |
| D7 | Scale down | After load stops, keep watching | Replicas stay up ≥120 s, then return to 2 | NOT TESTED | NOT TESTED |
| D8 | Scale-down timing | Note time load stopped and time replicas reached 2 | ≈ 2–3 minutes | NOT TESTED | NOT TESTED |
| D9 | No restarts | `kubectl get pods` RESTARTS column after tests | 0 restarts (if not, note probe failures from `kubectl describe pod`) | NOT TESTED | NOT TESTED |
| D10 | port-forward comparison (optional) | `kubectl port-forward svc/cache-app 8080:80`; `npm run load:cache -- --url http://127.0.0.1:8080` | Only one pod in per-replica output | NOT TESTED | NOT TESTED |

## E. Cleanup

| ID | Test | Steps | Expected result | Actual result | Pass/Fail |
|---|---|---|---|---|---|
| E1 | Delete resources | `kubectl delete -f k8s/loadtest/ --ignore-not-found` and `kubectl delete -f k8s/` | All resources deleted | NOT TESTED | NOT TESTED |
| E2 | Stop cluster | `minikube stop` | Cluster stopped | NOT TESTED | NOT TESTED |

## Notes / observations

_Write any unexpected behaviour, errors, and how you resolved them here._
