<div align="center">

# GitOps OTel Chaos Platform

**Fail-Open Caching • OpenTelemetry & Prometheus SRE • Keyless Cosign Supply Chain • Argo CD GitOps on EKS**

[![CI - Test, Scan, Sign & Publish](https://github.com/AT1URI/Gitops-OTel-chaos-platform/actions/workflows/ci.yaml/badge.svg?branch=main)](https://github.com/AT1URI/Gitops-OTel-chaos-platform/actions/workflows/ci.yaml)
[![GitOps - Promote Digests to Dev Overlay](https://github.com/AT1URI/Gitops-OTel-chaos-platform/actions/workflows/gitops-promote.yaml/badge.svg?branch=main)](https://github.com/AT1URI/Gitops-OTel-chaos-platform/actions/workflows/gitops-promote.yaml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-React_18-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22_ESM-339933?logo=nodedotjs&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-EKS_1.31-326CE5?logo=kubernetes&logoColor=white)
![Argo CD](https://img.shields.io/badge/GitOps-Argo_CD-EF7B4D?logo=argo&logoColor=white)
![OpenTelemetry](https://img.shields.io/badge/Traces-OpenTelemetry-F5A800?logo=opentelemetry&logoColor=white)
![Prometheus](https://img.shields.io/badge/Metrics-Prometheus-E6522C?logo=prometheus&logoColor=white)
![Kyverno](https://img.shields.io/badge/Policy-Kyverno-326CE5)
![Sigstore Cosign](https://img.shields.io/badge/Supply_Chain-Cosign_%2B_SBOM-4B32C3)
![OpenTofu](https://img.shields.io/badge/IaC-OpenTofu_%2F_Terraform-FFDA18?logo=terraform&logoColor=black)

</div>

---

> Most full-stack DevOps repos glue a root container to YAML boilerplate with no failure isolation, no telemetry, and coupled CI credentials.
> **This platform hardens both the application data plane and the GitOps control plane**: Redis outages fail open without HTTP 500 cascades, containers run non-root with `npm` stripped out and read-only root filesystems, and every GHCR digest is Trivy-gated, SPDX-SBOM attested, Cosign-signed, and enforced by Kyverno before Argo CD syncs it.

---

## System Architecture

### Control Plane, Supply Chain & Data Plane

```mermaid
flowchart TB
  subgraph SupplyChain["CI/CD & Signed Supply Chain (GitHub Actions)"]
    CI["ci.yaml: Jest Tests + Vite Build + Trivy IaC Gate"] --> Build["Build Multi-Stage Containers (UID 10001)"]
    Build --> Scan["Trivy Container Gate (0 HIGH/CRITICAL)"]
    Scan --> Attest["Anchore SPDX SBOM + Keyless Sigstore Cosign"]
    Attest --> GHCR[("GHCR Immutable SHA")]
    Attest --> Promote["gitops-promote.yaml -> deploy/overlays/dev"]
  end

  subgraph Cluster["Kubernetes / Amazon EKS Runtime"]
    Argo["Argo CD (Pull Sync + Self-Heal)"] -.->|"Watches main"| Promote
    Kyv["Kyverno Admission Gate (Verify Cosign + Non-Root + No :latest)"] -.->|"Admits Pods"| FE
    Client["Client / k6 Load"] --> FE["Frontend (Nginx 1.27 :8080)"]
    FE -->|"/api/* proxy"| BE["Backend API (Express / Node 22 :5000)"]
    BE -->|"GET/SET EX=60s (Fail-Open)"| Redis[("Redis Cache (:6379)")]
    BE -->|"Fallback / Writes"| Mongo[("MongoDB StatefulSet (:27017)")]
    BE -->|"OTLP gRPC (:4317)"| OTel["OTel Collector"]
    Prom["Prometheus ServiceMonitor"] -->|"/metrics (15s)"| BE
  end
```

### Fail-Open Cache-Aside Behavior Under Chaos Injection

```mermaid
sequenceDiagram
  participant Client as k6 / Client
  participant Middleware as cacheHandler (Express)
  participant Redis as Redis Pod (:6379)
  participant MongoDB as MongoDB StatefulSet
  participant Obs as /metrics & JSON Logs

  Client->>Middleware: GET /api/posts
  Middleware->>Redis: GET gitops-otel:posts:all
  alt Cache Hit (Redis Healthy)
    Redis-->>Middleware: Cached JSON (TTL <= 60s)
    Middleware-->>Client: 200 OK (X-Cache: HIT)
  else Cache Unavailable (Chaos Mesh pod-kill / ECONNREFUSED)
    Redis--xMiddleware: Connection error / timeout
    Middleware->>Obs: inc redis_cache_events_total{outcome="error"} + warn log
    Middleware->>MongoDB: next() -> Mongoose read query
    MongoDB-->>Client: 200 OK (X-Cache: BYPASS)
  end
```

---

## What Changed vs. Typical Multi-Tier Starters

| Engineering Domain | Original Gap / Anti-Pattern | Hardened Implementation |
|---|---|---|
| **Resilience & Cache-Aside** | Redis exceptions returned HTTP 500s; cache writes lacked TTLs (`EX`) | [`middleware.js`](apps/backend/utils/middleware.js) fails open (`X-Cache: BYPASS`) to MongoDB and [`cache-posts.js`](apps/backend/utils/cache-posts.js) bounds every write with `CACHE_TTL_SECONDS=60` |
| **Observability & SRE** | No `/metrics`, readiness distinction, or trace export hooks | [`observability.js`](apps/backend/utils/observability.js), [`app.js`](apps/backend/app.js), and [`server.js`](apps/backend/server.js) expose `/healthz`, `/readyz` (`503` on Mongo down, `200 degraded_fail_open` on Redis down), `/metrics` (`prom-client`), structured JSON logs, and conditional OTLP gRPC tracing |
| **Zero-Dependency JWT Crypto** | `jsonwebtoken` pulled deprecated `SlowBuffer` chains failing on modern Node runtimes | [`jwt.js`](apps/backend/utils/jwt.js) implements constant-time HS256 signing and verification using Node's built-in `node:crypto` (`createHmac`, `timingSafeEqual`) |
| **Container & Runtime Minimalism** | Root containers shipping unnecessary build tools and package managers | Multi-stage [`backend/Dockerfile`](apps/backend/Dockerfile) and [`frontend/Dockerfile`](apps/frontend/Dockerfile) run as UID/GID `10001`; backend runtime strips global `npm`/`corepack` binaries to eliminate package-manager CVEs |
| **Zero-Trust Pod & Network Policy** | Permissive cluster networking and privileged pod defaults | [`networkpolicy.yaml`](deploy/base/networkpolicy.yaml) enforces `default-deny-all` + scoped Frontend -> Backend -> Mongo/Redis/OTel rules; [`backend.yaml`](deploy/base/backend.yaml) enforces `readOnlyRootFilesystem: true` & `capabilities.drop: ["ALL"]` |
| **Supply-Chain & GitOps** | Coupled Jenkins push scripts with unverified container tags | [`ci.yaml`](.github/workflows/ci.yaml) enforces tests, Trivy IaC/container CVE gates, SPDX SBOM, and keyless Cosign signatures; [`gitops-promote.yaml`](.github/workflows/gitops-promote.yaml) promotes SHA tags for [Argo CD](deploy/gitops/argocd-app.yaml); [Kyverno policies](deploy/policies/kyverno-verify-cosign.yaml) gate admission |
| **Cloud Infrastructure (IaC)** | Hardcoded or incomplete VPC/EKS manifests | [`infra/main.tf`](infra/main.tf) provisions VPC, private EKS 1.31 cluster with all 5 control-plane log types, and KMS-encrypted immutable ECR repositories |

---

## Architecture Deep Dives

<details>
<summary><strong>1. Supply-Chain Security & Admission Control Pipeline</strong></summary>

1. **IaC Security Gate (`ci.yaml`):** `aquasecurity/trivy-action@v0.36.0` uploads a full SARIF report to GitHub Code Scanning and enforces `CRITICAL,HIGH` exit gates across Terraform and Kubernetes manifests.
2. **Immutable Multi-Stage Builds:** Both backend (`node:22-alpine`) and frontend (`nginx:1.27-alpine`) publish SHA-tagged images to `ghcr.io/at1uri/*`.
3. **Container CVE Gate & SBOM:** Trivy scans the pushed digest (`ignore-unfixed: true`, failing on `CRITICAL,HIGH`), followed by `anchore/sbom-action@v0.24.4` (`spdx-json`).
4. **Keyless Sigstore Signing:** `cosign sign --yes` signs the GHCR digest using GitHub OIDC identity tokens recorded in Rekor.
5. **Cluster Admission Enforcement:** [Kyverno `ClusterPolicy`](deploy/policies/kyverno-verify-cosign.yaml) verifies the OIDC issuer (`https://token.actions.githubusercontent.com`) and Rekor proof alongside [`kyverno-require-non-root.yaml`](deploy/policies/kyverno-require-non-root.yaml) and [`kyverno-disallow-latest.yaml`](deploy/policies/kyverno-disallow-latest.yaml).

</details>

<details>
<summary><strong>2. SRE Alerting, Readiness Semantics & Chaos Validation</strong></summary>

- **Readiness vs. Liveness Separation:** `/healthz` verifies process liveness; `/readyz` checks MongoDB connectivity (`503` removes the pod from Service endpoints if MongoDB is unreachable) while returning `200` (`redis: "degraded_fail_open"`) if Redis goes down, preventing unnecessary API pod restart storms during cache outages.
- **Prometheus Rules (`service-monitor.yaml`):** Scrapes `/metrics` every `15s` and defines:
  - `BackendHighErrorRate` (Critical): 5xx ratio exceeds `1%` for `2m`.
  - `RedisFailOpenDegraded` (Warning): `rate(redis_cache_events_total{outcome="error"}[5m]) > 0.1` for `2m`.
- **Chaos & Load Targets:** [Chaos Mesh `PodChaos`](benchmarks/chaos-redis-kill.yaml) kills the Redis pod under [k6 load](benchmarks/k6-cache-load.js) (ramping to `200` VUs with thresholds `http_req_failed < 1%`, `p(95) < 120ms`, `p(99) < 250ms`) to verify zero HTTP 5xx cascades during failover.

</details>

<details>
<summary><strong>3. Repository Structure & Key Files</strong></summary>

```text
Gitops-OTel-chaos-platform/
├── .github/workflows/
│   ├── ci.yaml                         # Unit tests, Vite build, Trivy IaC/container gates, SBOM, Cosign
│   └── gitops-promote.yaml             # Promotes dev overlay image tags to tested commit SHA
├── apps/
│   ├── backend/                        # Node.js 22 ESM API, fail-open Redis cache, /metrics, /readyz, OTel
│   └── frontend/                       # React 18 + TypeScript Vite app behind non-root Nginx (:8080)
├── benchmarks/
│   ├── k6-cache-load.js                # 200-VU k6 load & latency SLO verification script
│   ├── chaos-redis-kill.yaml           # Chaos Mesh PodChaos experiment targeting Redis
│   └── chaos-mongo-kill.yaml           # Chaos Mesh PodChaos experiment targeting MongoDB StatefulSet
├── deploy/
│   ├── base/                           # Hardened Deployments, StatefulSet, PDBs, NetworkPolicies, ServiceMonitor
│   ├── overlays/dev/                   # Kustomize dev overlay updated automatically by GitOps workflow
│   ├── gitops/                         # Argo CD Application + OpenTelemetry Collector manifests
│   └── policies/                       # Kyverno ClusterPolicies (Cosign, non-root, pinned image tags)
├── docs/
│   ├── adr/                            # ADR-001 (Fail-Open Redis & TTL), ADR-002 (Signed GitOps)
│   └── runbooks/                       # Redis Fail-Open & MongoDB Recovery Runbook
├── infra/                              # OpenTofu / Terraform VPC, EKS 1.31 & KMS-encrypted ECR
├── docker-compose.yml                  # Local 4-container stack (Frontend, Backend, Mongo, Redis)
└── Makefile                            # Shortcuts for local tests, Compose & k6 runs
```

</details>

---

## Verified Local & CI Checks

| Verification Suite | Scope | Observed Result |
|---|---|---|
| **Backend Unit & Resilience Tests** | `cd apps/backend && npm ci && npm test` | **2/2 suites, 28/28 tests passed** (fail-open middleware, TTL, `/readyz`, `/metrics`, HS256 JWT, post controllers) |
| **Backend Production CVE Audit** | `cd apps/backend && npm audit --omit=dev --audit-level=high` | **0 vulnerabilities** (`exit 0`) |
| **Frontend Tests & Production Build** | `cd apps/frontend && npm ci && npm test -- --watchAll=false && npm run build` | **2/2 suites, 7/7 tests passed**; TypeScript + Vite build (`136` modules) passed |
| **Manifests & IaC Hygiene** | Python `yaml.safe_load_all` across all `.yaml`/`.yml` files | **21/21 YAML files valid**, `0` syntax errors |
| **GitHub Actions CI + GitOps** | `ci.yaml` + `gitops-promote.yaml` on `main` | Trivy IaC + container CVE gates, SPDX SBOM, keyless Cosign signing, and dev overlay SHA promotion passing |

---

## Quickstart & Validation

### Local Tests & Docker Compose

```bash
# Run backend and frontend verification suites
make test-backend
make test-frontend

# Launch full local stack (Frontend :8080, Backend :5000, MongoDB, Redis)
docker compose up --build -d
curl -s http://localhost:5000/readyz
curl -s http://localhost:5000/metrics | head -n 20
```

### Cluster Chaos & Load Benchmark Methodology

Run against a Kubernetes cluster with **Chaos Mesh**, **kube-prometheus-stack**, and **k6** installed:

```bash
# 1. Start k6 load ramp (up to 200 VUs; thresholds: errors < 1%, p95 < 120ms)
k6 run -e BASE_URL=http://localhost:5000 benchmarks/k6-cache-load.js

# 2. Inject Redis PodChaos during load to verify fail-open fallback (X-Cache: BYPASS)
kubectl apply -f benchmarks/chaos-redis-kill.yaml

# 3. Inspect fail-open cache error counter & readiness status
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
