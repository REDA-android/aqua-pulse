import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyS2BoaOffset,
  bboxContainsPoint,
  classifyS2Support,
  getLatestEquinoxWindow,
  getSeasonalModis43A4Windows,
  globalWorldUrlForDomain,
  hasModisCompatibleBands,
  styleForDomain,
  translateFormulaToS2,
  translateS2ToModisExpression,
  validatePcTileProxyUrl,
} from './planetaryTiles.ts';
import {
  translateFormulaToLandsat,
  translateFormulaToS1,
} from './spectralFormula.ts';

test('translateFormulaToS2 translates and scales non-ratio Sentinel-2 reflectance and RBF kernel formulas properly', () => {
  assert.equal(translateFormulaToS2('NDWI', '(G - N) / (G + N)'), '(B03-B08)/(B03+B08)');
  assert.equal(translateFormulaToS2('NDSI', '(G - S1) / (G + S1)'), '(B03-B11)/(B03+B11)');
  assert.equal(translateFormulaToS2('CCI', '(G1 - R)/(G1 + R)'), '(B03-B04)/(B03+B04)');
  assert.equal(translateFormulaToS2('kNDVI', 'tanh(((N - R)/(N + R))**2.0)'), 'tanh(((B08-B04)/(B08+B04))**2.0)');
  assert.ok(translateFormulaToS2('AWEInsh', '4.0*(G-S1)-(0.25*N+2.75*S2)')?.includes('*0.0001'));
  assert.ok(translateFormulaToS2('SAVI', '(1.0+L)*(N-R)/(N+R+L)')?.includes('*0.0001'));
  assert.ok(translateFormulaToS2('BAI', '1.0 / ((0.1 - R) ** 2.0 + (0.06 - N) ** 2.0)')?.includes('*0.0001'));
  assert.equal(
    translateFormulaToS2('CRSWIR', 'S1 / (N2 + ((S2 - N2) / (lambdaS2 - lambdaN2)) * (lambdaS1 - lambdaN2))'),
    'B11/(B8A+((B12-B8A)/(2190.0-865.0))*(1610.0-865.0))'
  );
  // RBF Kernel indices (kIPVI, kEVI, kRVI, kVARI) expand cleanly on Sentinel-2 L2A
  const kipvi = translateFormulaToS2('kIPVI', 'kNN / (kNN + kNR)');
  assert.ok(kipvi && kipvi.includes('exp(') && kipvi.includes('B08') && kipvi.includes('B04'));
  assert.equal(translateFormulaToS2('DPDD', '(VV + VH)/2.0 ** 0.5'), null);
});

test('classifyS2Support routes Sentinel-2, Sentinel-1 SAR (VV/VH), Landsat 8/9 Thermal (T/T1), and honestly rejects missing sensors', () => {
  assert.deepEqual(classifyS2Support('NDWI', '(G - N)/(G + N)'), { computable: true, sensor: 'sentinel-2-l2a' });
  assert.deepEqual(classifyS2Support('kNDVI', 'tanh(((N - R)/(N + R))**2.0)'), { computable: true, sensor: 'sentinel-2-l2a' });
  assert.deepEqual(classifyS2Support('kIPVI', 'kNN / (kNN + kNR)'), { computable: true, sensor: 'sentinel-2-l2a' });

  // Sentinel-1 RTC VV/VH radar indices are NOW live!
  const s1Radar = classifyS2Support('DPDD', '(VV + VH)/2.0 ** 0.5');
  assert.deepEqual(s1Radar, { computable: true, sensor: 'sentinel-1-rtc' });
  assert.ok(translateFormulaToS1('DPDD', '(VV + VH)/2.0 ** 0.5')?.includes('vv'));
  assert.ok(translateFormulaToS1('NDPolI', '(VV - VH)/(VV + VH)')?.includes('vh'));

  // Landsat 8/9 C2 L2 Thermal indices are NOW live!
  const landsatThermal = classifyS2Support('NBLI', '(R - T) / (R + T)');
  assert.deepEqual(landsatThermal, { computable: true, sensor: 'landsat-c2-l2' });
  const nbliExpr = translateFormulaToLandsat('NBLI', '(R - T) / (R + T)');
  assert.ok(nbliExpr && nbliExpr.includes('lwir11') && nbliExpr.includes('red'));

  // ALOS PALSAR HH/HV radar cannot be computed on VV/VH Sentinel-1 -> honestly rejected
  const hhRadar = classifyS2Support('DpRVIHH', '(4.0 * HV)/(HH + HV)');
  assert.equal(hhRadar.computable, false);
  assert.ok(hhRadar.reason?.includes('HH/HV'));
});

test('translateS2ToModisExpression maps compatible bands and returns null for Red-Edge B05/B06/B07', () => {
  assert.equal(
    translateS2ToModisExpression('(B03-B08)/(B03+B08)'),
    '(Nadir_Reflectance_Band4-Nadir_Reflectance_Band2)/(Nadir_Reflectance_Band4+Nadir_Reflectance_Band2)'
  );
  assert.equal(
    translateS2ToModisExpression('((B11+B04)-(B08+B02))/((B11+B04)+(B08+B02))'),
    '((Nadir_Reflectance_Band6+Nadir_Reflectance_Band1)-(Nadir_Reflectance_Band2+Nadir_Reflectance_Band3))/((Nadir_Reflectance_Band6+Nadir_Reflectance_Band1)+(Nadir_Reflectance_Band2+Nadir_Reflectance_Band3))'
  );
  assert.equal(hasModisCompatibleBands('(B08-B05)/(B08+B05)'), false);
  assert.equal(translateS2ToModisExpression('(B08-B05)/(B08+B05)'), null);
});

test('bboxContainsPoint accurately validates whether a STAC scene covers the clicked coordinate', () => {
  assert.equal(bboxContainsPoint([-9.1, 30.6, -7.8, 31.7], 31.63, -7.99), true);
  assert.equal(bboxContainsPoint([-7.956, 30.626, -6.788, 31.631], 31.63, -7.99), false);
  assert.equal(bboxContainsPoint(null, 31.63, -7.99), false);
});

test('applyS2BoaOffset subtracts Sentinel-2 PB04 +1000 BOA offset from every band token', () => {
  assert.equal(
    applyS2BoaOffset('(B08-B04)/(B08+B04)'),
    '(where(B08>1000,B08-1000,1)-where(B04>1000,B04-1000,1))/(where(B08>1000,B08-1000,1)+where(B04>1000,B04-1000,1))'
  );
  assert.ok(applyS2BoaOffset('((B11+B04)-(B08+B02))/((B11+B04)+(B08+B02))').includes('where(B11>1000,B11-1000,1)'));
  assert.ok(applyS2BoaOffset('1.5*((B08*0.0001)-(B04*0.0001))/((B08*0.0001)+(B04*0.0001)+0.5)').includes('where(B08>1000,B08-1000,1)*0.0001'));
  // Idempotent when already wrapped
  const once = applyS2BoaOffset('(B03-B08)/(B03+B08)');
  assert.equal(applyS2BoaOffset(once), once);
});

test('globalWorldUrlForDomain returns authentic NASA GIBS layers STRICTLY for exact NDVI and NDSI (zero substitution)', () => {
  assert.ok(globalWorldUrlForDomain('vegetation', 'NDVI')?.includes('MODIS_Aqua_L3_NDVI_Monthly'));
  assert.ok(globalWorldUrlForDomain('snow', 'NDSI')?.includes('MODIS_Terra_NDSI_Snow_Cover'));
  // NEVER substitute MODIS NDVI for other vegetation indices!
  assert.equal(globalWorldUrlForDomain('vegetation', 'kNDVI'), null);
  assert.equal(globalWorldUrlForDomain('vegetation', 'SAVI'), null);
  assert.equal(globalWorldUrlForDomain('vegetation', 'EVI'), null);
  assert.equal(globalWorldUrlForDomain('vegetation', 'GNDVI'), null);
  assert.equal(globalWorldUrlForDomain('vegetation', 'VARI'), null);
  assert.equal(globalWorldUrlForDomain('vegetation', 'NDMI'), null);
  assert.equal(globalWorldUrlForDomain('water', 'NDWI'), null);
  assert.equal(globalWorldUrlForDomain('water', 'MNDWI'), null);
  assert.equal(globalWorldUrlForDomain('water', 'NDCI'), null);
  assert.equal(globalWorldUrlForDomain('water', 'S2WI'), null);
  assert.equal(globalWorldUrlForDomain('burn', 'NBR'), null);
  assert.equal(globalWorldUrlForDomain('soil', 'BSI'), null);
});

test('spectral formula accuracy: ExG scaling, WorldView-Y rejection, BaI vs BAI, reversed polarity, and calibrated rescales', () => {
  // ExG (2*G - R - B) MUST scale DN to reflectance (*0.0001) even though single-spectrum value could be near 0
  const exgS2 = translateFormulaToS2('ExG', '2.0 * G - R - B');
  assert.ok(exgS2 && exgS2.includes('*0.0001'), `ExG must be reflectance-scaled, got: ${exgS2}`);

  // NDSIWV uses WorldView Yellow (Y) which Sentinel-2 lacks — MUST NOT fake-alias Y to B03 (which collapsed to 0)
  const ndsiwvSupport = classifyS2Support('NDSIWV', '(G - Y)/(G + Y)');
  assert.equal(ndsiwvSupport.computable, false);
  assert.equal(translateFormulaToS2('NDSIWV', '(G - Y)/(G + Y)'), null);

  // BaI (soil Bareness Index: R + S1 - N) MUST NOT collide with BAI (burn Burned Area Index)
  const baISoil = styleForDomain('soil', 'BaI', 'R + S1 - N');
  const baiBurn = styleForDomain('burn', 'BAI', '1.0 / ((0.1 - R) ** 2.0 + (0.06 - N) ** 2.0)');
  assert.notEqual(baISoil.rescale, baiBurn.rescale);
  assert.equal(baiBurn.colormap, 'ylorrd');

  // Reversed water indices: lower value = water -> MUST use reversed ylgnbu_r so water is blue (not yellow!)
  const ndponi = styleForDomain('water', 'NDPonI', '(S1 - G) / (S1 + G)');
  assert.equal(ndponi.colormap, 'ylgnbu_r');
  const ndvimndwi = styleForDomain('water', 'NDVIMNDWI', '((N - R)/(N + R)) - ((G - S1)/(G + S1))');
  assert.equal(ndvimndwi.colormap, 'ylgnbu_r');

  // Reversed burn indices: higher value = burned -> MUST use reversed rdylgn_r so burned is red (not green!)
  const bais2 = styleForDomain('burn', 'BAIS2', '(1.0 - ((RE2 * RE3 * N2) / R) ** 0.5) * (((S2 - N2)/(S2 + N2) ** 0.5) + 1.0)');
  assert.equal(bais2.colormap, 'rdylgn_r');
  const nbrplus = styleForDomain('burn', 'NBRplus', '(S2 - N2 - G - B)/(S2 + N2 + G + B)');
  assert.equal(nbrplus.colormap, 'rdylgn_r');

  // Non-ratio indices with distinct physical ranges (S2REP in nm, WI2015 linear, SWM ratio) MUST NOT clip to default -0.1..0.85
  const s2rep = styleForDomain('vegetation', 'S2REP', translateFormulaToS2('S2REP', '705.0 + 35.0 * ((((RE3 + R) / 2.0) - RE1) / (RE2 - RE1))') ?? '');
  assert.equal(s2rep.rescale, '695,730');

  const wi2015 = styleForDomain('water', 'WI2015', translateFormulaToS2('WI2015', '1.7204 + 171 * G + 3 * R - 70 * N - 45 * S1 - 71 * S2') ?? '');
  assert.equal(wi2015.rescale, '-35,10');

  const swm = styleForDomain('water', 'SWM', translateFormulaToS2('SWM', '(B + G) / (N + S1)') ?? '');
  assert.equal(swm.rescale, '0.15,2.50');
});

test('styleForDomain selects accurate domain colormaps, rescales, and 3-tick French legends', () => {
  const ndwi = styleForDomain('water', 'NDWI');
  assert.equal(ndwi.colormap, 'ylgnbu');
  assert.equal(ndwi.rescale, '-0.50,0.50');
  assert.ok(ndwi.legend_mid.includes('Humide'));

  const wri = styleForDomain('water', 'WRI');
  assert.equal(wri.colormap, 'ylgnbu');
  assert.equal(wri.rescale, '0.35,1.45');
  assert.ok(wri.legend_right.includes('>1.00'));

  const nbr = styleForDomain('burn', 'NBR');
  assert.equal(nbr.colormap, 'rdylgn');
  assert.equal(nbr.rescale, '-0.35,0.65');

  const bsi = styleForDomain('soil', 'BSI');
  assert.equal(bsi.colormap, 'rdylgn_r');

  const bsiFromWaterFallback = styleForDomain('water', 'BSI');
  assert.equal(bsiFromWaterFallback.colormap, 'rdylgn_r');
  assert.equal(bsiFromWaterFallback.rescale, '-0.35,0.40');
  assert.ok(bsiFromWaterFallback.legend_right.includes('Sol nu'));

  const nbrFromWaterFallback = styleForDomain('water', 'NBR');
  assert.equal(nbrFromWaterFallback.colormap, 'rdylgn');

  const ndsi = styleForDomain('snow', 'NDSI');
  assert.equal(ndsi.colormap, 'pubu');
});

test('validatePcTileProxyUrl strictly allows only Planetary Computer /api/data/v1/ HTTPS tile URLs', () => {
  const valid =
    'https://planetarycomputer.microsoft.com/api/data/v1/mosaic/pc1.abc/tiles/WebMercatorQuad/11/952/858@1x.png?collection=cop-dem-glo-30&assets=data';
  assert.equal(validatePcTileProxyUrl(valid), valid);

  assert.equal(validatePcTileProxyUrl('http://planetarycomputer.microsoft.com/api/data/v1/tile.png'), null);
  assert.equal(validatePcTileProxyUrl('https://evil.example.com/api/data/v1/tile.png'), null);
  assert.equal(validatePcTileProxyUrl('https://169.254.169.254/latest/meta-data/'), null);
  assert.equal(validatePcTileProxyUrl('https://127.0.0.1:3000/api/data/v1/tile.png'), null);
  assert.equal(validatePcTileProxyUrl('https://planetarycomputer.microsoft.com:8443/api/data/v1/tile.png'), null);
  assert.equal(validatePcTileProxyUrl('https://user:pass@planetarycomputer.microsoft.com/api/data/v1/tile.png'), null);
  assert.equal(validatePcTileProxyUrl('https://planetarycomputer.microsoft.com/api/stac/v1/search'), null);
  assert.equal(validatePcTileProxyUrl('https://planetarycomputer.microsoft.com/api/data/v1/../../secret'), null);
});

test('getLatestEquinoxWindow selects the latest completed September Equinox window for global MODIS mosaics', () => {
  const dec2026 = getLatestEquinoxWindow(new Date('2026-12-07T12:00:00Z'));
  assert.equal(dec2026.year, 2026);
  assert.equal(dec2026.modis43A4, '2026-09-18T00:00:00Z/2026-09-20T23:59:59Z');
  assert.equal(dec2026.modis13Q1, '2026-08-25T00:00:00Z/2026-09-26T23:59:59Z');

  const oct2026 = getLatestEquinoxWindow(new Date('2026-10-01T00:00:00Z'));
  assert.equal(oct2026.year, 2026);

  const sep2026 = getLatestEquinoxWindow(new Date('2026-09-25T00:00:00Z'));
  assert.equal(sep2026.year, 2025);
  assert.equal(sep2026.modis43A4, '2025-09-18T00:00:00Z/2025-09-20T23:59:59Z');

  const jan2027 = getLatestEquinoxWindow(new Date('2027-01-15T00:00:00Z'));
  assert.equal(jan2027.year, 2026);
});

test('getSeasonalModis43A4Windows provides deterministic 3-day windows for Equinox, Arctic Summer, Antarctic Summer, and Tropical Dry', () => {
  const win = getSeasonalModis43A4Windows(new Date('2026-12-07T12:00:00Z'));
  assert.equal(win.year, 2026);
  assert.equal(win.equinox, '2026-09-18T00:00:00Z/2026-09-20T23:59:59Z');
  assert.equal(win.northSummer, '2026-07-15T00:00:00Z/2026-07-17T23:59:59Z');
  assert.equal(win.southSummer, '2026-01-15T00:00:00Z/2026-01-17T23:59:59Z');
  assert.equal(win.tropicalDry, '2026-02-10T00:00:00Z/2026-02-12T23:59:59Z');
});



