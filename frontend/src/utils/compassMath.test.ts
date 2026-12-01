import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAngleFromDialCenter,
  formatCardinalDirection,
  normalizeBearing,
} from './compassMath';

test('normalizeBearing wraps negative and >360 angles cleanly', () => {
  assert.equal(normalizeBearing(0), 0);
  assert.equal(normalizeBearing(360), 0);
  assert.equal(normalizeBearing(-15), 345);
  assert.equal(normalizeBearing(405), 45);
});

test('formatCardinalDirection maps azimuth degrees to French cardinals', () => {
  assert.equal(formatCardinalDirection(0), 'N');
  assert.equal(formatCardinalDirection(45), 'NE');
  assert.equal(formatCardinalDirection(90), 'E');
  assert.equal(formatCardinalDirection(180), 'S');
  assert.equal(formatCardinalDirection(270), 'O');
  assert.equal(formatCardinalDirection(315), 'NO');
});

test('computeAngleFromDialCenter calculates clockwise angle from North (top)', () => {
  assert.equal(computeAngleFromDialCenter(100, 50, 100, 100), 0);
  assert.equal(computeAngleFromDialCenter(150, 100, 100, 100), 90);
  assert.equal(computeAngleFromDialCenter(100, 150, 100, 100), 180);
  assert.equal(computeAngleFromDialCenter(50, 100, 100, 100), 270);
});
