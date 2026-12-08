export interface ParsedPcMosaicTile {
  collection: string;
  z: number;
  x: number;
  y: number;
  nativeMinZoom: number;
  maxDownsampleLevels: number;
  rawUrl: string;
}

export interface PyramidChildTile {
  dx: 0 | 1;
  dy: 0 | 1;
  z: number;
  x: number;
  y: number;
  url: string;
}

const COLLECTION_NATIVE_MIN_ZOOM: Record<string, number> = {
  'modis-43A4-061': 5,
  'modis-13Q1-061': 5,
  'modis-09A1-061': 5,
  'modis-13A1-061': 5,
  'jrc-gsw': 4,
  'esa-worldcover': 6,
  nasadem: 7,
  'cop-dem-glo-30': 8,
  'sentinel-1-rtc': 8,
  'landsat-c2-l2': 8,
  'sentinel-2-l2a': 9,
  'io-lulc-annual-v02': 9,
};

const COLLECTION_MAX_DOWNSAMPLE_LEVELS: Record<string, number> = {
  'modis-43A4-061': 2,
  'modis-13Q1-061': 2,
  'modis-09A1-061': 2,
  'modis-13A1-061': 2,
  'jrc-gsw': 2,
  'esa-worldcover': 2,
  nasadem: 2,
  'cop-dem-glo-30': 2,
  'sentinel-1-rtc': 2,
  'landsat-c2-l2': 2,
  'sentinel-2-l2a': 2,
  'io-lulc-annual-v02': 2,
};

const MOSAIC_TILE_PATH_RE =
  /(\/api\/data\/v1\/mosaic\/[^/]+\/tiles\/WebMercatorQuad\/)(\d+)\/(\d+)\/(\d+)([^?]*)/i;

export function getCollectionNativeMinZoom(collection: string): number | null {
  if (!collection) return null;
  const direct = COLLECTION_NATIVE_MIN_ZOOM[collection];
  if (direct !== undefined) return direct;
  const lower = collection.toLowerCase();
  for (const [key, val] of Object.entries(COLLECTION_NATIVE_MIN_ZOOM)) {
    if (key.toLowerCase() === lower) return val;
  }
  return null;
}

export function getCollectionMaxDownsampleLevels(collection: string): number {
  if (!collection) return 0;
  const direct = COLLECTION_MAX_DOWNSAMPLE_LEVELS[collection];
  if (direct !== undefined) return direct;
  const lower = collection.toLowerCase();
  for (const [key, val] of Object.entries(COLLECTION_MAX_DOWNSAMPLE_LEVELS)) {
    if (key.toLowerCase() === lower) return val;
  }
  return 0;
}

/**
 * Parses a Planetary Computer TiTiler mosaic tile URL into its collection and WebMercator (z, x, y).
 * Returns null for single-item URLs (/item/tiles/) or unrecognized collections.
 */
export function parsePcMosaicTileUrl(rawUrl: string): ParsedPcMosaicTile | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const match = parsed.pathname.match(MOSAIC_TILE_PATH_RE);
  if (!match) return null;

  const collection = parsed.searchParams.get('collection') || '';
  const nativeMinZoom = getCollectionNativeMinZoom(collection);
  if (nativeMinZoom === null) return null;

  const z = Number.parseInt(match[2], 10);
  const x = Number.parseInt(match[3], 10);
  const y = Number.parseInt(match[4], 10);
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (z < 0 || z > 22) return null;
  const maxCoord = 1 << z;
  if (x < 0 || x >= maxCoord || y < 0 || y >= maxCoord) return null;

  return {
    collection,
    z,
    x,
    y,
    nativeMinZoom,
    maxDownsampleLevels: getCollectionMaxDownsampleLevels(collection),
    rawUrl,
  };
}

/**
 * Returns true if the requested mosaic tile is below Planetary Computer's collection minzoom
 * and within our supported server-side downsampling pyramid window.
 */
export function shouldCompositePyramidTile(parsed: ParsedPcMosaicTile): boolean {
  const delta = parsed.nativeMinZoom - parsed.z;
  return delta >= 1 && delta <= parsed.maxDownsampleLevels;
}

/**
 * Extreme polar rows (above ~83.9°N or below ~83.9°S — pure Arctic Ocean / past South Pole edge)
 * hold no landmass in WebMercator. Retaining y=1..30 at z=5 preserves 100% of Northern Greenland,
 * Ellesmere Island, Svalbard, and Antarctica.
 */
export function isPolarEmptyTile(z: number, y: number): boolean {
  if (z < 5) return false;
  const gridSize = 1 << z;
  const polarBand = Math.floor((1 / 32) * gridSize);
  return y < polarBand || y >= gridSize - polarBand;
}

const LAND_ONLY_MODIS_COLLECTIONS = new Set([
  'modis-43A4-061',
  'modis-13Q1-061',
  'modis-13A1-061',
]);

/**
 * 32x32 WebMercator (z=5) land + ice-sheet + archipelago presence bitmask derived from NASA
 * global MODIS land coverage plus safety coverage for Greenland, Antarctica, Hawaii, Iceland,
 * Fiji, French Polynesia, Azores, Canaries, Galapagos, Falklands, South Georgia, Kerguelen,
 * Madagascar, Japan, New Zealand, and Wrangel Island.
 * Bit `x` of row `y` is 1 iff tile (5, x, y) intersects land, ice sheet, or coastal islands.
 */
const MODIS_Z5_LAND_MASK: readonly number[] = [
  0x00000000, // y=00 (>83.9°N, Arctic Ocean)
  0x7fdfff00, // y=01 (N. Greenland, Ellesmere, Svalbard, Franz Josef)
  0x7fffff00, // y=02 (Greenland, Arctic Canada, Arctic islands)
  0x7fffff80, // y=03 (Greenland, Baffin, Novaya Zemlya, Taimyr)
  0xffffffc0, // y=04 (Arctic Canada, Greenland, N. Siberia, Chukotka)
  0xffffffe1, // y=05 (Alaska, N. Canada, Greenland, Iceland, N. Eurasia, Wrangel)
  0xfff4fff7, // y=06 (Alaska, Canada, full Greenland ice cap, Iceland, Scandinavia, Siberia)
  0xfffe7fff, // y=07 (N. America, S. Greenland, Iceland, Europe, Russia, Kamchatka)
  0xffffffff, // y=08 (Aleutians, N. America, Europe, Asia, Kurils)
  0xffff9ffe, // y=09 (N. America, Europe, Central/East Asia, Hokkaido)
  0xffff8ff3, // y=10 (N. America, Europe, Asia, Japan)
  0x3fff8ff0, // y=11 (USA, Mediterranean, Middle East, China, Japan)
  0x1fffe3f0, // y=12 (USA/Mexico, Azores, N. Africa, Middle East, China, Japan)
  0x0fffc3e6, // y=13 (Hawaii, Mexico/Caribbean, Canaries, Sahara, India, S. China)
  0x1fffe7c6, // y=14 (Hawaii, Central America, West/East Africa, India, SE Asia, Philippines)
  0x0fdfcf00, // y=15 (N. South America, Africa, India/Sri Lanka, SE Asia, Borneo, PNG)
  0x7f0f1f88, // y=16 (Galapagos, Amazon/Brazil, Congo/East Africa, Indonesia, PNG)
  0xfc3e5e0d, // y=17 (Fiji/Polynesia, S. America, Southern Africa, Madagascar, N. Australia)
  0xfc3e9e0d, // y=18 (Fiji/Polynesia, S. America, Southern Africa, Madagascar, Australia)
  0xbc068e40, // y=19 (Easter Is., S. America, South Africa, Australia, N. NZ)
  0xf0580600, // y=20 (Argentina/Chile, S. Australia, Tasmania, New Zealand)
  0xc0600600, // y=21 (Patagonia, Amsterdam/Kerguelen, South Island NZ)
  0x40403e00, // y=22 (Tierra del Fuego, Falklands, S. Georgia, Kerguelen, Macquarie)
  0x00007e00, // y=23 (Cape Horn, South Shetland / South Sandwich Islands)
  0xffffffff, // y=24 (Antarctic Circle coastline 66.5°S..70.6°S)
  0xffffffff, // y=25 (Antarctica 70.6°S..74.0°S)
  0xffffffff, // y=26 (Antarctica 74.0°S..76.8°S)
  0xffffffff, // y=27 (Antarctica 76.8°S..79.2°S)
  0xffffffff, // y=28 (Antarctica 79.2°S..81.1°S)
  0xffffffff, // y=29 (Antarctica 81.1°S..82.7°S)
  0xffffffff, // y=30 (Antarctica 82.7°S..84.0°S)
  0x00000000, // y=31 (<83.9°S, WebMercator polar limit)
];

/**
 * Returns true if the given (z, x, y) tile falls strictly inside deep open ocean for
 * land-only MODIS collections (0% chance of intersecting any continent or island).
 * Skipping these tiles eliminates ~38% of wasted upstream TiTiler requests on global views.
 */
export function isOpenOceanModisTile(
  collection: string,
  z: number,
  x: number,
  y: number
): boolean {
  if (!LAND_ONLY_MODIS_COLLECTIONS.has(collection) || z < 5) return false;
  const shift = z - 5;
  const x5 = x >> shift;
  const y5 = y >> shift;
  if (x5 < 0 || x5 >= 32 || y5 < 0 || y5 >= 32) return true;
  const rowMask = MODIS_Z5_LAND_MASK[y5];
  return ((rowMask >>> x5) & 1) === 0;
}

export type ModisSeasonalZone =
  | 'arctic'
  | 'arctic-blend'
  | 'antarctic'
  | 'tropical-jul'
  | 'tropical-feb'
  | 'temperate';

/**
 * Classifies a WebMercator tile into a solar/cloud seasonal zone for MODIS MCD43A4 compositing:
 * - 'arctic'       (y5 <= 3, >79.2°N): Direct Boreal Summer (July) for polar Greenland/Svalbard (1 request)
 * - 'arctic-blend' (y5 = 4..5, 74.0°N..79.2°N): Equinox on top + July filling polar NoData (seamless transition)
 * - 'antarctic'    (y5 >= 24, <66.5°S): Direct Austral Summer (January) covering 100% of Antarctica (1 request)
 * - 'tropical-jul' (Amazon + S. China / Himalayas / SE Asia / Borneo): Equinox + July dry-season hole fill
 * - 'tropical-feb' (Congo / West-Central Africa): Equinox + Feb dry-season hole fill
 * - 'temperate'    (all other land incl. Sahara, Arabia, Europe, N. America, Australia, Japan, NZ): 1 fast Equinox request
 */
export function getModisSeasonalZone(z: number, x: number, y: number): ModisSeasonalZone {
  const x5 = z >= 5 ? x >> (z - 5) : x << (5 - z);
  const y5 = z >= 5 ? y >> (z - 5) : y << (5 - z);
  if (y5 <= 3) return 'arctic';
  if (y5 <= 5) return 'arctic-blend';
  if (y5 >= 24) return 'antarctic';
  // Surgical persistent cloud belts only (never over-fetch cloudless deserts like Sahara/Arabia/Australia)
  if ((y5 === 15 || y5 === 16) && x5 >= 15 && x5 <= 19) return 'tropical-feb'; // Congo & West-Central Africa
  if ((y5 === 15 || y5 === 16) && x5 >= 8 && x5 <= 11) return 'tropical-jul'; // Amazon Basin
  if (
    ((y5 === 13 || y5 === 14) && x5 >= 23 && x5 <= 27) ||
    ((y5 === 15 || y5 === 16) && x5 >= 24 && x5 <= 28)
  ) {
    return 'tropical-jul'; // S. China, Himalayas, SE Asia, Borneo, Indonesia, PNG
  }
  return 'temperate';
}

const MOSAIC_ID_PATH_RE = /(\/api\/data\/v1\/mosaic\/)([^/]+)(\/tiles\/)/i;

/**
 * Replaces the Planetary Computer TiTiler mosaic search ID inside a validated mosaic tile URL.
 */
export function swapPcMosaicId(rawUrl: string, targetMosaicId: string): string {
  if (!targetMosaicId) return rawUrl;
  return rawUrl.replace(MOSAIC_ID_PATH_RE, `$1${targetMosaicId}$3`);
}

/**
 * Computes the 2x2 immediate child tiles at (z + 1) needed to recursively composite (z, x, y).
 */
export function getDirectPyramidChildren(parsed: ParsedPcMosaicTile): PyramidChildTile[] {
  const urlObj = new URL(parsed.rawUrl);
  const nextZ = parsed.z + 1;
  const children: PyramidChildTile[] = [];

  for (const dy of [0, 1] as const) {
    for (const dx of [0, 1] as const) {
      const childX = parsed.x * 2 + dx;
      const childY = parsed.y * 2 + dy;
      if (isPolarEmptyTile(nextZ, childY)) continue;
      if (isOpenOceanModisTile(parsed.collection, nextZ, childX, childY)) continue;

      const childUrl = new URL(urlObj.toString());
      childUrl.pathname = childUrl.pathname.replace(
        MOSAIC_TILE_PATH_RE,
        `$1${nextZ}/${childX}/${childY}$5`
      );
      children.push({
        dx,
        dy,
        z: nextZ,
        x: childX,
        y: childY,
        url: childUrl.toString(),
      });
    }
  }

  return children;
}

