import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_BRAND,
  buildAoiGeoJsonFilename,
  buildAoiStatsCsvFilename,
  buildLabDatasetFilename,
  buildPdfReportFilename,
} from './brand';

test('APP_BRAND exposes Orbis planetary and geological identity without water/legacy branding', () => {
  assert.equal(APP_BRAND.name, 'Orbis');
  assert.equal(APP_BRAND.initials, 'OB');
  assert.equal(APP_BRAND.subtitleFr, 'Géosciences & observation planétaire');
  assert.equal(APP_BRAND.documentTitle, 'Orbis — Planetary & Geological Intelligence');
  assert.ok(!APP_BRAND.name.includes('AQUA'));
  assert.ok(!APP_BRAND.name.includes('TERRA'));
});

test('export filename builders use Orbis prefixes and sanitize input', () => {
  assert.equal(
    buildPdfReportFilename('Structure de Richat (Mauritanie)', '2026-12-06'),
    'Orbis_Structure_de_Richat_Mauritanie_2026-12-06.pdf'
  );
  assert.equal(
    buildAoiGeoJsonFilename('Haut Atlas Nord #4'),
    'orbis-haut-atlas-nord-4.geojson'
  );
  assert.equal(
    buildAoiStatsCsvFilename('Massif Anti-Atlas', 'NDVI'),
    'orbis-stats-massif-anti-atlas-NDVI.csv'
  );
  assert.equal(
    buildLabDatasetFilename(1733500000000, 'csv'),
    'orbis_dataset_1733500000000.csv'
  );
});
