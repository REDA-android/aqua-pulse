import test from 'node:test';
import assert from 'node:assert/strict';
import {
  globalWorldUrlForDomain,
  styleForDomain,
  translateFormulaToS2,
  translateS2ToModisExpression,
} from './planetaryTiles.ts';

test('translateFormulaToS2 translates curated and custom catalog formulas cleanly', () => {
  assert.equal(translateFormulaToS2('NDWI', '(G - N) / (G + N)'), '(B03-B08)/(B03+B08)');
  assert.equal(translateFormulaToS2('NDSI', '(G - S1) / (G + S1)'), '(B03-B11)/(B03+B11)');
  assert.equal(translateFormulaToS2('CCI', '(G1 - R)/(G1 + R)'), '(B03-B04)/(B03+B04)');
  assert.equal(
    translateFormulaToS2('CRSWIR', 'S1 / (N2 + ((S2 - N2) / (lambdaS2 - lambdaN2)) * (lambdaS1 - lambdaN2))'),
    'B11/(B8A+((B12-B8A)/(2190.0-865.0))*(1610.0-865.0))'
  );
  assert.equal(translateFormulaToS2('DPDD', '(VV + VH)/2.0 ** 0.5'), null);
});

test('translateS2ToModisExpression maps Sentinel-2 bands to MODIS BRDF Nadir Reflectance bands', () => {
  assert.equal(
    translateS2ToModisExpression('(B03-B08)/(B03+B08)'),
    '(Nadir_Reflectance_Band4-Nadir_Reflectance_Band2)/(Nadir_Reflectance_Band4+Nadir_Reflectance_Band2)'
  );
  assert.equal(
    translateS2ToModisExpression('((B11+B04)-(B08+B02))/((B11+B04)+(B08+B02))'),
    '((Nadir_Reflectance_Band6+Nadir_Reflectance_Band1)-(Nadir_Reflectance_Band2+Nadir_Reflectance_Band3))/((Nadir_Reflectance_Band6+Nadir_Reflectance_Band1)+(Nadir_Reflectance_Band2+Nadir_Reflectance_Band3))'
  );
});

test('globalWorldUrlForDomain picks matching NASA GIBS global WMTS layer', () => {
  assert.ok(globalWorldUrlForDomain('vegetation', 'NDVI').includes('MODIS_Terra_NDVI_8Day'));
  assert.ok(globalWorldUrlForDomain('water', 'NDWI').includes('SMAP_L4_Analyzed_Root_Zone_Soil_Moisture'));
  assert.ok(globalWorldUrlForDomain('burn', 'NBR').includes('MODIS_Terra_L3_Land_Surface_Temp_8Day_Day'));
});

test('styleForDomain selects domain-specific colormaps and legend labels', () => {
  assert.equal(styleForDomain('water', 'NDWI').colormap, 'rdylbu');
  assert.equal(styleForDomain('vegetation', 'NDVI').colormap, 'rdylgn');
  assert.equal(styleForDomain('burn', 'NBR').colormap, 'inferno');
  assert.equal(styleForDomain('snow', 'NDSI').colormap, 'viridis');
});
