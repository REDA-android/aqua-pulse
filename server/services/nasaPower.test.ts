import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNasaRegionalHeatmap } from './nasaPower.ts';

test('parseNasaRegionalHeatmap parses grid points, filters -999 sentinels, and computes regional stats', () => {
  const sampleGeoJson = {
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-8.75, 31.5, 450] },
        properties: {
          parameter: {
            GWETTOP: { '20261122': 0.28, '20261123': -999 },
          },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-8.125, 31.5, 510] },
        properties: {
          parameter: {
            GWETTOP: { '20261122': 0.34, '20261123': 0.36 },
          },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-8.75, 32.0, 320] },
        properties: {
          parameter: {
            GWETTOP: { '20261122': 0.42, '20261123': 0.44 },
          },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-8.125, 32.0, 380] },
        properties: {
          parameter: {
            GWETTOP: { '20261122': -999, '20261123': -999 },
          },
        },
      },
    ],
  };

  const parsed = parseNasaRegionalHeatmap(sampleGeoJson, 'GWETTOP');
  assert.equal(parsed.param, 'GWETTOP');
  assert.deepEqual(parsed.lats, [31.5, 32]);
  assert.deepEqual(parsed.lons, [-8.75, -8.125]);
  assert.deepEqual(parsed.bbox, [-8.75, 31.5, -8.125, 32]);
  assert.equal(parsed.point_count, 3);
  assert.equal(parsed.date, '2026-11-23');
  assert.equal(parsed.values[0][0], 0.28);
  assert.equal(parsed.values[0][1], 0.36);
  assert.equal(parsed.values[1][0], 0.44);
  assert.equal(parsed.values[1][1], null);
  assert.equal(parsed.stats.min, 0.28);
  assert.equal(parsed.stats.max, 0.44);
  assert.equal(parsed.stats.mean, 0.36);
});
