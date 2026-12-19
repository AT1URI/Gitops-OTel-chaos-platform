import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../../app.js';
import { cacheHandler } from '../../utils/middleware.js';
import { storeDataInCache, retrieveDataFromCache } from '../../utils/cache-posts.js';
import { signJwt, verifyJwt } from '../../utils/jwt.js';
import { getRedisClient } from '../../services/redis.js';

jest.mock('../../services/redis.js', () => ({
  getRedisClient: jest.fn(),
  connectToRedis: jest.fn(),
}));

describe('Observability and Fail-Open Cache Resilience', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('GET /healthz returns 200 and /metrics exposes Prometheus counters', async () => {
    const app = createApp();
    const health = await request(app).get('/healthz');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const metrics = await request(app).get('/metrics');
    expect(metrics.status).toBe(200);
    expect(metrics.text).toContain('http_requests_total');
    expect(metrics.text).toContain('redis_cache_events_total');
  });

  test('GET /readyz returns 503 when MongoDB is disconnected', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
    getRedisClient.mockReturnValue(null);
    const app = createApp();
    const ready = await request(app).get('/readyz');
    expect(ready.status).toBe(503);
    expect(ready.body.mongo).toBe('down');
    if (originalDescriptor) {
      Object.defineProperty(mongoose.connection, 'readyState', originalDescriptor);
    }
  });

  test('cacheHandler fails open to MongoDB route handler when Redis throws', async () => {
    getRedisClient.mockReturnValue({
      get: jest.fn().mockRejectedValue(new Error('ECONNREFUSED redis:6379')),
    });

    const middleware = cacheHandler('all_posts');
    const req = {};
    const res = {
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const next = jest.fn();

    await middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  test('storeDataInCache sets explicit TTL (EX) and retrieveDataFromCache returns parsed JSON on hit', async () => {
    const setMock = jest.fn().mockResolvedValue('OK');
    const getMock = jest.fn().mockResolvedValue(JSON.stringify([{ title: 'Chaos Tested' }]));
    getRedisClient.mockReturnValue({ set: setMock, get: getMock });

    await storeDataInCache('all_posts', [{ title: 'Chaos Tested' }], 90);
    expect(setMock).toHaveBeenCalledWith(
      expect.stringContaining('all_posts'),
      JSON.stringify([{ title: 'Chaos Tested' }]),
      { EX: 90 }
    );

    const hit = await retrieveDataFromCache('all_posts');
    expect(hit).toEqual([{ title: 'Chaos Tested' }]);
  });

  test('signJwt and verifyJwt issue and validate HS256 tokens without external deps', () => {
    const token = signJwt({ _id: 'user-123', name: 'Engineer' }, 'test-secret', { expiresIn: '15m' });
    const claims = verifyJwt(token, 'test-secret');
    expect(claims._id).toBe('user-123');
    expect(claims.name).toBe('Engineer');
    expect(() => verifyJwt(token, 'wrong-secret')).toThrow('Invalid JWT signature');
  });
});
