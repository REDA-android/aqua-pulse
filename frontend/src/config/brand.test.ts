import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_BRAND,
  buildAoiGeoJsonFilename,
  buildAoiStatsCsvFilename,
  buildLabDatasetFilename,
  buildPdfReportFilename,
} from './brand';

test('APP_BRAND exposes TERRA-PULSE identity while preserving subtitle', () => {
  assert.equal(APP_BRAND.name, 'TERRA-PULSE');
  assert.equal(APP_BRAND.initials, 'TP');
  assert.equal(APP_BRAND.subtitleFr, 'Intelligence hydrique spatiale');
  assert.equal(APP_BRAND.documentTitle, 'TERRA-PULSE — Spatial Hydric Intelligence');
  assert.ok(!APP_BRAND.name.includes('AQUA'));
});

test('export filename builders use TERRA-PULSE prefixes and sanitize input', () => {
  assert.equal(
    buildPdfReportFilename('Barrage Al Massira (Maroc)', '2026-12-06'),
    'TERRA-PULSE_Barrage_Al_Massira_Maroc_2026-12-06.pdf'
  );
  assert.equal(
    buildAoiGeoJsonFilename('Parcelle Nord #4'),
    'terra-pulse-parcelle-nord-4.geojson'
  );
  assert.equal(
    buildAoiStatsCsvFilename('Bassin Étang', 'NDVI'),
    'terra-pulse-stats-bassin-etang-NDVI.csv'
  );
  assert.equal(
    buildLabDatasetFilename(1733500000000, 'csv'),
    'terrapulse_dataset_1733500000000.csv'
  );
});
