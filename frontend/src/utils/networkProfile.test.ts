import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendTileLiteParam,
  isSlowNetworkSnapshot,
  parseBandwidthMode,
  resolveEffectiveBandwidthProfile,
  type NetworkSnapshot,
} from './networkProfile';

const FAST_NET: NetworkSnapshot = {
  online: true,
  saveData: false,
  effectiveType: '4g',
  downlinkMbps: 20,
  rttMs: 45,
};

test('isSlowNetworkSnapshot detects saveData, 2g/3g, low downlink, high RTT, and offline accurately', () => {
  assert.equal(isSlowNetworkSnapshot(FAST_NET), false);
  assert.equal(isSlowNetworkSnapshot({ ...FAST_NET, saveData: true }), true);
  assert.equal(isSlowNetworkSnapshot({ ...FAST_NET, effectiveType: '3g' }), true);
  assert.equal(isSlowNetworkSnapshot({ ...FAST_NET, effectiveType: 'slow-2g' }), true);
  assert.equal(isSlowNetworkSnapshot({ ...FAST_NET, downlinkMbps: 0.9 }), true);
  assert.equal(isSlowNetworkSnapshot({ ...FAST_NET, rttMs: 750 }), true);
  assert.equal(isSlowNetworkSnapshot({ ...FAST_NET, online: false }), true);
});

test('resolveEffectiveBandwidthProfile applies Eco settings on auto+slow and manual eco, while respecting manual normal override', () => {
  const autoFast = resolveEffectiveBandwidthProfile('auto', FAST_NET);
  assert.equal(autoFast.isEco, false);
  assert.equal(autoFast.tileLite, false);
  assert.equal(autoFast.keepBuffer, 1);
  assert.equal(autoFast.maxMosaicNativeZoom, 13);
  assert.equal(autoFast.deferBackgroundEnrichment, false);

  const autoSlow = resolveEffectiveBandwidthProfile('auto', { ...FAST_NET, effectiveType: '3g' });
  assert.equal(autoSlow.isEco, true);
  assert.equal(autoSlow.autoDetectedSlow, true);
  assert.equal(autoSlow.tileLite, true);
  assert.equal(autoSlow.keepBuffer, 0);
  assert.equal(autoSlow.maxMosaicNativeZoom, 11);
  assert.equal(autoSlow.maxModisNativeZoom, 7);
  assert.equal(autoSlow.deferBackgroundEnrichment, true);
  assert.equal(autoSlow.recommendedBasemap, 'dark');

  const forcedEco = resolveEffectiveBandwidthProfile('eco', FAST_NET);
  assert.equal(forcedEco.isEco, true);
  assert.equal(forcedEco.tileLite, true);

  const forcedNormal = resolveEffectiveBandwidthProfile('normal', { ...FAST_NET, effectiveType: '2g' });
  assert.equal(forcedNormal.isEco, false);
  assert.equal(forcedNormal.tileLite, false);
});

test('parseBandwidthMode and appendTileLiteParam handle invalid values and proxy URLs safely', () => {
  assert.equal(parseBandwidthMode('eco'), 'eco');
  assert.equal(parseBandwidthMode('normal'), 'normal');
  assert.equal(parseBandwidthMode('invalid'), 'auto');
  assert.equal(parseBandwidthMode(null), 'auto');

  const url = '/api/tiles/pc?url=https%3A%2F%2Fplanetarycomputer.microsoft.com%2Fapi%2Fdata%2Fv1%2Ftile';
  assert.equal(appendTileLiteParam(url, false), url);
  assert.equal(appendTileLiteParam(url, true), `${url}&lite=1`);
  assert.equal(appendTileLiteParam(`${url}&lite=1`, true), `${url}&lite=1`);
  assert.equal(appendTileLiteParam('https://gibs.earthdata.nasa.gov/tile.png', true), 'https://gibs.earthdata.nasa.gov/tile.png');
});
