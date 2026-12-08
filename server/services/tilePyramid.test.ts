import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCollectionMaxDownsampleLevels,
  getCollectionNativeMinZoom,
  getDirectPyramidChildren,
  getModisSeasonalZone,
  isOpenOceanModisTile,
  isPolarEmptyTile,
  parsePcMosaicTileUrl,
  shouldCompositePyramidTile,
  swapPcMosaicId,
} from './tilePyramid.ts';

const SAMPLE_MODIS_Z4 =
  'https://planetarycomputer.microsoft.com/api/data/v1/mosaic/pc1.abc123/tiles/WebMercatorQuad/4/7/6@1x.webp?collection=modis-43A4-061&expression=ndwi&asset_as_band=true&rescale=-0.5%2C0.5&colormap_name=rdbu';

const SAMPLE_S2_Z8 =
  'https://planetarycomputer.microsoft.com/api/data/v1/mosaic/pc1.s2xyz/tiles/WebMercatorQuad/8/122/104@1x.webp?collection=sentinel-2-l2a&expression=rvi';

const SAMPLE_ITEM_Z3 =
  'https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/3/3/3@1x.webp?collection=sentinel-2-l2a&item=S2A_123';

test('recognizes native minzoom and downsample depth for key collections', () => {
  assert.equal(getCollectionNativeMinZoom('modis-43A4-061'), 5);
  assert.equal(getCollectionNativeMinZoom('modis-13Q1-061'), 5);
  assert.equal(getCollectionNativeMinZoom('sentinel-1-rtc'), 8);
  assert.equal(getCollectionNativeMinZoom('landsat-c2-l2'), 8);
  assert.equal(getCollectionNativeMinZoom('sentinel-2-l2a'), 9);
  assert.equal(getCollectionNativeMinZoom('unknown-col'), null);

  assert.equal(getCollectionMaxDownsampleLevels('modis-43A4-061'), 2);
  assert.equal(getCollectionMaxDownsampleLevels('sentinel-2-l2a'), 2);
});

test('parses mosaic tile URLs and ignores single-item URLs', () => {
  const parsed = parsePcMosaicTileUrl(SAMPLE_MODIS_Z4);
  assert.ok(parsed);
  assert.equal(parsed.collection, 'modis-43A4-061');
  assert.equal(parsed.z, 4);
  assert.equal(parsed.x, 7);
  assert.equal(parsed.y, 6);
  assert.equal(parsed.nativeMinZoom, 5);
  assert.equal(shouldCompositePyramidTile(parsed), true);

  assert.equal(parsePcMosaicTileUrl(SAMPLE_ITEM_Z3), null);
});

test('decides compositing window accurately across zoom levels', () => {
  const modisZ5 = parsePcMosaicTileUrl(SAMPLE_MODIS_Z4.replace('/4/7/6', '/5/15/13'))!;
  assert.equal(shouldCompositePyramidTile(modisZ5), false);

  const modisZ3 = parsePcMosaicTileUrl(SAMPLE_MODIS_Z4.replace('/4/7/6', '/3/3/3'))!;
  assert.equal(shouldCompositePyramidTile(modisZ3), true);

  const modisZ2 = parsePcMosaicTileUrl(SAMPLE_MODIS_Z4.replace('/4/7/6', '/2/1/1'))!;
  assert.equal(shouldCompositePyramidTile(modisZ2), false);

  const modisZ1 = parsePcMosaicTileUrl(SAMPLE_MODIS_Z4.replace('/4/7/6', '/1/0/0'))!;
  assert.equal(shouldCompositePyramidTile(modisZ1), false);

  const s2Z8 = parsePcMosaicTileUrl(SAMPLE_S2_Z8)!;
  assert.equal(shouldCompositePyramidTile(s2Z8), true);

  const s2Z7 = parsePcMosaicTileUrl(SAMPLE_S2_Z8.replace('/8/122/104', '/7/61/52'))!;
  assert.equal(shouldCompositePyramidTile(s2Z7), true);

  const s2Z6 = parsePcMosaicTileUrl(SAMPLE_S2_Z8.replace('/8/122/104', '/6/30/26'))!;
  assert.equal(shouldCompositePyramidTile(s2Z6), false);
});

test('generates exact 2x2 child tile coordinates and preserves query string', () => {
  const parsed = parsePcMosaicTileUrl(SAMPLE_MODIS_Z4)!;
  const children = getDirectPyramidChildren(parsed);
  assert.equal(children.length, 4);
  assert.deepEqual(
    children.map((c) => [c.dx, c.dy, c.z, c.x, c.y]),
    [
      [0, 0, 5, 14, 12],
      [1, 0, 5, 15, 12],
      [0, 1, 5, 14, 13],
      [1, 1, 5, 15, 13],
    ]
  );
  for (const child of children) {
    assert.ok(child.url.includes('/tiles/WebMercatorQuad/5/'));
    assert.ok(child.url.includes('collection=modis-43A4-061'));
    assert.ok(child.url.includes('colormap_name=rdbu'));
  }
});

test('skips only extreme >83.9deg polar ocean rows at z >= 5 while preserving Northern Greenland and Antarctica', () => {
  assert.equal(isPolarEmptyTile(5, 0), true);
  assert.equal(isPolarEmptyTile(5, 1), false); // Northern Greenland (79.2-83.9N)
  assert.equal(isPolarEmptyTile(5, 2), false); // Greenland / Ellesmere
  assert.equal(isPolarEmptyTile(5, 13), false);
  assert.equal(isPolarEmptyTile(5, 29), false); // Antarctica (74.0-79.2S)
  assert.equal(isPolarEmptyTile(5, 30), false); // Antarctica (79.2-83.9S)
  assert.equal(isPolarEmptyTile(5, 31), true);
  assert.equal(isPolarEmptyTile(4, 0), false);
});

test('isOpenOceanModisTile retains every continent and island while skipping deep open-ocean tiles', () => {
  // Never skip landmasses, archipelagos, or polar ice sheets
  const mustKeep: Array<[string, number, number]> = [
    ['Northern Greenland', 13, 1],
    ['Greenland', 13, 2],
    ['Central Greenland Ice Cap', 12, 6],
    ['SE Greenland', 14, 7],
    ['Iceland', 14, 8],
    ['Hawaii', 2, 14],
    ['Amazon', 9, 16],
    ['Congo', 18, 16],
    ['Southern China', 25, 13],
    ['Borneo', 26, 16],
    ['Japan', 28, 12],
    ['Kamchatka', 30, 7],
    ['Chukotka', 31, 6],
    ['New Zealand', 31, 20],
    ['Madagascar', 20, 18],
    ['Falklands', 10, 22],
    ['Antarctica Coast y=24', 20, 24],
    ['Antarctica Coast y=25', 20, 25],
    ['Antarctica West', 10, 29],
    ['Antarctica East', 22, 29],
  ];
  for (const [name, x, y] of mustKeep) {
    assert.equal(
      isOpenOceanModisTile('modis-43A4-061', 5, x, y),
      false,
      `Must NOT skip land/island tile ${name} (5/${x}/${y})`
    );
  }

  // Deep open ocean tiles ARE skipped for MODIS land collections
  assert.equal(isOpenOceanModisTile('modis-43A4-061', 5, 3, 21), true); // South Pacific
  assert.equal(isOpenOceanModisTile('modis-43A4-061', 5, 12, 13), true); // Central North Atlantic
  assert.equal(isOpenOceanModisTile('modis-43A4-061', 5, 23, 20), true); // Central Indian Ocean
  // Non-MODIS collections (e.g. Sentinel-2) are untouched
  assert.equal(isOpenOceanModisTile('sentinel-2-l2a', 9, 48, 336), false);
});

test('getModisSeasonalZone routes Arctic, Arctic-Blend, Antarctic, surgical cloud belts, and cloudless deserts cleanly', () => {
  assert.equal(getModisSeasonalZone(5, 13, 1), 'arctic');
  assert.equal(getModisSeasonalZone(5, 13, 3), 'arctic');
  assert.equal(getModisSeasonalZone(5, 24, 5), 'arctic-blend');
  assert.equal(getModisSeasonalZone(5, 16, 10), 'temperate'); // Europe
  assert.equal(getModisSeasonalZone(5, 16, 14), 'temperate'); // Sahara Desert (1 single request!)
  assert.equal(getModisSeasonalZone(5, 25, 13), 'tropical-jul'); // Southern China / Himalayas
  assert.equal(getModisSeasonalZone(5, 9, 16), 'tropical-jul'); // Amazon
  assert.equal(getModisSeasonalZone(5, 18, 16), 'tropical-feb'); // Congo Basin
  assert.equal(getModisSeasonalZone(5, 26, 16), 'tropical-jul'); // Borneo / Indonesia
  assert.equal(getModisSeasonalZone(5, 31, 20), 'temperate'); // Australia / NZ
  assert.equal(getModisSeasonalZone(5, 20, 24), 'antarctic'); // Antarctic Circle coastline
  assert.equal(getModisSeasonalZone(5, 18, 29), 'antarctic');
});

test('swapPcMosaicId replaces mosaic search ID cleanly without altering coordinates or query params', () => {
  const swapped = swapPcMosaicId(SAMPLE_MODIS_Z4, 'pc1.summer999');
  assert.ok(swapped.includes('/mosaic/pc1.summer999/tiles/WebMercatorQuad/4/7/6@1x.webp'));
  assert.ok(swapped.includes('collection=modis-43A4-061'));
});

