import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyZScoreAnomaly,
  computePolygonGeometryMetrics,
  computeZScoreSeries,
  evaluateThresholdCondition,
  normalizeGeoJsonPolygon,
  sampleEvenlyByTime,
} from './stacAnalytics.ts';

test('computeZScoreSeries computes mean, std, anomaly classification, delta, and trend slope', () => {
  const res = computeZScoreSeries([
    { date: '2025-01-10', value: 0.40 },
    { date: '2025-03-10', value: 0.42 },
    { date: '2025-05-10', value: 0.41 },
    { date: '2025-07-10', value: 0.39 },
    { date: '2025-09-10', value: 0.40 },
    { date: '2025-11-10', value: 0.12 },
  ]);

  assert.equal(res.enriched.length, 6);
  assert.ok(res.mean !== null && Math.abs(res.mean - 0.3567) < 0.01);
  assert.ok(res.std !== null && res.std > 0.08);
  assert.equal(res.deltaFirstLast, -0.28);
  assert.ok(res.trendPerYear !== null && res.trendPerYear < -0.15);

  const last = res.enriched[res.enriched.length - 1];
  assert.ok(last.z_score <= -1.8, `Expected severe negative Z-score, got ${last.z_score}`);
  assert.equal(last.anomaly, 'anomaly_low');
  assert.equal(res.anomalyCount, 1);
  assert.equal(classifyZScoreAnomaly(2.1), 'anomaly_high');
  assert.equal(classifyZScoreAnomaly(0.2), 'normal');
});

test('sampleEvenlyByTime spreads cloud-clearest scenes across the requested timeline', () => {
  const candidates = [
    { id: 's1', date: '2025-01-05', cloudCover: 22 },
    { id: 's2', date: '2025-01-15', cloudCover: 4 },
    { id: 's3', date: '2025-04-10', cloudCover: 18 },
    { id: 's4', date: '2025-04-20', cloudCover: 2 },
    { id: 's5', date: '2025-08-05', cloudCover: 1 },
    { id: 's6', date: '2025-12-01', cloudCover: 5 },
    { id: 's7', date: '2025-12-10', cloudCover: 30 },
  ];
  const picked = sampleEvenlyByTime(candidates, 4);
  assert.equal(picked.length, 4);
  assert.equal(picked[0].id, 's2');
  assert.equal(picked[1].id, 's4');
  assert.equal(picked[2].id, 's5');
  assert.equal(picked[3].id, 's6');
});

test('normalizeGeoJsonPolygon accepts Polygon, Feature, FeatureCollection, auto-closes ring, and rejects invalid inputs', () => {
  const openPolygon = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Barrage' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-8.01, 31.62],
              [-7.99, 31.62],
              [-7.99, 31.64],
              [-8.01, 31.64],
            ],
          ],
        },
      },
    ],
  };

  const normalized = normalizeGeoJsonPolygon(openPolygon);
  assert.equal(normalized.ring.length, 5);
  assert.deepEqual(normalized.ring[0], normalized.ring[4]);

  const metrics = computePolygonGeometryMetrics(normalized.ring);
  assert.equal(metrics.vertex_count, 4);
  // ~0.02 deg x 0.02 deg at lat 31.63° ≈ 1.9 km x 2.22 km ≈ 4.2 km² (420 ha)
  assert.ok(metrics.area_km2 > 3.5 && metrics.area_km2 < 5.0, `Unexpected area_km2: ${metrics.area_km2}`);
  assert.ok(metrics.perimeter_km > 7.5 && metrics.perimeter_km < 9.0, `Unexpected perimeter: ${metrics.perimeter_km}`);
  assert.ok(Math.abs(metrics.centroid.lat - 31.63) < 0.001);
  assert.ok(Math.abs(metrics.centroid.lon - -8.0) < 0.001);

  assert.throws(() => normalizeGeoJsonPolygon({ type: 'Polygon', coordinates: [[[-8, 31], [-7.9, 31]]] }), /au moins 3 sommets/);
});

test('evaluateThresholdCondition handles all operators accurately', () => {
  assert.equal(evaluateThresholdCondition(0.15, 'lt', 0.2), true);
  assert.equal(evaluateThresholdCondition(0.2, 'lt', 0.2), false);
  assert.equal(evaluateThresholdCondition(0.2, 'lte', 0.2), true);
  assert.equal(evaluateThresholdCondition(75, 'gt', 70), true);
  assert.equal(evaluateThresholdCondition(70, 'gte', 70), true);
  assert.equal(evaluateThresholdCondition(NaN, 'gt', 10), false);
});
