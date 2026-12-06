import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEE_CLOUD_PROJECT,
  assertSafeGeeScript,
  buildAutoDatasetGeeScript,
  getGeeCloudServerStatus,
  parseServiceAccountEnv,
  validateGcpProjectId,
} from './geeCloudEngine.ts';

test('getGeeCloudServerStatus falls back to built-in openclaw-bot-494215 project', () => {
  const prevCloud = process.env.GEE_CLOUD_PROJECT;
  const prevGee = process.env.GEE_PROJECT;
  delete process.env.GEE_CLOUD_PROJECT;
  delete process.env.GEE_PROJECT;
  try {
    assert.equal(DEFAULT_GEE_CLOUD_PROJECT, 'openclaw-bot-494215');
    const status = getGeeCloudServerStatus();
    assert.equal(status.defaultProjectId, 'openclaw-bot-494215');
  } finally {
    if (prevCloud !== undefined) process.env.GEE_CLOUD_PROJECT = prevCloud;
    if (prevGee !== undefined) process.env.GEE_PROJECT = prevGee;
  }
});

test('validateGcpProjectId accepts valid Google Cloud project IDs and rejects invalid ones', () => {
  assert.equal(validateGcpProjectId('openclaw-bot-494215'), 'openclaw-bot-494215');
  assert.equal(validateGcpProjectId('ee-my-project-2026'), 'ee-my-project-2026');
  assert.equal(validateGcpProjectId('  Perceptive-Robot-123  '), 'perceptive-robot-123');
  assert.equal(validateGcpProjectId('ab'), null);
  assert.equal(validateGcpProjectId('123-starts-with-digit'), null);
  assert.equal(validateGcpProjectId('bad_underscore_id'), null);
  assert.equal(validateGcpProjectId('has spaces'), null);
  assert.equal(validateGcpProjectId(''), null);
});

test('assertSafeGeeScript allows complex native Earth Engine JS and blocks sandbox escapes', () => {
  const validComplexScript = `
    // Cloud mask + Random Forest + AlphaEarth 64D
    var pt = ee.Geometry.Point([-7.99, 31.63]);
    function maskS2(img) {
      return img.updateMask(img.select('SCL').neq(9)).divide(10000);
    }
    var col = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filterBounds(pt).map(maskS2);
    var rf = ee.Classifier.smileRandomForest(20);
    print('count', col.size());
    Map.addLayer(col.median(), {bands: ['B4','B3','B2'], min: 0, max: 0.3}, 'S2');
  `;
  assert.doesNotThrow(() => assertSafeGeeScript(validComplexScript));

  // Comments/strings mentioning forbidden words should not false-positive
  assert.doesNotThrow(() =>
    assertSafeGeeScript(`// process note\nvar title = "require(test)";\nMap.addLayer(ee.Image('USGS/SRTMGL1_030'));`)
  );

  // Forbidden sandbox escape attempts must throw
  assert.throws(() => assertSafeGeeScript(`process.exit(1)`), /non autorisée/i);
  assert.throws(() => assertSafeGeeScript(`const fs = require('fs');`), /non autorisée/i);
  assert.throws(() => assertSafeGeeScript(`const f = ({}).constructor.constructor('return 1');`), /non autorisée/i);
  assert.throws(() => assertSafeGeeScript(`eval('1+1')`), /non autorisée/i);
  assert.throws(() => assertSafeGeeScript(`globalThis.secret = 1;`), /non autorisée/i);
  assert.throws(() => assertSafeGeeScript(`new Function('return process')()`), /non autorisée/i);
});

test('buildAutoDatasetGeeScript generates native scripts for Image, ImageCollection, FeatureCollection, and AlphaEarth 64D', () => {
  const imgScript = buildAutoDatasetGeeScript({
    datasetId: 'USGS/SRTMGL1_030',
    datasetType: 'image',
    title: 'SRTM 30m',
    lat: 31.63,
    lon: -7.99,
  });
  assert.match(imgScript, /ee\.Image\('USGS\/SRTMGL1_030'\)/);
  assert.match(imgScript, /Map\.addLayer/);

  const colScript = buildAutoDatasetGeeScript({
    datasetId: 'ECMWF/ERA5_LAND/DAILY_AGGR',
    datasetType: 'image_collection',
    title: 'ERA5-Land',
    lat: 31.63,
    lon: -7.99,
  });
  assert.match(colScript, /ee\.ImageCollection\('ECMWF\/ERA5_LAND\/DAILY_AGGR'\)/);
  assert.match(colScript, /\.median\(\)/);

  const tableScript = buildAutoDatasetGeeScript({
    datasetId: 'WCMC/WDPA/current/polygons',
    datasetType: 'table',
    title: 'Protected Areas',
    lat: 31.63,
    lon: -7.99,
  });
  assert.match(tableScript, /ee\.FeatureCollection\('WCMC\/WDPA\/current\/polygons'\)/);
  assert.match(tableScript, /\.style\(/);

  const alphaScript = buildAutoDatasetGeeScript({
    datasetId: 'GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL',
    datasetType: 'image_collection',
    title: 'AlphaEarth 64D',
    lat: 31.63,
    lon: -7.99,
  });
  assert.match(alphaScript, /GOOGLE\/SATELLITE_EMBEDDING\/V1\/ANNUAL/);
  assert.match(alphaScript, /A01.*A16.*A09/);
  assert.match(alphaScript, /reduceRegion/);
});

test('parseServiceAccountEnv parses valid JSON and base64 credentials safely', () => {
  const validObj = {
    client_email: 'gee-bot@my-project.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n',
    project_id: 'my-project',
  };
  const jsonStr = JSON.stringify(validObj);
  const parsed = parseServiceAccountEnv(jsonStr);
  assert.equal(parsed?.client_email, validObj.client_email);
  assert.equal(parsed?.project_id, 'my-project');

  const b64 = Buffer.from(jsonStr, 'utf8').toString('base64');
  const parsedB64 = parseServiceAccountEnv(undefined, b64);
  assert.equal(parsedB64?.client_email, validObj.client_email);

  assert.equal(parseServiceAccountEnv('not-json'), null);
  assert.equal(parseServiceAccountEnv(JSON.stringify({ client_email: 'a@b.com' })), null);
});
