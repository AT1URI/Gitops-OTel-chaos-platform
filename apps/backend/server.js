import { createApp } from './app.js';
import connectDB from './config/db.js';
import { PORT } from './config/utils.js';
import { connectToRedis } from './services/redis.js';
import { logJson } from './utils/observability.js';

async function initTelemetry() {
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return;
  try {
    const { NodeSDK } = await import('@opentelemetry/sdk-node');
    const { getNodeAutoInstrumentations } = await import(
      '@opentelemetry/auto-instrumentations-node'
    );
    const { OTLPTraceExporter } = await import('@opentelemetry/exporter-trace-otlp-grpc');
    const resources = await import('@opentelemetry/resources');
    const { ATTR_SERVICE_NAME, SEMRESATTRS_SERVICE_NAME } = await import(
      '@opentelemetry/semantic-conventions'
    );
    const serviceAttr = ATTR_SERVICE_NAME || SEMRESATTRS_SERVICE_NAME || 'service.name';
    const resource = resources.resourceFromAttributes
      ? resources.resourceFromAttributes({
          [serviceAttr]: process.env.OTEL_SERVICE_NAME || 'gitops-otel-chaos-backend',
        })
      : new resources.Resource({
          [serviceAttr]: process.env.OTEL_SERVICE_NAME || 'gitops-otel-chaos-backend',
        });

    const sdk = new NodeSDK({
      resource,
      traceExporter: new OTLPTraceExporter({ url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT }),
      instrumentations: [getNodeAutoInstrumentations()],
    });
    sdk.start();
  } catch (err) {
    logJson('warn', 'otel_init_skipped', { error: err.message });
  }
}

await initTelemetry();

const app = createApp();
const port = PORT || 5000;

if (process.env.NODE_ENV !== 'test') {
  connectDB();
  connectToRedis();
  app.listen(port, () => {
    logJson('info', 'backend_listening', { port });
  });
}

export default app;
