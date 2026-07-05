# AI Task Processing Platform

A production-ready, MERN-based platform where authenticated users submit
text-processing "AI tasks" that are executed asynchronously by a Python
worker fleet via a Redis queue, with full Docker, Kubernetes, GitOps (Argo
CD), and CI/CD support.

## 1. Architecture at a glance

```
 ┌──────────┐      ┌───────────────┐      ┌─────────┐      ┌──────────────┐
 │ React SPA│─────▶│ Express API   │─────▶│  Redis  │◀────▶│ Python Worker │
 │ (nginx)  │◀─────│ (JWT, Helmet) │      │ (queue) │      │  (N replicas) │
 └──────────┘      └──────┬────────┘      └─────────┘      └──────┬───────┘
                           │                                        │
                           ▼                                        ▼
                        ┌──────────────────────────────────────────────┐
                        │                MongoDB                        │
                        └──────────────────────────────────────────────┘
```

- **Frontend**: React + Vite, served by an unprivileged nginx container.
- **Backend**: Node.js + Express REST API — auth, task CRUD, enqueues task IDs to Redis.
- **Worker**: Python service that `BRPOP`s task IDs from Redis, runs the operation, writes results back to MongoDB. Stateless and horizontally scalable.
- **Queue**: Redis list used as a FIFO job queue.
- **Database**: MongoDB, indexed by `(user, createdAt)` and `(status, createdAt)`.

See `ARCHITECTURE.md` for the full design document (scaling, indexing, Redis failure handling, staging/production deployment strategy).

## 2. Repository layout

```
ai-task-platform/            (this repo — Application Repository)
├── backend/                 Node.js + Express API
├── frontend/                React + Vite SPA
├── worker/                  Python background worker
├── k8s/                     Kubernetes manifests (base + kustomize overlays)
├── .github/workflows/       CI/CD pipeline (GitHub Actions)
├── docker-compose.yml       Local development stack
└── ARCHITECTURE.md          Architecture document

ai-task-infra/                (separate repo — Infrastructure Repository, GitOps)
├── argocd/                  Argo CD Application manifests
└── k8s/                     Mirrors this repo's k8s/ manifests, updated by CI
```

## 3. Local development (Docker Compose)

Prerequisites: Docker + Docker Compose.

```bash
git clone <this-repo-url> ai-task-platform
cd ai-task-platform

cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
# edit backend/.env and set a strong JWT_SECRET

docker compose up --build
```

Services:
| Service   | URL                          |
|-----------|------------------------------|
| Frontend  | http://localhost:8080        |
| Backend   | http://localhost:5000/health |
| MongoDB   | localhost:27017              |
| Redis     | localhost:6379               |

Register a user, submit a task, watch its status flip
`PENDING → RUNNING → SUCCESS` as the worker processes it.

To scale workers locally:
```bash
docker compose up --build --scale worker=4
```

## 4. Running backend/frontend/worker without Docker (optional)

```bash
# MongoDB & Redis via Docker, everything else natively
docker run -d -p 27017:27017 --name mongo mongo:7
docker run -d -p 6379:6379 --name redis redis:7-alpine

cd backend && npm install && npm run dev      # http://localhost:5000
cd frontend && npm install && npm run dev     # http://localhost:5173
cd worker && pip install -r requirements.txt && python worker.py
```

## 5. Kubernetes deployment

Prerequisites: a cluster (k3s is fine), `kubectl`, `kustomize` (or `kubectl` ≥1.21 which bundles it).

```bash
# Build & push images first (or use the CI pipeline)
docker build -t YOUR_DOCKERHUB_USERNAME/ai-task-backend:latest ./backend
docker build -t YOUR_DOCKERHUB_USERNAME/ai-task-frontend:latest ./frontend
docker build -t YOUR_DOCKERHUB_USERNAME/ai-task-worker:latest ./worker
docker push YOUR_DOCKERHUB_USERNAME/ai-task-backend:latest
docker push YOUR_DOCKERHUB_USERNAME/ai-task-frontend:latest
docker push YOUR_DOCKERHUB_USERNAME/ai-task-worker:latest

# Update image references in k8s/base/*.yaml (replace YOUR_DOCKERHUB_USERNAME)

# Fill in real secret values (do NOT commit them)
kubectl create namespace ai-task-platform
kubectl -n ai-task-platform create secret generic app-secrets \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)"

# Deploy staging
kubectl apply -k k8s/overlays/staging

# Deploy production
kubectl apply -k k8s/overlays/production

# Verify
kubectl -n ai-task-platform get pods,svc,ingress,hpa
```

## 6. GitOps with Argo CD

See `ai-task-infra/README.md` for full instructions. Summary:

```bash
kubectl create namespace argocd
kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml
kubectl apply -f ai-task-infra/argocd/root-app.yaml
```

Argo CD is configured with `automated: { prune: true, selfHeal: true }` —
**Auto Sync is enabled** — so any commit to the infra repo's `k8s/` folder
(including the automated image-tag bumps from CI) is deployed automatically,
and manual cluster drift is auto-corrected back to match Git.

## 7. CI/CD pipeline

Defined in `.github/workflows/ci-cd.yaml`. On every push to `main`:

1. **Lint** backend (ESLint), frontend (ESLint), worker (flake8 + pytest).
2. **Build & push** Docker images for backend/frontend/worker to Docker Hub, tagged with both `latest` and the short git SHA.
3. **Update the Infrastructure Repository**: clones `ai-task-infra`, bumps the image tags in the staging kustomize overlay via `kustomize edit set image`, commits, and pushes.
4. Argo CD picks up the new commit and syncs the cluster automatically.

Required GitHub Actions secrets:
| Secret | Purpose |
|---|---|
| `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` | Push images to Docker Hub |
| `INFRA_REPO_PAT` | Push commits to the `ai-task-infra` repo |

## 8. API reference

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | No | Register a new user |
| POST | `/api/auth/login` | No | Log in, returns JWT |
| GET | `/api/auth/me` | Yes | Current user profile |
| POST | `/api/tasks` | Yes | Create + enqueue a task |
| GET | `/api/tasks` | Yes | List current user's tasks (paginated) |
| GET | `/api/tasks/:id` | Yes | Get task status/result/logs |
| GET | `/health` | No | Liveness endpoint |
| GET | `/ready` | No | Readiness endpoint (checks Mongo connection) |

Supported `operation` values: `UPPERCASE`, `LOWERCASE`, `REVERSE_STRING`, `WORD_COUNT`.

## 9. Security measures implemented

- Passwords hashed with bcrypt (12 salt rounds).
- JWT-based stateless authentication, `Authorization: Bearer <token>`.
- `helmet` middleware for standard security headers.
- Global + auth-specific rate limiting (`express-rate-limit`).
- No secrets hardcoded — all via environment variables / Kubernetes Secrets.
- Containers run as non-root users (all three Dockerfiles).
- CORS restricted to a configured origin in production.

## 10. License

Provided as a technical assessment submission.
