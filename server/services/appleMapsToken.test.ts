import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAppleTokenPayload } from './appleMapsToken.ts';

test('accepts valid Apple Maps 4K satellite and hybrid CDN templates', () => {
  const payload = parseAppleTokenPayload({
    satelliteUrl:
      'https://sat-cdn.apple-mapkit.com/tile?style=7&size=2&scale=1&z={z}&x={x}&y={y}&v=10491&accessKey=1700000000_abc',
    hybridUrl:
      'https://cdn.apple-mapkit.com/ti/tile?country=MA&region=MA&style=46&size=2&x={x}&y={y}&z={z}&scale=1&lang=fr&v=2612062&poi=1&accessKey=1700000000_def',
  });

  assert.equal(payload.active, true);
  assert.ok(payload.satelliteUrl?.startsWith('https://sat-cdn.apple-mapkit.com/tile?'));
  assert.ok(payload.hybridUrl?.startsWith('https://cdn.apple-mapkit.com/ti/tile?'));
  assert.ok(payload.fetchedAt.length > 10);
});

test('rejects non-Apple hostnames and insecure http URLs', () => {
  const untrusted = parseAppleTokenPayload({
    satelliteUrl: 'https://evil.example.com/tile?z={z}&x={x}&y={y}&accessKey=123',
    hybridUrl: 'https://cdn.apple-mapkit.com/ti/tile?z={z}&x={x}&y={y}&accessKey=123',
  });
  assert.equal(untrusted.active, false);
  assert.equal(untrusted.satelliteUrl, null);

  const insecure = parseAppleTokenPayload({
    satelliteUrl: 'http://sat-cdn.apple-mapkit.com/tile?z={z}&x={x}&y={y}&accessKey=123',
  });
  assert.equal(insecure.active, false);
  assert.equal(insecure.satelliteUrl, null);
});

test('rejects templates missing required accessKey parameter', () => {
  const missingKey = parseAppleTokenPayload({
    satelliteUrl: 'https://sat-cdn.apple-mapkit.com/tile?style=7&z={z}&x={x}&y={y}',
  });
  assert.equal(missingKey.active, false);
  assert.equal(missingKey.satelliteUrl, null);
});

test('allows active satellite layer even if optional hybrid overlay is invalid', () => {
  const satOnly = parseAppleTokenPayload({
    satelliteUrl:
      'https://sat-cdn.apple-mapkit.com/tile?style=7&size=2&z={z}&x={x}&y={y}&accessKey=valid_key',
    hybridUrl: 'https://untrusted.example.com/ti/tile?accessKey=bad',
  });
  assert.equal(satOnly.active, true);
  assert.ok(satOnly.satelliteUrl);
  assert.equal(satOnly.hybridUrl, null);
});
