import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeVercelApiRequestUrl } from './vercelRouting.ts';

test('normalizeVercelApiRequestUrl restores simple /api/* route from __route query param', () => {
  assert.equal(normalizeVercelApiRequestUrl('/api/index?__route=health'), '/api/health');
  assert.equal(normalizeVercelApiRequestUrl('/api?__route=catalog/stats'), '/api/catalog/stats');
});

test('normalizeVercelApiRequestUrl preserves nested params and encoded query strings', () => {
  const restored = normalizeVercelApiRequestUrl(
    '/api/index?__route=tiles/pc&url=https%3A%2F%2Fplanetarycomputer.microsoft.com%2Ftile.webp%3Fa%3D1&lite=1'
  );
  const parsed = new URL(restored, 'http://localhost');
  assert.equal(parsed.pathname, '/api/tiles/pc');
  assert.equal(
    parsed.searchParams.get('url'),
    'https://planetarycomputer.microsoft.com/tile.webp?a=1'
  );
  assert.equal(parsed.searchParams.get('lite'), '1');
  assert.equal(parsed.searchParams.has('__route'), false);
});

test('normalizeVercelApiRequestUrl leaves direct /api/* requests untouched', () => {
  assert.equal(
    normalizeVercelApiRequestUrl('/api/alphaearth/tile/5/15/12.png?mode=rgb'),
    '/api/alphaearth/tile/5/15/12.png?mode=rgb'
  );
  assert.equal(normalizeVercelApiRequestUrl('/api/index'), '/api');
});
