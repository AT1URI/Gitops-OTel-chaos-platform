# GitOps OTel Chaos Platform

[![CI - Test, Scan, Sign & Publish](https://github.com/AT1URI/gitops-otel-chaos-platform/actions/workflows/ci.yaml/badge.svg?branch=main)](https://github.com/AT1URI/gitops-otel-chaos-platform/actions/workflows/ci.yaml)

A full-stack **MERN + Redis** workload engineered for **fail-open cache resilience, OpenTelemetry + Prometheus observability, supply-chain admission security, and pull-based GitOps delivery on Kubernetes / Amazon EKS**.

Rather than treating Kubernetes YAML and CI scripts as boilerplate around an uninstrumented web app, this platform hardens the application data plane alongside the control plane: every cache failure fails open without HTTP 500 cascades, every write enforces bounded TTLs, every container runs non-root on a read-only filesystem, and every GHCR digest is scanned, SBOM-attested, Cosign-signed, and verified at admission time via Kyverno before Argo CD syncs it.

---

## Architecture

```mermaid
flowchart LR
  User["Client / k6 Load"] --> FE["Frontend (Nginx 1.27 non-root :8080)"]
  FE -->|"/api/* proxy"| BE["Backend API (Express / Node 22 :5000)"]
  BE -->|"GET/SET EX=60s (Fail-Open)"| Redis["Redis Cache (:6379)"]
  BE -->|"Fallback / Writes"| Mongo["MongoDB StatefulSet (:27017)"]
  BE -->|"OTLP gRPC Traces (:4317)"| OTel["OTel Collector"]
  Prom["Prometheus"] -->|"/metrics scrape (15s)"| BE
```

### Fail-Open Cache-Aside Under Redis Failure

```mermaid
sequenceDiagram
  participant Client
  participant Middleware as cacheHandler (Express)
  participant Redis
  participant MongoDB
  participant Metrics as /metrics & Logs

  Client->>Middleware: GET /api/posts
  Middleware->>Redis: GET cache key
  alt Redis healthy (hit)
    Redis-->>Middleware: JSON payload
    Middleware-->>Client: 200 OK (X-Cache: HIT)
  else Redis unreachable (PodChaos / pod-kill)
    Redis--xMiddleware: ECONNREFUSED / timeout
    Middleware->>Metrics: inc redis_cache_events_total{outcome="error"} + warn JSON log
    Middleware->>MongoDB: next() -> Mongoose query
    MongoDB-->>Client: 200 OK (X-Cache: BYPASS)
  end
```

---

## Core Engineering Upgrades

| Layer | Engineering Problem Solved | Implemented Solution |
|---|---|---|
| **Resilience & Caching** | Cache failures threw HTTP 500s and `SET` omitted TTLs | [`middleware.js`](apps/backend/utils/middleware.js) & [`cache-posts.js`](apps/backend/utils/cache-posts.js) enforce `CACHE_TTL_SECONDS=60` (`{ EX }`) and fail open (`X-Cache: BYPASS`) to MongoDB on Redis errors |
| **Observability** | Zero metrics, readiness checks, or distributed trace wiring | [`observability.js`](apps/backend/utils/observability.js), [`app.js`](apps/backend/app.js), and [`server.js`](apps/backend/server.js) expose `/healthz`, `/readyz` (`503` if MongoDB is down, `200 degraded_fail_open` if Redis is down), `/metrics` (`prom-client`), structured JSON logs, and conditional OTLP gRPC auto-instrumentation (`OTEL_EXPORTER_OTLP_ENDPOINT`) |
| **Zero-Dependency Auth Crypto** | Legacy `jsonwebtoken` pulled `SlowBuffer` chains incompatible with newer Node runtimes | [`jwt.js`](apps/backend/utils/jwt.js) signs and verifies HS256 JWTs using Node built-in `node:crypto` (`createHmac`, `timingSafeEqual`) |
| **Container & Pod Hardening** | Root containers and mutable filesystem / `:latest` risks | Multi-stage Dockerfiles (`node:22-alpine`, `nginx:1.27-alpine`) running as UID/GID `10001`; K8s Deployments enforce `runAsNonRoot`, `readOnlyRootFilesystem`, `allowPrivilegeEscalation: false`, and `capabilities.drop: ["ALL"]` |
| **Zero-Trust East-West Traffic** | Flat cluster network allows lateral movement | [`networkpolicy.yaml`](deploy/base/networkpolicy.yaml) enforces `default-deny-all` ingress/egress plus explicit pod/port rules for Frontend -> Backend -> MongoDB/Redis/OTel |
| **Signed Supply Chain & GitOps** | Coupled Jenkins push credentials & unsigned images | [`.github/workflows/ci.yaml`](.github/workflows/ci.yaml) runs unit tests + Trivy IaC/container gates + SPDX SBOM (`anchore/sbom-action`) + keyless Cosign signing; [`.github/workflows/gitops-promote.yaml`](.github/workflows/gitops-promote.yaml) promotes immutable commit SHAs for pull-based [Argo CD](deploy/gitops/argocd-app.yaml); [Kyverno policies](deploy/policies/kyverno-verify-cosign.yaml) enforce signatures, non-root, and pinned tags |
| **Infrastructure as Code** | Imperative scripts and static IAM keys | [`infra/`](infra/main.tf) provisions VPC, private EKS 1.31 cluster with control-plane logging, and KMS-encrypted immutable ECR repositories |

---

## Tech Stack & Repository Layout

- **Application Languages:** TypeScript & React (`apps/frontend`), JavaScript / ESM Node.js (`apps/backend`)
- **Infrastructure & Automation:** HCL / Terraform & OpenTofu (`infra/`), Kustomize Kubernetes YAML (`deploy/`), GitHub Actions (`.github/workflows/`)
- **Reliability & Benchmarking:** Chaos Mesh (`benchmarks/chaos-redis-kill.yaml`, `benchmarks/chaos-mongo-kill.yaml`), k6 (`benchmarks/k6-cache-load.js`), Prometheus `ServiceMonitor` & `PrometheusRule` (`deploy/base/service-monitor.yaml`)

```text
gitops-otel-chaos-platform/
├── .github/workflows/       # CI (tests, Trivy SARIF/gate, SBOM, Cosign) & SHA GitOps promotion
├── apps/
│   ├── backend/             # Express API, MongoDB models, fail-open Redis cache, /metrics, /readyz, OTel
│   └── frontend/            # Vite + React + TypeScript UI served via hardened non-root Nginx (:8080)
├── benchmarks/              # k6 load script & Chaos Mesh PodChaos manifests (Redis / MongoDB kill)
├── deploy/
│   ├── base/                # Deployments, StatefulSet, PDBs, NetworkPolicies, ServiceMonitor, PrometheusRule
│   ├── overlays/dev/        # Argo CD target overlay updated with immutable SHA image tags
│   ├── gitops/              # Argo CD Application & OTel Collector deployment manifests
│   └── policies/            # Kyverno ClusterPolicies (non-root, disallow :latest, verify Cosign)
├── docs/
│   ├── adr/                 # Architecture Decision Records (ADR-001, ADR-002)
│   └── runbooks/            # Incident response runbook for Redis fail-open & MongoDB recovery
└── infra/                   # EKS + VPC + KMS-encrypted ECR Infrastructure as Code
```

---

## Quickstart & Verification

### 1. Run Unit Tests & Production Build Locally

```bash
# Backend unit tests (Express routes, fail-open cache middleware, TTL, HS256 JWT)
cd apps/backend && npm ci && npm test

# Frontend TypeScript check, Jest tests, and Vite production bundle
cd apps/frontend && npm ci && npm test -- --watchAll=false && npm run build
```

Using the repository `Makefile`:

```bash
make test-backend
make test-frontend
```

### 2. Local Full-Stack Stack (Docker Compose)

```bash
docker compose up --build -d
# Frontend: http://localhost:8080
# Backend health: http://localhost:5000/healthz
# Backend readiness: http://localhost:5000/readyz
# Prometheus metrics: http://localhost:5000/metrics
```

### 3. Chaos & Load Benchmarking Methodology

When running against a Kubernetes cluster with **Chaos Mesh**, **kube-prometheus-stack**, and **k6** installed:

```bash
# 1. Baseline load with k6 (ramps to 200 VUs, asserts p95 < 120ms & HTTP failures < 1%)
k6 run -e BASE_URL=http://localhost:5000 benchmarks/k6-cache-load.js

# 2. Inject Redis PodChaos while k6 continues running to verify zero 5xx cascade & X-Cache: BYPASS fallback
kubectl apply -f benchmarks/chaos-redis-kill.yaml

# 3. Inspect fail-open counter & readiness status
curl -s http://localhost:5000/readyz
curl -s http://localhost:5000/metrics | grep redis_cache_events_total
```

---

## Architecture Decision Records & Runbooks

- [ADR-001: Fail-Open Redis Cache-Aside with Bounded TTL](docs/adr/001-fail-open-redis-and-ttl.md)
- [ADR-002: Keyless Cosign GitOps & Kyverno Admission Verification](docs/adr/002-signed-gitops-pipeline.md)
- [Runbook: Redis Fail-Open Degradation & MongoDB Recovery](docs/runbooks/redis-and-mongo-failover.md)

---

## License

MIT License — see [`LICENSE`](LICENSE) for details.
