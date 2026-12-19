import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePhoneNavMetrics,
  computePhoneTopBarLayout,
  computeStudioScrollHidden,
  getPhoneBarMotionTarget,
  getPhoneFabMotionTarget,
  resolvePhoneBarMode,
  shouldCollapseFromSwipe,
} from './mobileNavBehavior';

test('computePhoneNavMetrics keeps compact phone sticky chrome slim and >= 44px touch targets', () => {
  const small = computePhoneNavMetrics(360, 667);
  assert.equal(small.isCompactPhone, true);
  assert.equal(small.isTinyPhone, false);
  assert.ok(small.tabHeightPx >= 44);
  assert.ok(small.fabSizePx >= 44);
  assert.equal(small.barHeightPx, 48);
  assert.equal(small.barBottomOffsetPx, 10);
  assert.equal(small.overlayBottomPx, 66);

  // Top header (44px) + bottom bar (48px) stays <= 15% of 667px (100.05px)
  assert.ok(44 + small.barHeightPx <= 667 * 0.15);

  const regular = computePhoneNavMetrics(390, 844);
  assert.equal(regular.isCompactPhone, false);
  assert.equal(regular.isLandscapePhone, false);
  assert.equal(regular.barHeightPx, 50);
  assert.equal(regular.barBottomOffsetPx, 12);

  const landscape = computePhoneNavMetrics(844, 390);
  assert.equal(landscape.isLandscapePhone, true);
  assert.equal(landscape.isCompactPhone, true);
  assert.equal(landscape.barBottomOffsetPx, 6);
  assert.equal(landscape.tabHeightPx, 40);
});

test('computePhoneTopBarLayout adapts Search, 3D, Eco, and Connection across phone screens', () => {
  const se = computePhoneTopBarLayout(320, 568);
  assert.equal(se.isUltraNarrow, true);
  assert.equal(se.showEcoInTopBar, false);
  assert.equal(se.showAuthLabelInTopBar, false);
  assert.equal(se.searchPlaceholder, 'Lieu...');

  const android = computePhoneTopBarLayout(360, 740);
  assert.equal(android.isUltraNarrow, false);
  assert.equal(android.showEcoInTopBar, true);
  assert.equal(android.showAuthLabelInTopBar, false);

  const proMax = computePhoneTopBarLayout(430, 932);
  assert.equal(proMax.showEcoInTopBar, true);
  assert.equal(proMax.showAuthLabelInTopBar, true);
  assert.equal(proMax.searchPlaceholder, 'Rechercher lieu, GPS...');

  const rotated = computePhoneTopBarLayout(844, 390);
  assert.equal(rotated.isLandscape, true);
  assert.equal(rotated.showAuthLabelInTopBar, true);
});

test('resolvePhoneBarMode collapses to minimized circular mode and retracts only for AOI/fullscreen', () => {
  const base = {
    isMapView: true,
    voiceFullscreenActive: false,
    splashActive: false,
    basemapPickerOpen: false,
    mapSheetExpanded: false,
    aoiDrawModeActive: false,
    isMapInteracting: false,
    userMinimized: false,
    studioScrolledDown: false,
    activeTab: 'telemetry' as const,
  };

  assert.equal(resolvePhoneBarMode(base), 'expanded');
  assert.equal(resolvePhoneBarMode({ ...base, aoiDrawModeActive: true }), 'retracted');
  assert.equal(resolvePhoneBarMode({ ...base, userMinimized: true }), 'minimized');
  assert.equal(
    resolvePhoneBarMode({ ...base, userMinimized: true, mapSheetExpanded: true }),
    'expanded'
  );
  assert.equal(resolvePhoneBarMode({ ...base, voiceFullscreenActive: true }), 'retracted');
});

test('resolvePhoneBarMode collapses studio view scrolling into minimized circular button', () => {
  const studio = {
    isMapView: false,
    voiceFullscreenActive: false,
    splashActive: false,
    basemapPickerOpen: false,
    mapSheetExpanded: false,
    aoiDrawModeActive: false,
    isMapInteracting: true,
    userMinimized: false,
    studioScrolledDown: false,
    activeTab: 'catalog' as const,
  };

  assert.equal(resolvePhoneBarMode(studio), 'expanded');
  assert.equal(resolvePhoneBarMode({ ...studio, studioScrolledDown: true }), 'minimized');
  assert.equal(resolvePhoneBarMode({ ...studio, userMinimized: true }), 'minimized');
  assert.equal(
    resolvePhoneBarMode({ ...studio, activeTab: 'assistant', studioScrolledDown: true }),
    'expanded'
  );
});

test('computeStudioScrollHidden collapses on downward scroll, stays collapsed at bottom, and shows on upward scroll or top', () => {
  assert.equal(computeStudioScrollHidden(0, 40, 500, 1200, false, 'down'), true);
  assert.equal(computeStudioScrollHidden(0, 18, 500, 1200, false, 'down'), true);
  // Stays collapsed at scroll bottom (e.g., reaching "Charger plus" button)
  assert.equal(computeStudioScrollHidden(400, 695, 500, 1200, true, 'down'), true);
  // Ignores tiny bottom bounce (< 28px upward)
  assert.equal(computeStudioScrollHidden(695, 680, 500, 1200, true, 'up'), true);
  // Expands on deliberate upward scroll (>= 28px) or returning near top
  assert.equal(computeStudioScrollHidden(120, 88, 500, 1200, true, 'up'), false);
  assert.equal(computeStudioScrollHidden(120, 10, 500, 1200, true, 'up'), false);
  assert.equal(computeStudioScrollHidden(0, 20, 500, 520, false, 'down'), false);
});

test('shouldCollapseFromSwipe recognizes clear downward swipes without catching horizontal drags', () => {
  assert.equal(shouldCollapseFromSwipe(4, 28), true);
  assert.equal(shouldCollapseFromSwipe(30, 26), false);
  assert.equal(shouldCollapseFromSwipe(0, 10), false);
  assert.equal(shouldCollapseFromSwipe(2, 16, 0.45), true);
});

test('getPhoneBarMotionTarget keeps minimized circular button docked cleanly at y=0 and retracts only when hidden', () => {
  const metrics = computePhoneNavMetrics(360, 667);
  const expanded = getPhoneBarMotionTarget('expanded', metrics);
  assert.deepEqual(expanded, { opacity: 1, scale: 1, scaleY: 1, y: 0 });

  const minimized = getPhoneBarMotionTarget('minimized', metrics);
  assert.deepEqual(minimized, { opacity: 1, scale: 1, scaleY: 1, y: 0 });

  const retracted = getPhoneBarMotionTarget('retracted', metrics);
  assert.equal(retracted.opacity, 0);
  assert.equal(retracted.y, metrics.retractedShiftPx);
  assert.ok(retracted.scale < 1);
});

test('getPhoneFabMotionTarget aligns FAB on bottom baseline when bar is minimized', () => {
  const metrics = computePhoneNavMetrics(360, 667);
  assert.deepEqual(getPhoneFabMotionTarget('expanded', metrics), { opacity: 1, scale: 1, y: 0 });

  const minimizedFab = getPhoneFabMotionTarget('minimized', metrics);
  assert.equal(minimizedFab.opacity, 1);
  assert.equal(minimizedFab.y, metrics.overlayBottomPx - metrics.barBottomOffsetPx);

  const retractedFab = getPhoneFabMotionTarget('retracted', metrics);
  assert.ok(retractedFab.opacity < 1);
  assert.equal(retractedFab.y, metrics.panDropOffsetPx);
});

