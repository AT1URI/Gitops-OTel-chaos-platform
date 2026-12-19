import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

export const httpRequestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Total HTTP requests processed',
  labelNames: ['method', 'route', 'status'],
  registers: [registry],
});

export const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency in seconds',
  labelNames: ['method', 'route'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5],
  registers: [registry],
});

export const cacheEventsTotal = new client.Counter({
  name: 'redis_cache_events_total',
  help: 'Redis cache hit, miss, and fail-open error counts',
  labelNames: ['outcome'],
  registers: [registry],
});

export function logJson(level, message, meta = {}) {
  if (process.env.NODE_ENV === 'test') return;
  process.stdout.write(
    `${JSON.stringify({ timestamp: new Date().toISOString(), level, message, ...meta })}\n`
  );
}

export function metricsMiddleware(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationSec = Number(process.hrtime.bigint() - start) / 1e9;
    const route = req.route ? req.route.path : req.path;
    if (route !== '/metrics' && route !== '/healthz' && route !== '/readyz') {
      httpRequestsTotal.inc({ method: req.method, route, status: String(res.statusCode) });
      httpRequestDuration.observe({ method: req.method, route }, durationSec);
      logJson('info', 'http_request', {
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        duration_ms: Math.round(durationSec * 1000 * 100) / 100,
      });
    }
  });
  next();
}
