import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGoldenSheetMetrics,
  computeLandscapeSplit,
  resolveDeviceShell,
  resolveNextDetentFromDrag,
  resolveViewportMode,
  toggleOpenGoldenDetent,
} from './viewportLayout.ts';

test('resolveDeviceShell cleanly separates Phone, Tablet, and Desktop PC shells', () => {
  // Independent Phone UI (portrait & compact landscape phones)
  assert.equal(resolveDeviceShell(360, 780), 'phone');
  assert.equal(resolveDeviceShell(390, 844), 'phone');
  assert.equal(resolveDeviceShell(430, 932), 'phone');
  assert.equal(resolveDeviceShell(667, 375), 'phone');
  assert.equal(resolveDeviceShell(844, 390), 'phone');

  // Independent Tablet UI (iPads portrait/landscape & large phablets in landscape)
  assert.equal(resolveDeviceShell(768, 1024), 'tablet');
  assert.equal(resolveDeviceShell(820, 1180), 'tablet');
  assert.equal(resolveDeviceShell(1024, 768), 'tablet');
  assert.equal(resolveDeviceShell(932, 430), 'tablet');
  assert.equal(resolveDeviceShell(1120, 800), 'tablet');

  // Independent Desktop PC UI
  assert.equal(resolveDeviceShell(1280, 800), 'desktop');
  assert.equal(resolveDeviceShell(1440, 900), 'desktop');
  assert.equal(resolveDeviceShell(1920, 1080), 'desktop');
});

test('resolveViewportMode classifies portrait phones, landscape phones, and desktop cleanly', () => {
  // Standard portrait phones
  assert.equal(resolveViewportMode(390, 844), 'mobile-portrait');
  assert.equal(resolveViewportMode(360, 780), 'mobile-portrait');
  assert.equal(resolveViewportMode(430, 932), 'mobile-portrait');

  // Landscape phones (including modern tall phones whose rotated width exceeds 768px)
  assert.equal(resolveViewportMode(844, 390), 'mobile-landscape');
  assert.equal(resolveViewportMode(932, 430), 'mobile-landscape');
  assert.equal(resolveViewportMode(667, 375), 'mobile-landscape');

  // Tablets & Desktops
  assert.equal(resolveViewportMode(1024, 768), 'desktop');
  assert.equal(resolveViewportMode(1440, 900), 'desktop');
  assert.equal(resolveViewportMode(820, 1180), 'desktop');
});

test('computeGoldenSheetMetrics computes exact 61.8% / 38.2% proportions across all 3 detents', () => {
  const compact = computeGoldenSheetMetrics(844, 'compact');
  assert.equal(compact.usableHeight, 784);
  assert.equal(compact.sheetHeightPx, 0);
  assert.equal(compact.mapRatioPct, 100);

  const minor = computeGoldenSheetMetrics(844, 'minor');
  assert.equal(minor.sheetRatioPct, 38.2);
  assert.equal(minor.mapRatioPct, 61.8);
  assert.equal(minor.sheetHeightPx, Math.round(784 * 0.382));
  assert.equal(minor.sheetHeightPx + minor.mapVisiblePx, 784);

  const major = computeGoldenSheetMetrics(844, 'major');
  assert.equal(major.sheetRatioPct, 61.8);
  assert.equal(major.mapRatioPct, 38.2);
  assert.equal(major.sheetHeightPx, Math.round(784 * 0.618));
  assert.equal(major.sheetHeightPx + major.mapVisiblePx, 784);
});

test('resolveNextDetentFromDrag snaps accurately on drag distance and fast flicks', () => {
  const usable = 784;
  // Fast upward flick from compact -> minor
  assert.equal(resolveNextDetentFromDrag('compact', -40, -0.8, usable), 'minor');
  // Fast upward flick from minor -> major
  assert.equal(resolveNextDetentFromDrag('minor', -45, -0.75, usable), 'major');
  // Fast downward flick from major -> minor
  assert.equal(resolveNextDetentFromDrag('major', 45, 0.9, usable), 'minor');
  // Slow drag from minor up by 160px -> snaps to major
  assert.equal(resolveNextDetentFromDrag('minor', -160, -0.1, usable), 'major');
  // Slow drag from minor down by 200px -> snaps to compact
  assert.equal(resolveNextDetentFromDrag('minor', 200, 0.1, usable), 'compact');
  // Tiny jitter stays on same detent
  assert.equal(resolveNextDetentFromDrag('major', 10, 0.05, usable), 'major');
});

test('toggleOpenGoldenDetent and computeLandscapeSplit maintain exact 1.61 splits', () => {
  assert.equal(toggleOpenGoldenDetent('minor'), 'major');
  assert.equal(toggleOpenGoldenDetent('major'), 'minor');
  assert.equal(toggleOpenGoldenDetent('compact'), 'major');

  assert.deepEqual(computeLandscapeSplit('map-major'), {
    mapPct: 61.8,
    panelPct: 38.2,
    ratioLabel: '61.8 / 38.2',
  });
  assert.deepEqual(computeLandscapeSplit('panel-major'), {
    mapPct: 38.2,
    panelPct: 61.8,
    ratioLabel: '38.2 / 61.8',
  });
  assert.deepEqual(computeLandscapeSplit('map-only'), {
    mapPct: 100,
    panelPct: 0,
    ratioLabel: '100% Carte',
  });
});
