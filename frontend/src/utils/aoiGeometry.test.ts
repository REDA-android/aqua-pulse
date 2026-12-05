import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAoiGeoJsonExport,
  buildQuickSquareAoi,
  buildRectangleAoi,
  buildZonalStatsCsv,
  parseGeoJsonToAoi,
} from './aoiGeometry';
import type { ZonalStatsResult } from '../types';

test('buildQuickSquareAoi and buildRectangleAoi compute accurate geodesic area and perimeter', () => {
  const sq = buildQuickSquareAoi(31.63, -7.99, 2, 'Barrage Lalla Takerkoust');
  assert.ok(sq);
  // 4km x 4km ≈ 16 km² ≈ 1600 ha
  assert.ok(sq.areaKm2 > 14 && sq.areaKm2 < 18, `Unexpected square area: ${sq.areaKm2}`);
  assert.ok(sq.perimeterKm > 15 && sq.perimeterKm < 17, `Unexpected perimeter: ${sq.perimeterKm}`);
  assert.equal(sq.ring.length, 5);

  const rect = buildRectangleAoi({ lat: 31.6, lon: -8.02 }, { lat: 31.62, lon: -8.0 });
  assert.ok(rect);
  assert.equal(rect.source, 'drawn_rectangle');
  assert.ok(rect.areaHa > 350 && rect.areaHa < 500);
});

test('parseGeoJsonToAoi round-trips exported GeoJSON and embeds zonal stats cleanly', () => {
  const aoi = buildQuickSquareAoi(33.57, -7.58, 1.5, 'Parcelle Nord');
  assert.ok(aoi);

  const mockZonal: ZonalStatsResult = {
    index: 'NDVI',
    long_name: 'Normalized Difference Vegetation Index',
    domain: 'vegetation',
    sensor: 'sentinel-2-l2a',
    expression: '(B08-B04)/(B08+B04)',
    scene_id: 'S2B_TEST',
    scene_date: '2026-04-10',
    cloud_cover_pct: 4.2,
    tile_url: 'https://example.com/tile/{z}/{x}/{y}.webp',
    legend: {
      left: 'Sol nu',
      mid: 'Épars',
      right: 'Dense',
      meaning: 'Végétation',
      rescale: '-0.1,0.85',
      gradient: 'linear-gradient(to right, red, green)',
    },
    geometry: {
      area_m2: 9000000,
      area_ha: 900,
      area_km2: 9,
      perimeter_km: 12,
      centroid: aoi.centroid,
      bbox: aoi.bbox,
      vertex_count: 4,
    },
    stats: {
      min: -0.05,
      p10: 0.12,
      median: 0.44,
      mean: 0.41,
      p90: 0.68,
      max: 0.81,
      std: 0.14,
      valid_pixels: 85000,
      valid_percent: 98.4,
    },
    histogram: [{ label: '0.4', start: 0.3, end: 0.5, count: 42000 }],
    source: 'Planetary Computer',
  };

  const geojsonStr = buildAoiGeoJsonExport(aoi, mockZonal);
  const parsedBack = parseGeoJsonToAoi(geojsonStr);
  assert.ok(parsedBack);
  assert.equal(parsedBack.name, 'Parcelle Nord');
  assert.equal(parsedBack.ring.length, 5);

  const csv = buildZonalStatsCsv(aoi, mockZonal);
  assert.ok(csv.includes('Indice Spectral,NDVI'));
  assert.ok(csv.includes('Moyenne,0.41'));
  assert.ok(csv.includes('Pixels valides,85000'));
});
