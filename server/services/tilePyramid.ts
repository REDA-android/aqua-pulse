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
  'cop-dem-glo-30': 6,
  nasadem: 6,
  'jrc-gsw': 6,
  'esa-worldcover': 6,
  'io-lulc-annual-v02': 6,
  'sentinel-1-rtc': 8,
  'landsat-c2-l2': 8,
  'sentinel-2-l2a': 9,
};

const COLLECTION_MAX_DOWNSAMPLE_LEVELS: Record<string, number> = {
  'modis-43A4-061': 3,
  'modis-13Q1-061': 3,
  'modis-09A1-061': 3,
  'modis-13A1-061': 3,
  'cop-dem-glo-30': 3,
  nasadem: 3,
  'jrc-gsw': 3,
  'esa-worldcover': 3,
  'io-lulc-annual-v02': 3,
  'sentinel-1-rtc': 2,
  'landsat-c2-l2': 2,
  'sentinel-2-l2a': 2,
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
 * Extreme polar rows (above ~79.2°N or below ~79.2°S) hold no useful MODIS/S2 land signal
 * and frequently stall upstream TiTiler requests on ocean/ice no-data.
 */
export function isPolarEmptyTile(z: number, y: number): boolean {
  if (z < 5) return false;
  const gridSize = 1 << z;
  const polarBand = Math.floor((3 / 32) * gridSize);
  return y < polarBand || y >= gridSize - polarBand;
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
