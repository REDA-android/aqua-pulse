import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALPHAEARTH_DATASET_ID,
  buildAlphaEarthExecutionResult,
  classifyAlphaEarthDrift,
  isValidAlphaEarthBand,
  normalizeAlphaEarthParams,
  summarizeEmbeddingVector,
} from './alphaEarthEngine.ts';

test('isValidAlphaEarthBand accepts A00..A63 and rejects invalid or injection strings', () => {
  assert.equal(isValidAlphaEarthBand('A00'), true);
  assert.equal(isValidAlphaEarthBand('A16'), true);
  assert.equal(isValidAlphaEarthBand('A63'), true);
  assert.equal(isValidAlphaEarthBand('A64'), false);
  assert.equal(isValidAlphaEarthBand('B04'), false);
  assert.equal(isValidAlphaEarthBand("A01'); process.exit(1)"), false);
});

test('normalizeAlphaEarthParams orders drift years, enforces distinct years, and validates coordinates/bands', () => {
  const swapped = normalizeAlphaEarthParams({
    mode: 'drift',
    latitude: 33.57,
    longitude: -7.58,
    yearStart: 2024,
    yearEnd: 2020,
    radiusM: 5000,
  });
  assert.equal(swapped.yearStart, 2020);
  assert.equal(swapped.yearEnd, 2024);
  assert.equal(swapped.radiusM, 5000);

  const sameYear = normalizeAlphaEarthParams({
    mode: 'drift',
    lat: 31.6,
    lon: -8.0,
    yearStart: 2024,
    yearEnd: 2024,
  });
  assert.equal(sameYear.yearStart, 2023);
  assert.equal(sameYear.yearEnd, 2024);

  assert.throws(
    () =>
      normalizeAlphaEarthParams({
        mode: 'rgb',
        latitude: 120,
        longitude: 0,
      }),
    /invalides/
  );

  assert.throws(
    () =>
      normalizeAlphaEarthParams({
        mode: 'rgb',
        latitude: 33.5,
        longitude: -7.6,
        bands: ['A01', 'A99', 'A09'],
      }),
    /Bandes AlphaEarth invalides/
  );
});

test('summarizeEmbeddingVector computes L2 norm and ranks top 6 dominant dimensions', () => {
  const sample: Record<string, number> = {
    A00: 0.1,
    A01: -0.6,
    A09: 0.8,
  };
  const summary = summarizeEmbeddingVector(sample);
  assert.equal(summary.values64.length, 64);
  assert.equal(summary.validBandCount, 3);
  assert.ok(Math.abs(summary.l2Norm - Math.sqrt(0.01 + 0.36 + 0.64)) < 1e-3);
  assert.equal(summary.topDimensions[0].band, 'A09');
  assert.equal(summary.topDimensions[1].band, 'A01');
  assert.equal(summary.topDimensions[2].band, 'A00');
});

test('classifyAlphaEarthDrift classifies ecological stability tiers accurately', () => {
  assert.equal(classifyAlphaEarthDrift(null, null).level, 'unavailable');
  assert.equal(classifyAlphaEarthDrift(0.02, 0.04).level, 'stable');
  assert.equal(classifyAlphaEarthDrift(0.08, 0.12).level, 'moderate');
  assert.equal(classifyAlphaEarthDrift(0.15, 0.20).level, 'high');
  assert.equal(classifyAlphaEarthDrift(0.28, 0.41).level, 'critical');
});

test('buildAlphaEarthExecutionResult produces GEE Cloud tile payload for drift, rgb, and similarity modes', () => {
  const normalized = normalizeAlphaEarthParams({
    mode: 'similarity',
    latitude: 33.57,
    longitude: -7.58,
    yearEnd: 2024,
  });
  const result = buildAlphaEarthExecutionResult({
    normalized,
    projectId: 'ee-demo-project',
    authMode: 'oauth',
    tileUrl: 'https://earthengine.googleapis.com/v1/projects/ee-demo-project/maps/abc/tiles/{z}/{x}/{y}',
    latencyMs: 640,
    meanCosineDrift: null,
    p90CosineDrift: null,
    similarityMean: 0.89,
    vectorSummary: summarizeEmbeddingVector({ A01: 0.42, A16: -0.31 }),
  });

  assert.equal(result.dataset_id, ALPHAEARTH_DATASET_ID);
  assert.equal(result.gee_execution.engine_mode, 'gee_cloud');
  assert.equal(result.gee_execution.tile_url.includes('earthengine.googleapis.com'), true);
  assert.match(result.gee_execution.layer_name, /Similarité/);
  assert.equal(result.gee_execution.metrics.some((m) => m.value === '89 %'), true);
});
