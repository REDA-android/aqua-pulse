import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampUnit,
  easeOutExpo,
  easeOutCubic,
  interpolateMetric,
  formatAnimatedMetric,
  computeSpotlightCoords,
  resolvePlatformShortcut,
  resolveMetricAnimationDuration,
  resolveMorphReducedMotion,
} from './appUiMotion';

test('clampUnit bounds values safely including NaN/Infinity', () => {
  assert.equal(clampUnit(-0.5), 0);
  assert.equal(clampUnit(1.7), 1);
  assert.equal(clampUnit(0.42), 0.42);
  assert.equal(clampUnit(Number.NaN), 0);
  assert.equal(clampUnit(Number.POSITIVE_INFINITY), 0);
});

test('easeOutExpo and easeOutCubic start at 0, end at 1, and increase monotonically', () => {
  assert.equal(easeOutExpo(0), 0);
  assert.equal(easeOutExpo(1), 1);
  assert.ok(easeOutExpo(0.5) > 0.9);
  assert.ok(easeOutExpo(0.25) < easeOutExpo(0.5));

  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.ok(easeOutCubic(0.5) > 0.8);
});

test('interpolateMetric smoothly settles between numeric KPIs', () => {
  assert.equal(interpolateMetric(0, 100, 0), 0);
  assert.equal(interpolateMetric(0, 100, 1), 100);
  const mid = interpolateMetric(10, 50, 0.5);
  assert.ok(mid > 45 && mid < 50);
  assert.equal(interpolateMetric(Number.NaN, 42, 0.5), 42);
  assert.equal(interpolateMetric(10, Number.NaN, 0.5), 0);
});

test('formatAnimatedMetric handles signs, decimals, negative zero, and non-finite inputs', () => {
  assert.equal(formatAnimatedMetric(273), '273');
  assert.equal(formatAnimatedMetric(12.46, { decimals: 1, signed: true, suffix: ' mm' }), '+12.5 mm');
  assert.equal(formatAnimatedMetric(-0.001, { decimals: 1, signed: true }), '0.0');
  assert.equal(formatAnimatedMetric(-8.2, { decimals: 1, signed: true }), '-8.2');
  assert.equal(formatAnimatedMetric(Number.NaN), '—');
});

test('computeSpotlightCoords normalizes pointer position inside card bounds', () => {
  const rect = { left: 100, top: 200, width: 200, height: 100 };
  const center = computeSpotlightCoords(200, 250, rect);
  assert.equal(center.xPct, 50);
  assert.equal(center.yPct, 50);
  assert.equal(center.radialNorm, 0);

  const corner = computeSpotlightCoords(100, 200, rect);
  assert.equal(corner.xPct, 0);
  assert.equal(corner.yPct, 0);
  assert.equal(corner.radialNorm, 1);

  const clamped = computeSpotlightCoords(999, -50, rect);
  assert.equal(clamped.xPct, 100);
  assert.equal(clamped.yPct, 0);
});

test('resolvePlatformShortcut returns Apple glyph on macOS and Ctrl K elsewhere', () => {
  assert.equal(resolvePlatformShortcut('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), '⌘K');
  assert.equal(resolvePlatformShortcut('MacIntel'), '⌘K');
  assert.equal(resolvePlatformShortcut('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Ctrl K');
  assert.equal(resolvePlatformShortcut('Linux x86_64'), 'Ctrl K');
  assert.equal(resolvePlatformShortcut(undefined), 'Ctrl K');
});

test('resolveMetricAnimationDuration and resolveMorphReducedMotion respect lite tier and reduced motion', () => {
  assert.equal(resolveMetricAnimationDuration(450, 'high', false), 450);
  assert.equal(resolveMetricAnimationDuration(450, 'lite', false), 0);
  assert.equal(resolveMetricAnimationDuration(450, 'high', true), 0);
  assert.equal(resolveMetricAnimationDuration(2500, 'high', false), 1200);

  assert.equal(resolveMorphReducedMotion('high'), 'user');
  assert.equal(resolveMorphReducedMotion('lite'), 'always');
});
