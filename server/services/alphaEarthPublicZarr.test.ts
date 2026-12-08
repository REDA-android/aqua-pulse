import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AEF_INDEX_FOOTER_BYTES,
  colorizeDrift,
  colorizeRgb64D,
  colorizeSimilarity,
  dequantizeAefInt8,
  latLonToAefGrid,
  parseZarrShardIndex,
  tilePixelToLatLon,
  yearToTimeIndex,
} from './alphaEarthPublicZarr.ts';

test('yearToTimeIndex maps 2017..2025 to 0..8 and clamps out-of-range inputs', () => {
  assert.equal(yearToTimeIndex(2017), 0);
  assert.equal(yearToTimeIndex(2024), 7);
  assert.equal(yearToTimeIndex(2025), 8);
  assert.equal(yearToTimeIndex(2010), 0);
  assert.equal(yearToTimeIndex(2030), 8);
});

test('latLonToAefGrid resolves Marrakech coordinates into valid shard/chunk/pixel indices', () => {
  const g = latLonToAefGrid(31.63, -7.99);
  assert.ok(g);
  assert.equal(g.sx, 467);
  assert.equal(g.sy, 141);
  assert.equal(g.ix, 7);
  assert.equal(g.iy, 7);
  assert.equal(g.px, 191);
  assert.equal(g.py, 156);
  assert.equal(latLonToAefGrid(89.5, 0), null);
});

test('dequantizeAefInt8 decodes signed-square int8 values and handles nodata -128', () => {
  assert.equal(dequantizeAefInt8(-128), null);
  assert.equal(dequantizeAefInt8(0), 0);
  assert.ok(Math.abs((dequantizeAefInt8(127) ?? 0) - 0.99217) < 1e-4);
  assert.ok(Math.abs((dequantizeAefInt8(-64) ?? 0) - -0.25198) < 1e-4);
});

test('parseZarrShardIndex decodes valid offsets and UINT64_MAX empty entries', () => {
  const footer = Buffer.alloc(AEF_INDEX_FOOTER_BYTES);
  footer.fill(0xff);
  footer.writeBigUInt64LE(1024n, 16); // entry 1 offset
  footer.writeBigUInt64LE(4096n, 24); // entry 1 len
  const entries = parseZarrShardIndex(footer);
  assert.equal(entries.length, 256);
  assert.equal(entries[0].offset, -1);
  assert.equal(entries[0].length, 0);
  assert.equal(entries[1].offset, 1024);
  assert.equal(entries[1].length, 4096);
});

test('tilePixelToLatLon and colorizers produce bounded RGBA outputs', () => {
  const center = tilePixelToLatLon(13, 3914, 3334, 128, 128);
  assert.ok(center.lat > 31 && center.lat < 32.5);
  assert.ok(center.lon > -8.5 && center.lon < -7.5);

  const rgb = colorizeRgb64D(-0.3, 0, 0.3);
  assert.deepEqual(rgb, [0, 128, 255, 232]);

  const driftLow = colorizeDrift(0.01);
  const driftHigh = colorizeDrift(0.35);
  assert.equal(driftLow[3], 150);
  assert.equal(driftHigh[0], 239);

  const simHigh = colorizeSimilarity(1.0);
  assert.equal(simHigh[0], 253);
  assert.equal(simHigh[1], 224);
});
