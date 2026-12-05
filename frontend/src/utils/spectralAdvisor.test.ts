import test from 'node:test';
import assert from 'node:assert/strict';
import type { AnalysisResponse } from '../types';
import {
  computeLeafletZoneCircleClip,
  computeZoneLatLngBounds,
  getSpectralLegendSpec,
  recommendSpectralIndex,
} from './spectralAdvisor';

function makeBaseAnalysis(overrides: Partial<AnalysisResponse> = {}): AnalysisResponse {
  return {
    location: {
      name: 'Zone Test',
      latitude: 31.63,
      longitude: -7.99,
      radius_m: 2000,
    },
    risk: {
      score: 48,
      level: 'MODERATE',
      label: 'Vigilance Hydrique Modérée',
      factors: [],
    },
    nasa_power: {
      source: 'NASA POWER',
      window: { start: '2026-10-30', end: '2026-11-28', days_with_data: 30 },
      summary: {
        mean_soil_wetness_top: 0.5,
        mean_soil_wetness_root: 0.52,
        latest_soil_wetness_root: 0.52,
        total_precip_30d_mm: 24,
        mean_temp_max_c: 22,
        peak_temp_max_c: 26,
      },
      series: [],
    },
    weathernext: {
      source: 'Open-Meteo',
      timezone: 'UTC',
      elevation_m: 450,
      summary: {
        total_precip_7d_mm: 4,
        total_et0_7d_mm: 18,
        net_water_balance_7d_mm: -14,
        max_temp_7d_c: 24,
        max_wind_7d_kmh: 18,
        mean_soil_moisture_top_m3: 0.22,
        mean_relative_humidity_pct: 55,
      },
      series: [],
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
      engine: 'deterministic',
      mode: 'deterministic_ready',
      brief: '',
    },
    earth_science: null,
    ...overrides,
  };
}

test('recommendSpectralIndex suggests NDWI near water bodies and wetlands', () => {
  const lake = makeBaseAnalysis({
    location: { name: 'Barrage Bin El Ouidane, Maroc', latitude: 32.1, longitude: -6.46, radius_m: 2000 },
  });
  const res = recommendSpectralIndex(lake);
  assert.equal(res.index, 'NDWI');
  assert.equal(res.confidence, 'haute');

  const wetland = makeBaseAnalysis({
    nasa_power: {
      ...makeBaseAnalysis().nasa_power,
      summary: {
        ...makeBaseAnalysis().nasa_power.summary,
        latest_soil_wetness_root: 0.82,
        total_precip_30d_mm: 95,
      },
    },
  });
  assert.equal(recommendSpectralIndex(wetland).index, 'NDWI');
});

test('recommendSpectralIndex suggests BSI for arid sandy bare soils and NBR for extreme thermal stress', () => {
  const arid = makeBaseAnalysis({
    nasa_power: {
      ...makeBaseAnalysis().nasa_power,
      summary: {
        ...makeBaseAnalysis().nasa_power.summary,
        latest_soil_wetness_root: 0.21,
        total_precip_30d_mm: 4,
      },
    },
    earth_science: {
      coordinates: { latitude: 31.63, longitude: -7.99 },
      fetched_at: '2026-11-29T00:00:00Z',
      soilgrids: {
        status: 'live',
        source: 'SoilGrids',
        depth_label: '0-5cm',
        ph_h2o: 7.9,
        clay_pct: 14,
        sand_pct: 64,
        silt_pct: 22,
        organic_carbon_g_kg: 4,
        nitrogen_g_kg: 0.4,
        subsoil_ph_h2o: 8.1,
        texture_class: 'Sable limoneux',
      },
      usgs_seismic: {
        status: 'live',
        source: 'USGS',
        radius_km: 150,
        window_days: 30,
        event_count: 0,
        max_magnitude: null,
        events: [],
      },
      gbif_biodiversity: {
        status: 'live',
        source: 'GBIF',
        total_occurrences: 5,
        distinct_species_sampled: 3,
        kingdom_counts: { plantae: 2, animalia: 3, fungi: 0, other: 0 },
        top_species: [],
      },
      copernicus_esa: {
        status: 'live',
        source: 'Copernicus',
        latest_optical: null,
        latest_radar: null,
        recent_count: 0,
      },
    },
  });
  assert.equal(recommendSpectralIndex(arid).index, 'BSI');

  const hotCritical = makeBaseAnalysis({
    risk: { score: 84, level: 'CRITICAL', label: 'Critique', factors: [] },
    weathernext: {
      ...makeBaseAnalysis().weathernext,
      summary: {
        ...makeBaseAnalysis().weathernext.summary,
        max_temp_7d_c: 39.5,
        net_water_balance_7d_mm: -42,
      },
    },
  });
  assert.equal(recommendSpectralIndex(hotCritical).index, 'NBR');
});

test('recommendSpectralIndex suggests NDVI for healthy vegetation and NDMI for stressed vegetation', () => {
  const vegBase = makeBaseAnalysis({
    nasa_power: {
      ...makeBaseAnalysis().nasa_power,
      summary: {
        ...makeBaseAnalysis().nasa_power.summary,
        latest_soil_wetness_root: 0.58,
        total_precip_30d_mm: 65,
      },
    },
    earth_science: {
      coordinates: { latitude: 48.4, longitude: 2.7 },
      fetched_at: '2026-11-29T00:00:00Z',
      soilgrids: {
        status: 'live',
        source: 'SoilGrids',
        depth_label: '0-5cm',
        ph_h2o: 6.6,
        clay_pct: 22,
        sand_pct: 32,
        silt_pct: 46,
        organic_carbon_g_kg: 24,
        nitrogen_g_kg: 2.1,
        subsoil_ph_h2o: 6.8,
        texture_class: 'Limon argileux',
      },
      usgs_seismic: {
        status: 'live',
        source: 'USGS',
        radius_km: 150,
        window_days: 30,
        event_count: 0,
        max_magnitude: null,
        events: [],
      },
      gbif_biodiversity: {
        status: 'live',
        source: 'GBIF',
        total_occurrences: 80,
        distinct_species_sampled: 32,
        kingdom_counts: { plantae: 48, animalia: 28, fungi: 4, other: 0 },
        top_species: [],
      },
      copernicus_esa: {
        status: 'live',
        source: 'Copernicus',
        latest_optical: null,
        latest_radar: null,
        recent_count: 2,
      },
    },
  });
  assert.equal(recommendSpectralIndex(vegBase).index, 'NDVI');

  const stressedVeg = {
    ...vegBase,
    risk: { score: 64, level: 'HIGH' as const, label: 'Élevé', factors: [] },
  };
  assert.equal(recommendSpectralIndex(stressedVeg).index, 'NDMI');
});

test('getSpectralLegendSpec returns exact fullRange, midLabel, meaning, and thresholds for NDVI, NDWI, WRI, NBR, and unknown indices', () => {
  const ndvi = getSpectralLegendSpec('NDVI');
  assert.equal(ndvi.fullRange, '-1.0 à +1.0');
  assert.ok(ndvi.midLabel.length > 0 && ndvi.meaning.length > 0);
  assert.equal(ndvi.thresholds.length >= 3, true);

  const ndwi = getSpectralLegendSpec('NDWI');
  assert.equal(ndwi.fullRange, '-1.0 à +1.0');
  assert.ok(ndwi.thresholds.some((t) => t.label.includes('Eau libre')));

  const wri = getSpectralLegendSpec('WRI');
  assert.equal(wri.displayRange, '0.35 à 1.45');
  assert.ok(wri.minLabel.includes('0.35'));

  const nbr = getSpectralLegendSpec('NBR');
  assert.equal(nbr.displayRange, '-0.35 à +0.65');
  assert.ok(nbr.meaning.includes('Vert'));

  const custom = getSpectralLegendSpec('CUSTOM_WATER');
  assert.equal(custom.index, 'CUSTOM_WATER');
  assert.equal(custom.thresholds.length, 3);
});

test('computeLeafletZoneCircleClip and computeZoneLatLngBounds produce valid geometry', () => {
  const clip = computeLeafletZoneCircleClip({ x: 320, y: 240 }, { x: 400, y: 240 });
  assert.equal(clip, 'circle(80px at 320px 240px)');

  const tiny = computeLeafletZoneCircleClip({ x: 100, y: 100 }, { x: 104, y: 100 }, 28);
  assert.equal(tiny, 'circle(28px at 100px 100px)');

  const [[south, west], [north, east]] = computeZoneLatLngBounds(31.63, -7.99, 2000);
  assert.ok(south < 31.63 && north > 31.63);
  assert.ok(west < -7.99 && east > -7.99);
});
