# Runbook: Redis Fail-Open Degradation & MongoDB Recovery

## Symptom 1: Alert `RedisFailOpenDegraded` Firing
1. Verify API remains healthy (`GET /readyz` reports `mongo: "up", redis: "degraded_fail_open"`).
2. Inspect Redis pod health (`kubectl get pods -n gitops-otel-chaos-platform -l app=redis`).
3. Confirm `X-Cache: BYPASS` headers are resolving directly against MongoDB without 5xx spikes while Redis restarts.

## Symptom 2: `GET /readyz` Returns `503` (`mongo: "down"`)
1. Check MongoDB StatefulSet PVC binding and readiness (`kubectl describe statefulset mongo -n gitops-otel-chaos-platform`).
2. Inspect OpenTelemetry traces in Tempo for database connection timeouts before pod recovery completes.
