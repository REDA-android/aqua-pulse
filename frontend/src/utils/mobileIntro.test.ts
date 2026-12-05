import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOBILE_SPLASH_EXIT_MS,
  MOBILE_SPLASH_HOLD_MS,
  MOBILE_SPLASH_REDUCED_EXIT_MS,
  MOBILE_SPLASH_REDUCED_HOLD_MS,
  getMobileSplashTimings,
  shouldShowMobileSplashOnInit,
} from './mobileIntro';

test('never activates splash screen on desktop or tablet', () => {
  assert.equal(shouldShowMobileSplashOnInit({ isPhone: false }), false);
  assert.equal(
    shouldShowMobileSplashOnInit({ isPhone: false, search: '?splash=1' }),
    false
  );
  assert.equal(
    shouldShowMobileSplashOnInit({ isPhone: false, search: '?autostart=0' }),
    false
  );
});

test('shows splash screen on phone launch unless autostart=1 is provided', () => {
  assert.equal(shouldShowMobileSplashOnInit({ isPhone: true }), true);
  assert.equal(
    shouldShowMobileSplashOnInit({ isPhone: true, search: '' }),
    true
  );
  assert.equal(
    shouldShowMobileSplashOnInit({ isPhone: true, search: '?autostart=1' }),
    false
  );
  assert.equal(
    shouldShowMobileSplashOnInit({ isPhone: true, search: '?foo=bar&autostart=1' }),
    false
  );
});

test('returns standard and reduced-motion splash durations cleanly', () => {
  assert.deepEqual(getMobileSplashTimings(false), {
    holdMs: MOBILE_SPLASH_HOLD_MS,
    exitMs: MOBILE_SPLASH_EXIT_MS,
  });
  assert.deepEqual(getMobileSplashTimings(true), {
    holdMs: MOBILE_SPLASH_REDUCED_HOLD_MS,
    exitMs: MOBILE_SPLASH_REDUCED_EXIT_MS,
  });
});
