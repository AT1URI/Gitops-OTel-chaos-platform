# ADR-001: Fail-Open Redis Cache-Aside with Bounded TTL

## Context
In the baseline implementation, Redis exceptions inside `cacheHandler` returned HTTP 500, turning any Redis outage into a complete read outage, and `SET` lacked an expiration TTL (`EX`).

## Decision
1. Wrap Redis `GET`/`SET`/`DEL` operations with error-trapping fail-open behavior so `cacheHandler` logs a structured warning, increments `redis_cache_events_total{outcome="error"}`, sets `X-Cache: BYPASS`, and calls `next()` to serve from MongoDB.
2. Enforce `CACHE_TTL_SECONDS` (default `60s`) on every cache write to cap staleness and memory growth.
