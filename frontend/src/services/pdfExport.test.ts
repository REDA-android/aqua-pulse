import test from 'node:test';
import assert from 'node:assert/strict';
import type { AnalysisResponse } from '../types';
import { buildHydricPdfDocument, pdfSafe } from './pdfExport';

function makeSampleAnalysis(): AnalysisResponse {
  const series = Array.from({ length: 12 }, (_, i) => ({
    date: `2026-11-${String(i + 10).padStart(2, '0')}`,
    soil_wetness_top: 0.32 + (i % 4) * 0.04,
    soil_wetness_root: 0.4 + (i % 3) * 0.03,
    precip_mm: i % 5 === 0 ? 6.5 : 0.2,
    temp_max_c: 22 + (i % 4),
    solar_mj_m2: 14.5,
  }));

  return {
    location: {
      name: 'Marrakech, Maroc',
      latitude: 31.63,
      longitude: -7.99,
      radius_m: 2000,
      spectral_index: 'NDWI',
      threshold: 0.05,
    },
    risk: {
      score: 52,
      level: 'MODERATE',
      label: 'Vigilance Hydrique Modérée',
      factors: [
        { name: 'Déficit Hydrique 7j', value: '-18 mm', contribution: 24, max: 40 },
        { name: 'Humidité Sol Racinaire', value: '42%', contribution: 18, max: 35 },
      ],
    },
    nasa_power: {
      source: 'NASA POWER',
      window: { start: '2026-10-30', end: '2026-11-21', days_with_data: 12 },
      summary: {
        mean_soil_wetness_top: 0.36,
        mean_soil_wetness_root: 0.42,
        latest_soil_wetness_root: 0.43,
        total_precip_30d_mm: 14.2,
        mean_temp_max_c: 23.4,
        peak_temp_max_c: 27.1,
      },
      series,
    },
    weathernext: {
      source: 'Open-Meteo',
      timezone: 'Africa/Casablanca',
      elevation_m: 454,
      summary: {
        total_precip_7d_mm: 2.5,
        total_et0_7d_mm: 24.5,
        net_water_balance_7d_mm: -22.0,
        max_temp_7d_c: 26.2,
        max_wind_7d_kmh: 19,
        mean_soil_moisture_top_m3: 0.18,
        mean_relative_humidity_pct: 48,
      },
      series: [
        {
          date: '2026-11-29',
          temp_max_c: 25,
          temp_min_c: 11,
          precip_mm: 0,
          et0_mm: 3.6,
          water_balance_mm: -3.6,
          wind_max_kmh: 16,
        },
      ],
    },
    alphaearth_gee: {
      mode: 'live_nasa_gibs',
      dataset_id: 'GIBS',
      years: [2024],
      radius_m: 2000,
      mean_cosine_drift: null,
      p90_cosine_drift: null,
      tile_url: null,
      ndwi_tile_url: null,
      smap_soil_tile_url: '',
      ndvi_tile_url: '',
      lst_tile_url: '',
      status_message: '',
      gee_editor_script: '',
    },
    gemma_advisor: {
      engine: 'Orbis Deterministic',
      mode: 'deterministic_ready',
      brief: 'Analyser les formations rocheuses et la couverture spectrale de la zone.',
    },
    earth_science: null,
  };
}

test('pdfSafe normalizes unicode arrows and dashes cleanly', () => {
  assert.equal(pdfSafe('2026-11-01 → 2026-11-30 · œuvre — test'), '2026-11-01 -> 2026-11-30 | oeuvre - test');
});

test('buildHydricPdfDocument compiles analysis, active spectral index, and trend charts into valid PDF bytes', () => {
  const doc = buildHydricPdfDocument(makeSampleAnalysis(), {
    activeSpectralIndex: 'SAVI',
    compareMode: true,
    compareRightIndex: 'NDWI',
    spectralScope: 'zone',
  });

  const arrayBuf = doc.output('arraybuffer');
  const rawPdf = Buffer.from(arrayBuf).toString('latin1');
  assert.ok(arrayBuf.byteLength > 2000, 'generated PDF should contain structured pages and charts');
  assert.ok(doc.getNumberOfPages() >= 1);
  assert.ok(rawPdf.includes('ORBIS'), 'PDF should contain ORBIS header branding');
  assert.ok(rawPdf.includes('Orbis'), 'PDF should contain Orbis footer branding');
  assert.ok(!rawPdf.includes('AQUA-PULSE'), 'PDF should no longer contain AQUA-PULSE branding');
});
