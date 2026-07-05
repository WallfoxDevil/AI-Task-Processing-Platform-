# ai-task-infra

Infrastructure (GitOps) repository for the **AI Task Processing Platform**.

This repo contains only Kubernetes manifests and Argo CD Application
definitions. It is intentionally separate from the application source code
repository (`ai-task-platform`) so that:

- The CI pipeline can commit image-tag bumps here without touching app code history.
- Access control / review policy for cluster state can differ from app code review policy.
- Argo CD has a single, minimal source of truth to watch.

## Structure

```
ai-task-infra/
├── argocd/
│   ├── root-app.yaml              # App-of-apps: bootstraps everything below
│   ├── application-staging.yaml   # Points at k8s/overlays/staging
│   └── application-production.yaml# Points at k8s/overlays/production
└── k8s/
    ├── base/                      # Shared manifests (namespace, deployments, services...)
    └── overlays/
        ├── staging/                # Kustomize patches for staging
        └── production/             # Kustomize patches for production
```

## One-time setup: install Argo CD

```bash
kubectl create namespace argocd
kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml

# Get initial admin password
kubectl -n argocd get secret argocd-initial-admin-secret \
  -o jsonpath="{.data.password}" | base64 -d

# Port-forward the UI
kubectl -n argocd port-forward svc/argocd-server 8081:443
# Visit https://localhost:8081  (user: admin)
```

## Bootstrap the app-of-apps

```bash
kubectl apply -f argocd/root-app.yaml
```

This creates the `ai-task-platform-staging` and `ai-task-platform-production`
Argo CD Applications, both with `automated: { prune: true, selfHeal: true }`
— i.e. **Auto Sync is enabled**: any commit to this repo's `k8s/` folder is
automatically applied to the cluster, and any manual `kubectl edit` drift is
automatically reverted back to match Git.

## How image updates land here

The CI/CD pipeline in `ai-task-platform` (application repo), after pushing
new Docker images, runs a step that:

1. Clones this repo.
2. Updates the `newTag` fields in `k8s/overlays/<env>/kustomization.yaml`
   (or uses `kustomize edit set image`).
3. Commits and pushes.

Argo CD detects the new commit within its polling interval (default 3
minutes, or instantly via a configured webhook) and syncs the cluster.

## Argo CD Dashboard

After a successful sync, take a screenshot of the Argo CD UI showing both
`ai-task-platform-staging` and `ai-task-platform-production` Applications in
a **Healthy** / **Synced** state — this is a required submission deliverable.
