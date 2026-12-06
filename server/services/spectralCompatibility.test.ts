import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TITILER_MAX_EXPR_LENGTH,
  applyS2BoaOffset,
  classifyS2Support,
  translateFormulaToLandsat,
  translateFormulaToS2,
} from './spectralFormula.ts';
import { getCollectionNativeMinZoom } from './tilePyramid.ts';

test('applyS2BoaOffset stays under TiTiler 384-char limit using compact fallback', () => {
  const ndvi = applyS2BoaOffset('(B08-B04)/(B08+B04)');
  assert.ok(ndvi.includes('where('), 'short formula should keep clamped where() form');
  assert.ok(ndvi.length <= TITILER_MAX_EXPR_LENGTH);

  const andwiRaw = '(B02+B03+B04-B08-B11-B12)/(B02+B03+B04+B08+B11+B12)';
  const andwi = applyS2BoaOffset(andwiRaw);
  assert.ok(
    andwi.length <= TITILER_MAX_EXPR_LENGTH,
    `ANDWI length ${andwi.length} must be <= ${TITILER_MAX_EXPR_LENGTH}`
  );

  // NDDI raw has 16 band occurrences -> clamped where() is 459 chars (> 384), so it must switch to compact (BXX-1000)
  const nddiRaw =
    '(((B08-B04)/(B08+B04))-((B08-B11)/(B08+B11)))/(((B08-B04)/(B08+B04))+((B08-B11)/(B08+B11)))';
  const nddi = applyS2BoaOffset(nddiRaw);
  assert.ok(!nddi.includes('where('), 'formula exceeding 384 chars in where() form should switch to compact (BXX-1000)');
  assert.ok(nddi.includes('(B08-1000)'));
  assert.ok(
    nddi.length <= TITILER_MAX_EXPR_LENGTH,
    `NDDI compact length ${nddi.length} must be <= ${TITILER_MAX_EXPR_LENGTH}`
  );
});

test('translateFormulaToLandsat compacts long thermal formulas like DBI under 384 chars', () => {
  const dbiFormula = '((B - T1)/(B + T1)) - ((N - R)/(N + R))';
  const compiled = translateFormulaToLandsat('DBI', dbiFormula);
  assert.ok(compiled, 'DBI should compile cleanly in compact Landsat form');
  assert.ok(compiled.includes('lwir11'));
  assert.ok(
    compiled.length <= TITILER_MAX_EXPR_LENGTH,
    `DBI compiled length ${compiled.length} must be <= ${TITILER_MAX_EXPR_LENGTH}`
  );

  const support = classifyS2Support('DBI', dbiFormula);
  assert.equal(support.computable, true);
  assert.equal(support.sensor, 'landsat-c2-l2');
});

test('classifyS2Support rejects unsupported bands and >384-char expressions', () => {
  assert.equal(classifyS2Support('DpRVIHH', '(4.0 * HV)/(HH + HV)').computable, false);
  assert.equal(classifyS2Support('NDSIWV', '(G - Y)/(G + Y)').computable, false);
  assert.equal(classifyS2Support('NIRvP', '((N - R)/(N + R)) * N * PAR').computable, false);

  // Giant Sentinel-2 formula exceeding 384 chars even without BOA wrapper must be rejected cleanly
  const hugeFormula = Array.from({ length: 45 }, () => '(N-R)/(N+R)').join('+');
  const hugeSupport = classifyS2Support('HUGE_TEST', hugeFormula);
  assert.equal(hugeSupport.computable, false);
  assert.ok((hugeSupport.reason || '').includes('384'));
});

test('tilePyramid native minZoom matches live-verified Planetary Computer floors', () => {
  assert.equal(getCollectionNativeMinZoom('modis-43A4-061'), 5);
  assert.equal(getCollectionNativeMinZoom('modis-13Q1-061'), 5);
  assert.equal(getCollectionNativeMinZoom('jrc-gsw'), 4);
  assert.equal(getCollectionNativeMinZoom('esa-worldcover'), 6);
  assert.equal(getCollectionNativeMinZoom('nasadem'), 7);
  assert.equal(getCollectionNativeMinZoom('cop-dem-glo-30'), 8);
  assert.equal(getCollectionNativeMinZoom('sentinel-1-rtc'), 8);
  assert.equal(getCollectionNativeMinZoom('landsat-c2-l2'), 8);
  assert.equal(getCollectionNativeMinZoom('sentinel-2-l2a'), 9);
  assert.equal(getCollectionNativeMinZoom('io-lulc-annual-v02'), 9);
});

test('curated Sentinel-2 formulas all compile within TiTiler limit', () => {
  for (const name of ['NDVI', 'NDWI', 'MNDWI', 'ANDWI', 'AWEInsh', 'AWEIsh', 'SAVI', 'EVI', 'BSI']) {
    const s2 = translateFormulaToS2(name, '');
    assert.ok(s2, `${name} must translate`);
    const finalExpr = applyS2BoaOffset(s2);
    assert.ok(
      finalExpr.length <= TITILER_MAX_EXPR_LENGTH,
      `${name} final length ${finalExpr.length} exceeds ${TITILER_MAX_EXPR_LENGTH}`
    );
  }
});
