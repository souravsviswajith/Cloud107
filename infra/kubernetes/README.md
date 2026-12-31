# Kubernetes deployment

The Kubernetes manifests describe a deployment topology for Cloud107 and the internal Core107 planner. Treat this as a deployment target requiring cluster-specific image publication and validation; the manifests are not evidence that a production cluster deployment has been exercised.

## Components

- PostgreSQL StatefulSet and ClusterIP Service
- Database migration Job with a role-bootstrap init container
- Cloud107 API Deployment and Service
- Core107 planner Deployment and internal Service
- NetworkPolicies restricting PostgreSQL and planner ingress to trusted workloads

The planner is not exposed through an external LoadBalancer or NodePort. The shared secret is required in addition to the network boundary.

## Requirements

- Kubernetes cluster with a CNI that enforces NetworkPolicy
- kubectl and Kustomize support
- Cloud107 application image built and published as `cloud107:1.0.7` (replace the mutable example tag with an immutable digest for production)
- Core107 planner image built from `Core107/Dockerfile` and published as `cloud107-core107-planner:1.0.7`
- Firebase project with Google sign-in enabled

## Configure secrets

Create a namespace:

```bash
kubectl create namespace cloud107
```

Create a secret with real values. Do not put real credentials into a manifest or commit them:

```bash
kubectl -n cloud107 create secret generic cloud107-secrets \
  --from-literal=SQL_ADMIN_PASSWORD='REPLACE_WITH_DATABASE_ADMIN_PASSWORD' \
  --from-literal=SQL_MIGRATION_PASSWORD='REPLACE_WITH_DISTINCT_MIGRATION_PASSWORD' \
  --from-literal=SQL_PASSWORD='REPLACE_WITH_DISTINCT_APPLICATION_PASSWORD' \
  --from-literal=FIREBASE_API_KEY='YOUR_FIREBASE_WEB_API_KEY' \
  --from-literal=FIREBASE_PROJECT_ID='YOUR_FIREBASE_PROJECT_ID' \
  --from-literal=C107_PLANNER_SHARED_SECRET='REPLACE_WITH_RANDOM_32_BYTE_OR_LONGER_SECRET'
```

Use three distinct database passwords: PostgreSQL administrator, migration role, and application role. The administrator credential is used only by the bootstrap init container; the migration Job uses the migration role; the API uses the application role. The bootstrap ConfigMap creates these roles idempotently and grants the application role table/sequence access. Use a separate planner secret with at least 32 random bytes. The Firebase Web API key and Project ID are browser configuration values; never use a service-account private key in the browser.

## Deploy

```bash
kubectl apply -k infra/kubernetes
kubectl -n cloud107 get pods
kubectl -n cloud107 get services
kubectl -n cloud107 get jobs
```

The API pod waits for the migrated `public.users` table before starting. The migration Job first waits for PostgreSQL, then creates/updates the least-privilege database roles, then runs Drizzle migrations.

Inspect migration, application, and planner logs:

```bash
kubectl -n cloud107 logs job/cloud107-migrate
kubectl -n cloud107 logs deployment/cloud107
kubectl -n cloud107 logs deployment/core107-planner
```

## Security notes

- The planner Service is ClusterIP-only.
- PostgreSQL is not exposed outside the namespace through a public Service. Its NetworkPolicy allows ingress from Cloud107 API and migration pods only.
- Confirm that the selected CNI enforces NetworkPolicy.
- Do not publish the planner port externally.
- The Cloud107 container runs as a non-root UID and drops Linux capabilities.
- The planner container runs as UID 1654, read-only root filesystem, no privilege escalation, and drops Linux capabilities.
- PostgreSQL runs as UID 70 with resource limits.
- Replace mutable image tags with immutable digests in production.
- Configure TLS and external authentication at the ingress/gateway boundary before exposing Cloud107 outside a trusted network.
- Review resource requests, limits, persistent volume sizing, backups, secrets encryption, and cluster-specific policy before production use.

## Architecture boundary

Kubernetes is a deployment/runtime target for Cloud107. It does not define Cloud107's architecture or replace its project, node, workload, environment, or update models. The first implementation does not introduce custom operators or CRDs.

## Next work

Before describing this target as production-ready, validate image publication, migration least-privilege, pod security, NetworkPolicy enforcement, ingress TLS, authentication, rate limiting, node ownership, and update rollout/rollback.
