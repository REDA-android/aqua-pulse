import test from 'node:test';
import assert from 'node:assert/strict';
import type { SoilMoistureHeatmapData } from '../types';
import {
  buildSoilHeatmapPixelBuffer,
  sampleBilinearWetness,
  soilWetnessToRgba,
} from './soilHeatmap';

const SAMPLE_GRID: SoilMoistureHeatmapData = {
  param: 'GWETTOP',
  param_label: 'Humidité de Surface (0–5 cm)',
  date: '2026-11-24',
  bbox: [-9, 30, -7, 32],
  lats: [30, 31, 32],
  lons: [-9, -8, -7],
  values: [
    [0.1, 0.2, 0.3],
    [0.4, 0.6, 0.8],
    [0.5, 0.7, 0.9],
  ],
  point_count: 9,
  stats: { min: 0.1, max: 0.9, mean: 0.5 },
  source: 'NASA POWER',
};

test('soilWetnessToRgba maps dry soil to warm crimson/orange and saturated soil to cobalt blue', () => {
  const dry = soilWetnessToRgba(0.0);
  const mid = soilWetnessToRgba(0.5);
  const wet = soilWetnessToRgba(1.0);

  assert.ok(dry[0] > dry[2], 'dry soil should be red-dominant');
  assert.ok(wet[2] > wet[0], 'wet soil should be blue-dominant');
  assert.ok(mid[1] > 150, 'mid wetness should have bright green/yellow/teal component');
  assert.equal(wet[3], 212);
});

test('sampleBilinearWetness interpolates smoothly between NASA POWER grid cells', () => {
  assert.ok(Math.abs((sampleBilinearWetness(SAMPLE_GRID, 31, -8) ?? 0) - 0.6) < 1e-6);
  // Midpoint between 0.1 (30,-9), 0.2 (30,-8), 0.4 (31,-9), 0.6 (31,-8) -> 0.325
  const center = sampleBilinearWetness(SAMPLE_GRID, 30.5, -8.5);
  assert.ok(center !== null && Math.abs(center - 0.325) < 1e-6);
});

test('buildSoilHeatmapPixelBuffer produces valid Mercator-aligned RGBA pixels with soft edges', () => {
  const buf = buildSoilHeatmapPixelBuffer(SAMPLE_GRID, 32, 32);
  assert.equal(buf.length, 32 * 32 * 4);
  // Center pixel (16, 16) should be opaque (> 150 alpha)
  const centerAlpha = buf[(16 * 32 + 16) * 4 + 3];
  assert.ok(centerAlpha >= 180);
  // Top-left corner (0, 0) fades smoothly to 0 alpha
  assert.equal(buf[3], 0);
});
