import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampSplitPct,
  computeLeafletSplitPolygons,
  computeSplitPctFromPointer,
  DEFAULT_SPLIT_PCT,
  MAX_SPLIT_PCT,
  MIN_SPLIT_PCT,
  nudgeSplitPct,
  pickDefaultCompareIndex,
} from './spectralCompare';

test('clampSplitPct keeps split ratio safely inside draggable bounds', () => {
  assert.equal(clampSplitPct(50), 50);
  assert.equal(clampSplitPct(-10), MIN_SPLIT_PCT);
  assert.equal(clampSplitPct(120), MAX_SPLIT_PCT);
  assert.equal(clampSplitPct(Number.NaN), DEFAULT_SPLIT_PCT);
});

test('computeSplitPctFromPointer converts pointer clientX to clamped viewport percentage', () => {
  assert.equal(computeSplitPctFromPointer(500, 0, 1000), 50);
  assert.equal(computeSplitPctFromPointer(250, 100, 500), 30);
  assert.equal(computeSplitPctFromPointer(0, 100, 500), MIN_SPLIT_PCT);
  assert.equal(computeSplitPctFromPointer(999, 100, 500), MAX_SPLIT_PCT);
  assert.equal(computeSplitPctFromPointer(200, 0, 0), DEFAULT_SPLIT_PCT);
});

test('nudgeSplitPct supports keyboard slider increments within bounds', () => {
  assert.equal(nudgeSplitPct(50, -5), 45);
  assert.equal(nudgeSplitPct(50, 10), 60);
  assert.equal(nudgeSplitPct(8, -10), MIN_SPLIT_PCT);
  assert.equal(nudgeSplitPct(92, 10), MAX_SPLIT_PCT);
});

test('pickDefaultCompareIndex guarantees two distinct spectral indices', () => {
  assert.equal(pickDefaultCompareIndex('NDWI'), 'NDVI');
  assert.equal(pickDefaultCompareIndex('NDVI'), 'NDWI');
  assert.equal(pickDefaultCompareIndex('MNDWI'), 'NDWI');
  assert.equal(pickDefaultCompareIndex('NDWI', 'NBR'), 'NBR');
  assert.equal(pickDefaultCompareIndex('NDWI', 'NDWI'), 'NDVI');
});

test('computeLeafletSplitPolygons computes exact polygons even with negative pan offsets', () => {
  const res = computeLeafletSplitPolygons({ x: -320, y: -140 }, { x: 1120, y: 760 }, 400);
  assert.equal(res.leftClipPath, 'polygon(-320px -140px, 400px -140px, 400px 760px, -320px 760px)');
  assert.equal(res.rightClipPath, 'polygon(400px -140px, 1120px -140px, 1120px 760px, 400px 760px)');
  assert.equal(res.leftRectClip, 'rect(-140px, 400px, 760px, -320px)');
  assert.equal(res.rightRectClip, 'rect(-140px, 1120px, 760px, 400px)');
});

test('computeLeafletSplitPolygons clamps clipX inside viewport bounds', () => {
  const res = computeLeafletSplitPolygons({ x: 0, y: 0 }, { x: 1000, y: 800 }, 1500);
  assert.equal(res.leftClipPath, 'polygon(0px 0px, 1000px 0px, 1000px 800px, 0px 800px)');
  assert.equal(res.rightClipPath, 'polygon(1000px 0px, 1000px 0px, 1000px 800px, 1000px 800px)');
});
