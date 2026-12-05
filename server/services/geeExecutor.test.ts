import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGeeDatasetSupport,
  executeGeeScript,
  extractMapAddLayerArgs,
  inferTitilerColormapFromPalette,
  normalizeGeeColor,
  parseGeeScript,
} from './geeExecutor.ts';
import { FLAGSHIP_GEE_DATASETS } from './catalogService.ts';

test('parseGeeScript renders true Surface Reflectance RGB for Sentinel-2 and Landsat (NEVER silent NDVI/NDWI)', () => {
  const s2Script = `
var point = ee.Geometry.Point([-7.99123, 31.63456]);
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 20));
Map.centerObject(point, 12);
Map.addLayer(s2.median().select(['B4', 'B3', 'B2']), {min: 0, max: 3000}, 'Sentinel-2 L2A RGB 10m');
`;
  const parsedS2 = parseGeeScript(s2Script, 0, 0);
  assert.equal(parsedS2.lat, 31.63456);
  assert.equal(parsedS2.lon, -7.99123);
  assert.equal(parsedS2.zoom, 12);
  assert.equal(parsedS2.datasetId, 'COPERNICUS/S2_SR_HARMONIZED');
  assert.equal(parsedS2.inferredMode, 's2_rgb');
  assert.equal(parsedS2.spectralIndex, '');
  assert.equal(parsedS2.layerName, 'Sentinel-2 L2A RGB 10m');

  // Even bare `var sr = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')` stays s2_rgb (never hijacked by SR/NDWI)
  const srVar = parseGeeScript(
    `var sr = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED');
     Map.addLayer(sr.median(), {}, 'Default S2');`,
    31.6,
    -8.0
  );
  assert.equal(srVar.inferredMode, 's2_rgb');
  assert.equal(srVar.spectralIndex, '');

  const l9Script = `
var l9 = ee.ImageCollection('LANDSAT/LC09/C02/T1_L2');
Map.addLayer(l9.median().select(['SR_B4', 'SR_B3', 'SR_B2']), {min: 0, max: 0.3}, 'Landsat 9 RGB');
`;
  const parsedL9 = parseGeeScript(l9Script, 31.6, -8.0);
  assert.equal(parsedL9.inferredMode, 'landsat_rgb');
  assert.equal(parsedL9.spectralIndex, '');
});

test('extractMapAddLayerArgs handles nested commas inside filterDate, select, and normalizedDifference', () => {
  const script = `
var col = ee.ImageCollection('JRC/GSW1_4/GlobalSurfaceWater');
Map.addLayer(col.filterDate('2020-01-01', '2024-01-01').select(['occurrence', 'seasonality']).mean(), {min: 0, max: 100, palette: ['ffffff', 'cyan', '0000ff']}, 'Occurrence Eau');
`;
  const args = extractMapAddLayerArgs(script);
  assert.ok(args);
  assert.equal(args.layerName, 'Occurrence Eau');

  const parsed = parseGeeScript(script, 31.63, -7.99);
  assert.equal(parsed.inferredMode, 'jrc_water');
  assert.equal(parsed.layerName, 'Occurrence Eau');
  assert.equal(parsed.hasExplicitVisRange, true);
  assert.equal(parsed.min, 0);
  assert.equal(parsed.max, 100);
  assert.equal(parsed.hasExplicitPalette, true);
  assert.deepEqual(parsed.palette, ['#ffffff', '#06b6d4', '#0000ff']);
  assert.equal(normalizeGeeColor('blue'), '#2563eb');
});

test('parseGeeScript routes native MODIS, SMAP, GPM IMERG, DEM, NASADEM, WorldCover, Dynamic World, and SAR accurately', () => {
  const modisNdvi = parseGeeScript(`ee.ImageCollection('MODIS/061/MOD13Q1').select('NDVI')`, 31.6, -8.0);
  assert.equal(modisNdvi.inferredMode, 'modis_ndvi');
  assert.equal(modisNdvi.spectralIndex, '');

  const modisEvi = parseGeeScript(`ee.ImageCollection('MODIS/061/MOD13Q1').select('EVI')`, 31.6, -8.0);
  assert.equal(modisEvi.inferredMode, 'modis_evi');

  const modisRgb = parseGeeScript(`ee.ImageCollection('MODIS/061/MCD43A4')`, 31.6, -8.0);
  assert.equal(modisRgb.inferredMode, 'modis_rgb');

  const modisSnow = parseGeeScript(`ee.ImageCollection('MODIS/061/MOD10A1')`, 31.6, -8.0);
  assert.equal(modisSnow.inferredMode, 'modis_snow');

  const lst = parseGeeScript(`ee.ImageCollection('MODIS/061/MOD11A2')`, 31.6, -8.0);
  assert.equal(lst.inferredMode, 'lst');

  const smap = parseGeeScript(`ee.ImageCollection('NASA/SMAP/SPL4SMGP/007')`, 31.6, -8.0);
  assert.equal(smap.inferredMode, 'smap');

  const imerg = parseGeeScript(`ee.ImageCollection('NASA/GPM_L3/IMERG_V07')`, 31.6, -8.0);
  assert.equal(imerg.inferredMode, 'imerg_precip');

  const copDem = parseGeeScript(`ee.ImageCollection('COPERNICUS/DEM/GLO30')`, 31.6, -8.0);
  assert.equal(copDem.inferredMode, 'dem');
  assert.equal(copDem.enable3dGlobe, true);

  const nasadem = parseGeeScript(`ee.Image('NASA/NASADEM_HGT/001')`, 31.6, -8.0);
  assert.equal(nasadem.inferredMode, 'nasadem');
  assert.equal(nasadem.enable3dGlobe, true);

  const wc = parseGeeScript(`ee.ImageCollection('ESA/WorldCover/v200')`, 31.6, -8.0);
  assert.equal(wc.inferredMode, 'worldcover');

  const dw = parseGeeScript(`ee.ImageCollection('GOOGLE/DYNAMICWORLD/V1')`, 31.6, -8.0);
  assert.equal(dw.inferredMode, 'dynamic_world');

  const sar = parseGeeScript(`ee.ImageCollection('COPERNICUS/S1_GRD').select('VH')`, 31.6, -8.0);
  assert.equal(sar.inferredMode, 'sar');
  assert.equal(sar.sarPol, 'vh');
});

test('FLAGSHIP_GEE_DATASETS has zero cross-activation and 100% authentic 1-to-1 executable scripts', () => {
  assert.ok(FLAGSHIP_GEE_DATASETS.length >= 14, 'Expected at least 14 authentic executable GEE datasets');
  const seenIds = new Set<string>();

  for (const ds of FLAGSHIP_GEE_DATASETS) {
    assert.ok(!seenIds.has(ds.id), `Duplicate flagship dataset ID: ${ds.id}`);
    seenIds.add(ds.id);
    assert.equal(ds.executable, true, `${ds.id} must be marked executable: true`);
    assert.ok(ds.docs.startsWith('https://'), `Invalid docs URL for ${ds.id}: ${ds.docs}`);
    assert.ok(
      ds.sample_code.includes(ds.id),
      `Cross-activation bug: sample_code for ${ds.id} MUST reference its own asset ID!`
    );

    const wrappedScript = `// GEE Dataset · ${ds.title}\n// Asset: ${ds.id}\n// Type: ${ds.type}\n${ds.sample_code}`;
    const parsed = parseGeeScript(wrappedScript, 31.6, -8.0);
    assert.equal(
      parsed.datasetId,
      ds.id,
      `Executing ${ds.id} must NEVER produce a different datasetId (got ${parsed.datasetId})`
    );
    assert.notEqual(
      parsed.inferredMode,
      'unsupported',
      `Flagship dataset ${ds.id} must have a live authentic mode`
    );
  }

  // Sentinel-2 flagship must render RGB, NOT NDVI/NDWI
  const s2Ds = FLAGSHIP_GEE_DATASETS.find((d) => d.id === 'COPERNICUS/S2_SR_HARMONIZED');
  assert.ok(s2Ds);
  const parsedS2 = parseGeeScript(s2Ds.sample_code, 31.6, -8.0);
  assert.equal(parsedS2.inferredMode, 's2_rgb');
  assert.equal(parsedS2.spectralIndex, '');

  // MODIS 13Q1 flagship must render native MODIS 13Q1, NOT Sentinel-2 NDVI
  const modisDs = FLAGSHIP_GEE_DATASETS.find((d) => d.id === 'MODIS/061/MOD13Q1');
  assert.ok(modisDs);
  const parsedModis = parseGeeScript(modisDs.sample_code, 31.6, -8.0);
  assert.equal(parsedModis.inferredMode, 'modis_ndvi');
});

test('Unsupported external GEE datasets and vector tables are honestly rejected with ZERO silent substitution', async () => {
  const unsupportedIds = [
    'GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL',
    'GOOGLE/Research/open-buildings/v3/polygons',
    'WorldPop/GP/100m/pop',
    'UMD/hansen/global_forest_change_2023_v1_11',
    'ECMWF/ERA5_LAND/DAILY_AGGR',
    'UCSB-CHG/CHIRPS/DAILY',
    'ESA/WorldCereal/2021/MODELS/v100',
    'users/gena/global-hand/hand-100',
  ];

  for (const id of unsupportedIds) {
    const support = classifyGeeDatasetSupport(id);
    assert.equal(support.executable, false, `${id} must NOT be falsely marked executable`);
    assert.equal(support.mode, 'unsupported');
    assert.ok(support.reason && support.reason.length > 10);

    const parsed = parseGeeScript(`var col = ee.ImageCollection('${id}');\nMap.addLayer(col.first(), {}, 'Test');`, 31.6, -8.0);
    assert.equal(parsed.inferredMode, 'unsupported', `${id} must NOT fall back to NDVI/NDWI/NDBI`);
    assert.equal(parsed.spectralIndex, '');

    await assert.rejects(
      () => executeGeeScript({ script: `var col = ee.ImageCollection('${id}');`, lat: 31.6, lon: -8.0 }),
      /Google Earth Engine Cloud|substitution/i
    );
  }

  // Vector FeatureCollection always rejected
  const vecParsed = parseGeeScript(
    `var bld = ee.FeatureCollection('GOOGLE/Research/open-buildings/v3/polygons');\nMap.addLayer(bld, {}, 'Buildings');`,
    31.6,
    -8.0
  );
  assert.equal(vecParsed.isVectorTable, true);
  assert.equal(vecParsed.inferredMode, 'unsupported');
});

test('Explicit spectral computations on Sentinel-2, Landsat, and Sentinel-1 still route accurately and reject unknown band pairs', async () => {
  // Sentinel-2 explicit NDVI
  const s2Ndvi = parseGeeScript(
    `var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED');
     var ndvi = s2.first().normalizedDifference(['B8', 'B4']);
     Map.addLayer(ndvi, {min: -0.2, max: 0.8}, 'NDVI S2 Custom');`,
    33.57,
    -7.58
  );
  assert.equal(s2Ndvi.inferredMode, 'spectral');
  assert.equal(s2Ndvi.spectralIndex, 'NDVI');
  assert.equal(s2Ndvi.layerName, 'NDVI S2 Custom');

  // Landsat 8/9 explicit NDVI & MNDWI
  const l8Ndvi = parseGeeScript(
    `var l8 = ee.ImageCollection('LANDSAT/LC09/C02/T1_L2');
     Map.addLayer(l8.median().normalizedDifference(['SR_B5', 'SR_B4']), {min: -0.1, max: 0.8}, 'Landsat NDVI');`,
    31.6,
    -8.0
  );
  assert.equal(l8Ndvi.inferredMode, 'spectral');
  assert.equal(l8Ndvi.spectralIndex, 'NDVI');

  const l8Mndwi = parseGeeScript(
    `var l8 = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2');
     Map.addLayer(l8.median().normalizedDifference(['SR_B3', 'SR_B6']), {}, 'Landsat MNDWI');`,
    31.6,
    -8.0
  );
  assert.equal(l8Mndwi.inferredMode, 'spectral');
  assert.equal(l8Mndwi.spectralIndex, 'MNDWI');

  // Sentinel-2 Red-Edge NDCI via B5/B4 vs Landsat 8 B5/B4 NDVI
  assert.equal(
    parseGeeScript(
      `var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED');
       Map.addLayer(s2.median().normalizedDifference(['B5', 'B4']), {}, 'NDCI');`,
      31.6,
      -8.0
    ).spectralIndex,
    'NDCI'
  );
  assert.equal(
    parseGeeScript(
      `var l8 = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2');
       Map.addLayer(l8.median().normalizedDifference(['B5', 'B4']), {}, 'L8 Veg');`,
      31.6,
      -8.0
    ).spectralIndex,
    'NDVI'
  );

  // `.spectralIndex(...)`, SAR index, Thermal index, and `.expression(...)`
  assert.equal(
    parseGeeScript(`var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').spectralIndex('kIPVI');`, 31.6, -8.0).spectralIndex,
    'kIPVI'
  );
  const s1Dpdd = parseGeeScript(
    `var s1 = ee.ImageCollection('COPERNICUS/S1_GRD');
     Map.addLayer(s1.mean(), {}, 'DPDD');`,
    31.6,
    -8.0
  );
  assert.equal(s1Dpdd.inferredMode, 'spectral');
  assert.equal(s1Dpdd.spectralIndex, 'DPDD');

  assert.equal(
    parseGeeScript(
      `var l8 = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2');
       var nbli = l8.first().normalizedDifference(['SR_B4', 'ST_B10']);
       Map.addLayer(nbli, {}, 'NBLI Thermal');`,
      31.6,
      -8.0
    ).spectralIndex,
    'NBLI'
  );

  assert.equal(
    parseGeeScript(
      `var gndvi = s2.expression('(NIR - GREEN) / (NIR + GREEN)', {NIR: s2.select('B8'), GREEN: s2.select('B3')});
       Map.addLayer(gndvi, {}, 'Canopy');`,
      31.6,
      -8.0
    ).spectralIndex,
    'GNDVI'
  );

  // Unknown normalizedDifference band pair MUST be rejected
  const badBands = parseGeeScript(
    `var x = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').median().normalizedDifference(['B99', 'B4']);
     Map.addLayer(x, {}, 'Bad');`,
    31.6,
    -8.0
  );
  assert.ok(badBands.unsupportedBandPair);
  await assert.rejects(
    () => executeGeeScript({ script: `var x = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').median().normalizedDifference(['B99', 'B4']);`, lat: 31.6, lon: -8.0 }),
    /Combinaison de bandes non reconnue/
  );

  // Palette to TiTiler colormap alignment
  assert.equal(inferTitilerColormapFromPalette(['red', 'yellow', 'green'])?.colormap, 'rdylgn');
  assert.equal(inferTitilerColormapFromPalette(['yellow', 'cyan', 'blue'])?.colormap, 'ylgnbu');
  assert.equal(inferTitilerColormapFromPalette(['white', 'darkblue'])?.colormap, 'pubu');
});
