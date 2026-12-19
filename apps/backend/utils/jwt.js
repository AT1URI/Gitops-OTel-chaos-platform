import { createHmac, timingSafeEqual } from 'node:crypto';

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function parseExpiresInSeconds(expiresIn) {
  if (typeof expiresIn === 'number' && Number.isFinite(expiresIn)) {
    return Math.floor(expiresIn);
  }
  if (typeof expiresIn !== 'string' || !expiresIn.trim()) {
    return null;
  }
  const match = expiresIn.trim().match(/^(\d+)([smhd])?$/i);
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 };
  return value * multipliers[unit];
}

export function signJwt(payload, secret, options = {}) {
  if (!secret) {
    throw new Error('JWT secret is required');
  }
  const now = Math.floor(Date.now() / 1000);
  const claims = { ...payload, iat: now };
  const ttlSeconds = parseExpiresInSeconds(options.expiresIn);
  if (ttlSeconds !== null) {
    claims.exp = now + ttlSeconds;
  }

  const headerSegment = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadSegment = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

  return `${signingInput}.${signature}`;
}

export function verifyJwt(token, secret) {
  if (!token || !secret || typeof token !== 'string') {
    throw new Error('Invalid token or secret');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [headerSegment, payloadSegment, providedSignature] = parts;
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const expectedSignature = createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

  const providedBuf = Buffer.from(providedSignature);
  const expectedBuf = Buffer.from(expectedSignature);
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    throw new Error('Invalid JWT signature');
  }

  const normalized = payloadSegment.replaceAll('-', '+').replaceAll('_', '/');
  const claims = JSON.parse(Buffer.from(normalized, 'base64').toString('utf8'));
  if (claims.exp && Math.floor(Date.now() / 1000) >= claims.exp) {
    throw new Error('JWT expired');
  }
  return claims;
}
