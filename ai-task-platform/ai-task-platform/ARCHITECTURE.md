# Architecture Document — AI Task Processing Platform

**Version 1.0**

## 1. Overall System Architecture

The platform follows a decoupled, queue-based architecture so that the
user-facing request path never blocks on task execution.

```
Browser (React SPA, served by nginx)
        │  HTTPS
        ▼
Ingress (nginx-ingress + TLS via cert-manager)
        │
        ├── /            → Frontend Service → Frontend Pods
        └── /api          → Backend Service  → Backend Pods (Express)
                                   │
                     ┌─────────────┼──────────────┐
                     ▼                             ▼
                  MongoDB                        Redis
             (users, tasks)              (ai_task_queue - FIFO list)
                     ▲                             │
                     │                             ▼
                     └───────────────────  Python Worker Pods (N replicas)
```

**Request flow:**
1. The React SPA calls the Express API over HTTPS through the Ingress.
2. The API authenticates requests with a JWT, validates input, and on task
   creation writes a `Task` document to MongoDB with status `PENDING`, then
   `LPUSH`es the task's Mongo `_id` onto a Redis list (`ai_task_queue`).
3. The API responds immediately (~sub-100ms) — it never runs the task itself.
4. One of several Python worker replicas `BRPOP`s the task id, loads the
   task document, sets status `RUNNING`, executes the operation, and writes
   `result`/`logs`/final status back to MongoDB.
5. The frontend polls `GET /api/tasks/:id` (every 2–3s) until the task
   reaches a terminal state (`SUCCESS`/`FAILED`).

**Why a Redis list instead of a dedicated broker (RabbitMQ/Kafka)?**
At the target volume (~100k tasks/day ≈ 1.2 tasks/sec average), a Redis list
with `BRPOP` gives an at-least-once, low-latency FIFO queue with minimal
operational overhead, and Redis is already needed for nothing else. If task
volume or the need for multiple consumer groups/replay grows significantly,
this is designed to be swapped for Kafka/RabbitMQ without touching the API
or worker business logic — only the enqueue/dequeue adapter changes.

Each component (frontend, backend, worker) is independently containerized,
independently scalable, and stateless except for MongoDB and Redis, which
are the only components holding durable state.

## 2. Worker Scaling Strategy

Workers are intentionally stateless: any worker can process any task, and
multiple workers `BRPOP`-ing the same Redis key safely compete for work with
no double-processing (Redis pops are atomic).

- **Horizontal scaling**: A Kubernetes `Deployment` for the worker with a
  `HorizontalPodAutoscaler` (`k8s/base/worker.yaml`) scales replicas between
  2 and 15 (30 in the production overlay) based on CPU utilization
  (target 65%). CPU is used as a proxy signal because processing load
  correlates directly with active `BRPOP`/operation cycles.
- **Queue-depth-aware scaling (recommended upgrade)**: For tighter coupling
  to actual backlog, add **KEDA** with a `ScaledObject` that scales the
  worker Deployment directly on the Redis list length (`LLEN
  ai_task_queue`), e.g. target 1 replica per 50 queued items. This reacts
  faster than CPU-based scaling to sudden bursts and can scale to zero
  during idle periods, which CPU-based HPA cannot do safely for a
  queue-consumer workload.
- **Graceful shutdown**: The worker traps `SIGTERM`, finishes the task
  currently in hand, then exits — so Kubernetes rolling updates and
  scale-down events don't corrupt in-flight tasks.
- **Idempotency & retries**: If a worker crashes mid-task, the task is left
  in `RUNNING` state. A lightweight sweeper (cron job or scheduled worker
  routine, not included in v1 but noted for production) can requeue tasks
  stuck in `RUNNING` for longer than a threshold (e.g. 5 minutes).

## 3. Handling High Task Volume (~100,000 tasks/day)

100,000 tasks/day averages ~1.16 tasks/second, but real traffic is bursty
(e.g. concentrated in business hours), so the design targets bursts of
50–100 tasks/second comfortably:

- **API tier**: Stateless Express pods behind a Service/Ingress scale
  horizontally (2 replicas baseline, HPA-ready) — task creation is a cheap
  operation (one Mongo insert + one Redis `LPUSH`), so the API tier is
  rarely the bottleneck.
- **Queue tier**: Redis easily sustains tens of thousands of list
  operations/second on modest hardware; at this volume Redis is far from
  its ceiling. Redis persistence (`appendonly yes`, RDB snapshots) is
  enabled so queued-but-unprocessed tasks survive a Redis pod restart.
- **Worker tier**: The true scaling lever. At 1.16 tasks/sec average and an
  assumed ~50–200ms processing time per text operation, 2–4 worker replicas
  handle steady-state load; the HPA/KEDA setup absorbs bursts by adding
  replicas within seconds.
- **Database tier**: MongoDB writes are small (task documents rarely exceed
  a few KB). At 100k writes/day plus corresponding status-update writes
  (≈3–4 updates per task lifecycle), total write volume (~400k
  ops/day ≈ 4.6 ops/sec average) is well within a single replica set's
  capacity; indexing (Section 4) keeps read queries fast as the collection
  grows into the millions of documents.
- **Backpressure**: If the queue backlog grows faster than workers can
  drain it (e.g. a worker outage), tasks simply accumulate in Redis with
  status `PENDING` in Mongo — no requests are lost, and the system
  self-heals once workers scale back up. The frontend's polling UI
  naturally reflects the backlog as "still pending" rather than erroring.

## 4. MongoDB Indexing Strategy

Two compound indexes are defined on the `tasks` collection
(`backend/src/models/Task.js`):

| Index | Purpose |
|---|---|
| `{ user: 1, createdAt: -1 }` | Powers the dashboard's "my tasks, newest first" paginated list — the single most frequent query in the system. |
| `{ status: 1, createdAt: -1 }` | Powers monitoring/ops queries (e.g. "all currently RUNNING tasks", "PENDING tasks older than 5 minutes" for the stuck-task sweeper) without a collection scan. |

Additional considerations for scale:
- The default `_id` index is used directly by the worker to fetch a single
  task by id — already optimal (O(log n) lookup).
- `email` on the `users` collection is a unique index, both enforcing
  uniqueness and accelerating login lookups.
- As history grows, a **TTL index** or a scheduled archival job can move
  `tasks` older than N days with a terminal status into a cold
  `tasks_archive` collection, keeping the hot collection small and indexes
  cache-resident.
- Query patterns were designed index-first: every list/filter query the
  API exposes (`listTasks` by `user` + optional `status`, sorted by
  `createdAt`) is covered by an existing compound index, avoiding
  in-memory sorts on large result sets.

## 5. Redis Failure Handling and Recovery Strategy

Redis plays a narrow, well-defined role (a durable FIFO queue), which
limits blast radius if it fails:

- **Persistence**: The Redis deployment runs with `--appendonly yes` (AOF)
  plus periodic RDB snapshots, so a pod restart replays the AOF log and
  recovers queued-but-unpopped task ids.
- **Backend resilience**: The Node.js Redis client (`redis` npm package)
  is configured to auto-reconnect; if `enqueueTask()` fails after retries,
  the API returns a `5xx` to the client rather than silently dropping the
  task — the Mongo `Task` document (status `PENDING`) still exists, so nothing
  is lost, and a reconciliation job can re-enqueue any `PENDING` task with
  no corresponding queue entry.
- **Worker resilience**: The Python worker retries its Redis connection
  with backoff on startup and on `RedisError` during the poll loop
  (`worker.py`), rather than crashing — so transient Redis unavailability
  causes a pause in processing, not a worker crash-loop.
- **Data-loss window**: Because Redis here only ever holds a *reference*
  (Mongo `_id`) to state that's durably persisted in MongoDB, the worst
  case of an unrecoverable Redis failure (e.g. volume loss with AOF
  disabled) is a set of tasks stuck in `PENDING` in MongoDB with no queue
  entry — recoverable by a reconciliation script that re-`LPUSH`es any
  `PENDING` task not seen by a worker within a timeout, rather than any
  permanent data loss.
- **High availability upgrade path**: For production-grade HA beyond a
  single Redis pod, promote to **Redis Sentinel** (automatic failover) or a
  managed Redis (AWS ElastiCache / GCP Memorystore) with multi-AZ
  replication — the application code (`redis` client with a
  Sentinel-aware or managed endpoint URL) requires no changes beyond the
  connection string.

## 6. Deployment Strategy

### Staging
- Namespace: `ai-task-platform` on a shared staging cluster (or a
  lightweight k3s cluster).
- `k8s/overlays/staging`: single replica per component, `staging` image
  tags, separate hostname (`staging.ai-tasks.example.com`).
- Argo CD Application `ai-task-platform-staging` auto-syncs on every
  commit to the infra repo's staging overlay — this is the fast-feedback
  environment; every merge to `main` in the app repo lands here
  automatically via the CI pipeline within minutes.
- Purpose: integration testing, QA sign-off, and a safe place to verify
  new worker operations or schema changes against realistic data before
  promoting to production.

### Production
- `k8s/overlays/production`: higher replica counts (3 backend, 3 frontend,
  4+ worker baseline, HPA up to 30 workers), `latest`/pinned-SHA image
  tags, production hostname with TLS via cert-manager.
- Promotion from staging to production is a deliberate, reviewable Git
  action: a PR that updates the production overlay's image tag (rather than
  fully automated promotion), giving a human approval gate between
  "tested in staging" and "live in production," while still using the same
  Argo CD auto-sync mechanism to apply the change once merged.
- Rolling updates (default Kubernetes `Deployment` strategy) ensure
  zero-downtime deploys; `readinessProbe`s on backend/frontend prevent
  traffic from reaching pods before they're ready, and the worker's
  graceful-shutdown handling prevents in-flight task loss during rollouts.
- Resource requests/limits are set per component so the cluster scheduler
  can bin-pack safely and the HPA has accurate utilization data.
- Secrets (JWT signing key, registry credentials) are never stored in Git;
  they are created directly in the cluster or via a secrets manager
  (Sealed Secrets / External Secrets Operator), referenced by name only in
  the versioned manifests.

## 7. Summary

| Concern | Solution |
|---|---|
| Decoupling request/processing | Redis queue + async Python workers |
| Horizontal scale | Stateless API/worker pods, HPA (CPU today, KEDA-on-queue-depth recommended) |
| Data access performance | Compound indexes matching actual query patterns |
| Fault tolerance | Redis AOF persistence + Mongo as source of truth + reconnect/retry logic everywhere |
| Safe delivery | GitOps (Argo CD auto-sync + self-heal) + staged promotion (staging → production) |
| Security | JWT, bcrypt, Helmet, rate limiting, non-root containers, no hardcoded secrets |
