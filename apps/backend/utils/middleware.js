import { retrieveDataFromCache } from './cache-posts.js';
import { HTTP_STATUS } from './constants.js';
import { cacheEventsTotal, logJson } from './observability.js';

// Fail-open cache middleware: if Redis is unreachable during chaos/restart, serve directly from MongoDB
export const cacheHandler = (key) => async (req, res, next) => {
  try {
    const cachedData = await retrieveDataFromCache(key);
    if (cachedData) {
      res.setHeader('X-Cache', 'HIT');
      return res.status(HTTP_STATUS.OK).json(cachedData);
    }
    res.setHeader('X-Cache', 'MISS');
    return next();
  } catch (err) {
    cacheEventsTotal.inc({ outcome: 'error' });
    logJson('warn', 'cache_middleware_fail_open', { key, error: err.message });
    res.setHeader('X-Cache', 'BYPASS');
    return next();
  }
};
