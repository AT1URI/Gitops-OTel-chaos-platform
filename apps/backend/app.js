import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import mongoose from 'mongoose';
import authRouter from './routes/auth.js';
import postsRouter from './routes/posts.js';
import { getRedisClient } from './services/redis.js';
import { metricsMiddleware, registry } from './utils/observability.js';

export function createApp() {
  const app = express();

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cors());
  app.use(cookieParser());
  app.use(compression());
  app.use(metricsMiddleware);

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/readyz', async (_req, res) => {
    const mongoReady = mongoose.connection.readyState === 1;
    let redisStatus = 'disabled';
    const redis = getRedisClient();
    if (redis) {
      try {
        await redis.ping();
        redisStatus = 'up';
      } catch {
        redisStatus = 'degraded_fail_open';
      }
    }
    if (!mongoReady) {
      return res.status(503).json({ status: 'not_ready', mongo: 'down', redis: redisStatus });
    }
    return res.status(200).json({ status: 'ready', mongo: 'up', redis: redisStatus });
  });

  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', registry.contentType);
    res.status(200).send(await registry.metrics());
  });

  app.use('/api/posts', postsRouter);
  app.use('/api/auth', authRouter);

  app.get('/', (_req, res) => {
    res.status(200).json({ service: 'gitops-otel-chaos-backend', status: 'operational' });
  });

  return app;
}

export default createApp;
