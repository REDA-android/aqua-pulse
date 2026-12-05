import test from 'node:test';
import assert from 'node:assert/strict';
import type { NasaPowerData } from '../types';
import {
  buildSpectralTimeSeries,
  classifySpectralIndexDomain,
  computeDailySpectralEstimate,
} from './spectralTimeSeries';

function makeSampleNasaPower(): NasaPowerData {
  const series = Array.from({ length: 12 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    soil_wetness_top: Math.min(0.95, 0.25 + i * 0.04),
    soil_wetness_root: Math.min(0.95, 0.35 + i * 0.025),
    precip_mm: i === 6 ? 18.4 : i === 7 ? 9.2 : 0.0,
    temp_max_c: 28 - i * 0.5,
    solar_mj_m2: 20 - i * 0.3,
  }));

  return {
    source: 'NASA POWER Agroclimatology (Satellite Daily)',
    window: { start: '2026-11-01', end: '2026-11-12', days_with_data: 12 },
    summary: {
      mean_soil_wetness_top: 0.47,
      mean_soil_wetness_root: 0.49,
      latest_soil_wetness_root: 0.625,
      total_precip_30d_mm: 27.6,
      mean_temp_max_c: 25.2,
      peak_temp_max_c: 28,
    },
    series,
  };
}

test('classifySpectralIndexDomain classifies water, vegetation, thermal/burn, snow, and general indices', () => {
  assert.equal(classifySpectralIndexDomain('NDWI').category, 'water');
  assert.equal(classifySpectralIndexDomain('mndwi').category, 'water');
  assert.equal(classifySpectralIndexDomain('NDVI').category, 'vegetation');
  assert.equal(classifySpectralIndexDomain('EVI').category, 'vegetation');
  assert.equal(classifySpectralIndexDomain('NBR').category, 'burn_drought');
  assert.equal(classifySpectralIndexDomain('BSI').category, 'burn_drought');
  assert.equal(classifySpectralIndexDomain('NDSI').category, 'snow');
  assert.equal(classifySpectralIndexDomain('CUSTOM_XYZ').category, 'general');
});

test('computeDailySpectralEstimate responds monotonically to moisture and rainfall for NDWI', () => {
  const dry = computeDailySpectralEstimate(
    {
      date: '2026-11-01',
      soil_wetness_top: 0.12,
      soil_wetness_root: 0.18,
      precip_mm: 0,
      temp_max_c: 36,
      solar_mj_m2: 24,
    },
    'water',
    'NDWI'
  );
  const wet = computeDailySpectralEstimate(
    {
      date: '2026-11-02',
      soil_wetness_top: 0.82,
      soil_wetness_root: 0.78,
      precip_mm: 22,
      temp_max_c: 19,
      solar_mj_m2: 12,
    },
    'water',
    'NDWI'
  );

  assert.notEqual(dry, null);
  assert.notEqual(wet, null);
  assert.ok((wet as number) > (dry as number));
  assert.ok((dry as number) >= -1 && (wet as number) <= 1);
});

test('buildSpectralTimeSeries computes 30-day points, stats, positive delta, and valid yDomain', () => {
  const nasa = makeSampleNasaPower();
  const ndwiSeries = buildSpectralTimeSeries(nasa, 'NDWI');
  assert.ok(ndwiSeries !== null);
  assert.equal(ndwiSeries.indexName, 'NDWI');
  assert.equal(ndwiSeries.points.length, 12);
  assert.equal(ndwiSeries.points[0].shortDate, '01/11');
  assert.ok(ndwiSeries.stats.delta !== null && ndwiSeries.stats.delta > 0);
  assert.ok(ndwiSeries.yDomain[0] < ndwiSeries.yDomain[1]);

  const ndviSeries = buildSpectralTimeSeries(nasa, 'NDVI');
  assert.ok(ndviSeries !== null);
  assert.equal(ndviSeries.meta.category, 'vegetation');
  assert.notEqual(ndviSeries.stats.mean, ndwiSeries.stats.mean);
});

test('buildSpectralTimeSeries returns null when fewer than 2 valid NASA POWER points exist', () => {
  const emptyNasa: NasaPowerData = {
    source: 'NASA POWER',
    window: { start: '2026-11-01', end: '2026-11-02', days_with_data: 0 },
    summary: {
      mean_soil_wetness_top: null,
      mean_soil_wetness_root: null,
      latest_soil_wetness_root: null,
      total_precip_30d_mm: 0,
      mean_temp_max_c: null,
      peak_temp_max_c: null,
    },
    series: [
      {
        date: '2026-11-01',
        soil_wetness_top: null,
        soil_wetness_root: null,
        precip_mm: null,
        temp_max_c: null,
        solar_mj_m2: null,
      },
    ],
  };
  assert.equal(buildSpectralTimeSeries(emptyNasa, 'NDWI'), null);
});

test('buildSpectralTimeSeries keeps WRI, kNDVI, RVI, and BAI strictly non-negative with matching yDomain', () => {
  const nasa = makeSampleNasaPower();
  for (const idx of ['WRI', 'kNDVI', 'RVI', 'BAI']) {
    const res = buildSpectralTimeSeries(nasa, idx);
    assert.ok(res !== null);
    assert.ok(res.stats.min >= 0, `${idx} min should be >= 0, got ${res.stats.min}`);
    assert.ok(res.yDomain[0] >= 0, `${idx} yDomain[0] should be >= 0, got ${res.yDomain[0]}`);
    assert.ok(res.yDomain[1] >= res.stats.max, `${idx} yDomain[1] should contain max`);
  }
  const wri = buildSpectralTimeSeries(nasa, 'WRI')!;
  assert.ok(wri.stats.max > 0.5 && wri.stats.max <= 1.85);
});
