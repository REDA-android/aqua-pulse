import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGeeScript } from './geeExecutor.ts';

test('parseGeeScript extracts coordinates, dataset, zoom, palette, and AlphaEarth mode', () => {
  const script = `
var point = ee.Geometry.Point([-7.99123, 31.63456]);
var embeddings = ee.ImageCollection('GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL');
var cosineDrift = ee.Image.constant(1).subtract(embY1.multiply(embY2).reduce(ee.Reducer.sum()));
Map.centerObject(point, 13);
Map.addLayer(cosineDrift, {min: 0.0, max: 0.35, palette: ['#0f172a', '#0284c7', '#ef4444']}, 'AlphaEarth 64D Drift');
`;
  const parsed = parseGeeScript(script, 0, 0);
  assert.equal(parsed.lat, 31.63456);
  assert.equal(parsed.lon, -7.99123);
  assert.equal(parsed.zoom, 13);
  assert.equal(parsed.datasetId, 'GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL');
  assert.equal(parsed.inferredMode, 'alphaearth');
  assert.equal(parsed.layerName, 'AlphaEarth 64D Drift');
  assert.deepEqual(parsed.palette, ['#0f172a', '#0284c7', '#ef4444']);
});

test('parseGeeScript detects normalizedDifference NDVI and fallback coords', () => {
  const script = `
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED');
var ndvi = s2.first().normalizedDifference(['B8', 'B4']);
Map.addLayer(ndvi, {min: -0.2, max: 0.8}, 'NDVI S2 Custom');
`;
  const parsed = parseGeeScript(script, 33.57, -7.58);
  assert.equal(parsed.lat, 33.57);
  assert.equal(parsed.lon, -7.58);
  assert.equal(parsed.inferredMode, 'spectral');
  assert.equal(parsed.spectralIndex, 'NDVI');
  assert.equal(parsed.layerName, 'NDVI S2 Custom');
});

test('parseGeeScript detects MODIS LST thermal and SMAP soil datasets', () => {
  const lst = parseGeeScript(`ee.ImageCollection('MODIS/061/MOD11A2')`, 31.6, -8.0);
  assert.equal(lst.inferredMode, 'lst');

  const smap = parseGeeScript(`ee.ImageCollection('NASA/SMAP/SPL4SMGP/007')`, 31.6, -8.0);
  assert.equal(smap.inferredMode, 'smap');
});
