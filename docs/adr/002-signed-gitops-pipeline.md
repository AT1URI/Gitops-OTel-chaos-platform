# ADR-002: Keyless Cosign GitOps & Kyverno Admission Verification

## Context
Shared Jenkins libraries and `sed`-in-CI git pushes tightly coupled CI credentials to cluster access without artifact provenance.

## Decision
1. Separate CI (GitHub Actions testing, Trivy gates, SPDX SBOM, keyless Sigstore Cosign signing) from CD (pull-based Argo CD reconciling `deploy/overlays/dev`).
2. Enforce non-root execution, immutable tags, and Cosign keyless signatures at cluster admission time via Kyverno `ClusterPolicy` manifests.
