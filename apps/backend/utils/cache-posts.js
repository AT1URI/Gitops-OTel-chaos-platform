import { getRedisClient } from '../services/redis.js';
import { REDIS_PREFIX } from './constants.js';
import { cacheEventsTotal, logJson } from './observability.js';

const DEFAULT_CACHE_TTL_SECONDS = Number(process.env.CACHE_TTL_SECONDS || 60);

function isRedisEnabled() {
  return getRedisClient() !== null;
}

export async function retrieveDataFromCache(key) {
  if (!isRedisEnabled()) return null;

  try {
    const cacheKey = `${REDIS_PREFIX}:${key}`;
    const cachedData = await getRedisClient().get(cacheKey);
    if (cachedData) {
      cacheEventsTotal.inc({ outcome: 'hit' });
      return JSON.parse(cachedData);
    }
    cacheEventsTotal.inc({ outcome: 'miss' });
    return null;
  } catch (err) {
    cacheEventsTotal.inc({ outcome: 'error' });
    logJson('warn', 'redis_get_failed_open', { key, error: err.message });
    return null;
  }
}

export async function storeDataInCache(key, data, ttlSeconds = DEFAULT_CACHE_TTL_SECONDS) {
  if (!isRedisEnabled()) return;

  try {
    const cacheKey = `${REDIS_PREFIX}:${key}`;
    await getRedisClient().set(cacheKey, JSON.stringify(data), { EX: ttlSeconds });
  } catch (err) {
    cacheEventsTotal.inc({ outcome: 'error' });
    logJson('warn', 'redis_set_failed_open', { key, error: err.message });
  }
}

export async function deleteDataFromCache(key) {
  if (!isRedisEnabled()) return;

  try {
    const cacheKey = `${REDIS_PREFIX}:${key}`;
    await getRedisClient().del(cacheKey);
  } catch (err) {
    cacheEventsTotal.inc({ outcome: 'error' });
    logJson('warn', 'redis_del_failed_open', { key, error: err.message });
  }
}
