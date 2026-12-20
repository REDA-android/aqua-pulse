import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCenteredTileCrop,
  computeMetricOrthophotoCrop,
  decodeTerrariumElevationM,
  downsampleElevationGrid,
  latLonToFractionalTile,
  NASA_GIBS_Z2_SPEC,
} from './real3DAssets.ts';

test('decodeTerrariumElevationM decodes sea level, high summits, and depressions accurately', () => {
  // 0m sea level: R=128, G=0, B=0 -> 128*256 - 32768 = 0
  assert.equal(decodeTerrariumElevationM(128, 0, 0), 0);
  // Toubkal (~4167m): 32768 + 4167 = 36935 -> R=144 (36864), G=71, B=0
  assert.equal(decodeTerrariumElevationM(144, 71, 0), 4167);
  // Dead Sea (~-430m): 32768 - 430 = 32338 -> R=126 (32256), G=82, B=0
  assert.equal(decodeTerrariumElevationM(126, 82, 0), -430);
  // Sub-meter precision via blue channel: +0.5m
  assert.equal(decodeTerrariumElevationM(128, 0, 128), 0.5);
});

test('NASA GIBS z=2 equirectangular crop is exact 2:1 aspect ratio covering 360x180 deg', () => {
  assert.equal(NASA_GIBS_Z2_SPEC.equirectWidth / NASA_GIBS_Z2_SPEC.equirectHeight, 2);
  assert.equal(NASA_GIBS_Z2_SPEC.outputWidth / NASA_GIBS_Z2_SPEC.outputHeight, 2);
  assert.equal(NASA_GIBS_Z2_SPEC.cols * 72, 360);
});

test('computeCenteredTileCrop produces aligned square pixel window and positive ground span', () => {
  const { tx, ty } = latLonToFractionalTile(31.0592, -7.9158, 11);
  assert.ok(tx > 900 && tx < 1100);
  assert.ok(ty > 800 && ty < 900);

  const win = computeCenteredTileCrop(31.0592, -7.9158, 11, 2, 256);
  assert.equal(win.cropWidth, 512);
  assert.equal(win.cropHeight, 512);
  assert.ok(win.cropLeft >= 0 && win.cropTop >= 0);
  assert.ok(win.spanMeters > 25_000 && win.spanMeters < 45_000);
});

test('computeMetricOrthophotoCrop yields exact requested ground span around Paris', () => {
  const win = computeMetricOrthophotoCrop(48.8606, 2.3376, 540, 17, 256);
  assert.ok(Math.abs(win.spanMeters - 540) < 5);
  assert.ok(win.cropWidth > 400 && win.cropWidth < 1200);
  assert.equal(win.cropWidth, win.cropHeight);
});

test('downsampleElevationGrid interpolates decoded elevation meters without RGB spikes', () => {
  const src = new Float32Array([
    100, 200, 300,
    200, 400, 600,
    300, 600, 900,
  ]);
  const res = downsampleElevationGrid(src, 3, 5);
  assert.equal(res.elevationsM.length, 25);
  assert.equal(res.minElevM, 100);
  assert.equal(res.maxElevM, 900);
  assert.equal(res.elevationsM[12], 400); // center point preserved exactly
});
