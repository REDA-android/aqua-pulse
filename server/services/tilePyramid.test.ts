import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCollectionMaxDownsampleLevels,
  getCollectionNativeMinZoom,
  getDirectPyramidChildren,
  isPolarEmptyTile,
  parsePcMosaicTileUrl,
  shouldCompositePyramidTile,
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

  assert.equal(getCollectionMaxDownsampleLevels('modis-43A4-061'), 3);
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

  const modisZ2 = parsePcMosaicTileUrl(SAMPLE_MODIS_Z4.replace('/4/7/6', '/2/1/1'))!;
  assert.equal(shouldCompositePyramidTile(modisZ2), true);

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

test('skips extreme polar rows at z >= 5 while retaining all inhabited latitudes', () => {
  assert.equal(isPolarEmptyTile(5, 0), true);
  assert.equal(isPolarEmptyTile(5, 2), true);
  assert.equal(isPolarEmptyTile(5, 3), false);
  assert.equal(isPolarEmptyTile(5, 13), false);
  assert.equal(isPolarEmptyTile(5, 28), false);
  assert.equal(isPolarEmptyTile(5, 29), true);
  assert.equal(isPolarEmptyTile(5, 31), true);
  assert.equal(isPolarEmptyTile(4, 0), false);
});
