import sharp from 'sharp';
import { TtlCache } from './cache.ts';

const EARTH_CIRCUMFERENCE_M = 40_075_016.68557849;
const MAX_MERCATOR_LAT = 85.05112878;

export interface RealTerrainPatchData {
  lat: number;
  lon: number;
  zoom: number;
  gridSize: number;
  spanMeters: number;
  minElevM: number;
  maxElevM: number;
  meanElevM: number;
  elevationsM: number[];
  imageryDataUrl: string;
  source: 'terrarium-esri-live';
}

export interface TileCropWindow {
  zoom: number;
  tileSize: number;
  minTx: number;
  maxTx: number;
  minTy: number;
  maxTy: number;
  cropLeft: number;
  cropTop: number;
  cropWidth: number;
  cropHeight: number;
  spanMeters: number;
}

const earthTextureCache = new TtlCache<Buffer>(24 * 60 * 60 * 1000, 6);
const earthTextureInflight = new Map<string, Promise<Buffer>>();

const terrainPatchCache = new TtlCache<RealTerrainPatchData>(20 * 60 * 1000, 32);
const terrainPatchInflight = new Map<string, Promise<RealTerrainPatchData>>();

const orthophotoCache = new TtlCache<Buffer>(20 * 60 * 1000, 32);
const orthophotoInflight = new Map<string, Promise<Buffer>>();

/**
 * Decodes AWS Mapzen Terrarium RGB bytes into elevation in meters.
 * Formula: (R * 256 + G + B / 256) - 32768
 */
export function decodeTerrariumElevationM(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Converts geographic WGS84 (lat, lon) to continuous WebMercator tile coordinates at zoom z.
 */
export function latLonToFractionalTile(lat: number, lon: number, zoom: number): { tx: number; ty: number } {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const n = 2 ** zoom;
  const tx = (((lon + 180) % 360) + 360) % 360 / 360 * n;
  const ty = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { tx, ty };
}

/**
 * Computes the exact integer tile bounds and pixel crop rectangle centered at (lat, lon)
 * spanning `halfTiles * 2` WebMercator tiles (default 2 tiles wide).
 */
export function computeCenteredTileCrop(
  lat: number,
  lon: number,
  zoom: number,
  spanTiles = 2,
  tileSize = 256
): TileCropWindow {
  const { tx, ty } = latLonToFractionalTile(lat, lon, zoom);
  const n = 2 ** zoom;
  const half = spanTiles / 2;

  const minTx = Math.floor(tx - half);
  const maxTx = Math.floor(tx + half - 1e-9);
  const minTy = Math.max(0, Math.floor(ty - half));
  const maxTy = Math.min(n - 1, Math.floor(ty + half - 1e-9));

  const cropWidth = Math.round(spanTiles * tileSize);
  const cropHeight = Math.round(spanTiles * tileSize);
  const centerPxX = (tx - minTx) * tileSize;
  const centerPxY = (ty - minTy) * tileSize;

  const gridW = (maxTx - minTx + 1) * tileSize;
  const gridH = (maxTy - minTy + 1) * tileSize;

  const cropLeft = Math.max(0, Math.min(gridW - cropWidth, Math.round(centerPxX - cropWidth / 2)));
  const cropTop = Math.max(0, Math.min(gridH - cropHeight, Math.round(centerPxY - cropHeight / 2)));

  const latRad = (Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat)) * Math.PI) / 180;
  const spanMeters = (EARTH_CIRCUMFERENCE_M * Math.cos(latRad) / n) * spanTiles;

  return {
    zoom,
    tileSize,
    minTx,
    maxTx,
    minTy,
    maxTy,
    cropLeft,
    cropTop,
    cropWidth,
    cropHeight,
    spanMeters,
  };
}

/**
 * Computes the exact tile window and pixel crop for a ground-metric square of `spanMeters x spanMeters`
 * centered at (lat, lon), aligned with local East/South meter coordinates used in ThreeUrbanCityStudio.
 */
export function computeMetricOrthophotoCrop(
  lat: number,
  lon: number,
  spanMeters: number,
  zoom = 17,
  tileSize = 256
): TileCropWindow {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const n = 2 ** zoom;
  const metersPerTile = (EARTH_CIRCUMFERENCE_M * Math.cos(latRad)) / n;
  const spanTiles = Math.max(0.25, Math.min(4, spanMeters / metersPerTile));
  return computeCenteredTileCrop(clampedLat, lon, zoom, spanTiles, tileSize);
}

/**
 * NASA GIBS EPSG:4326 500m TileMatrixSet at z=2 geometry:
 * 5 columns x 3 rows of 512x512 tiles (72 deg/tile).
 * Columns 0..4 cover [-180..+180] = 2560px; Rows 0..2 cover [+90..-126],
 * so cropping top 1280px yields exact 2:1 equirectangular [+90..-90] x [-180..+180].
 */
export const NASA_GIBS_Z2_SPEC = {
  cols: 5,
  rows: 3,
  tileSize: 512,
  stitchWidth: 2560,
  stitchHeight: 1536,
  equirectWidth: 2560,
  equirectHeight: 1280,
  outputWidth: 2048,
  outputHeight: 1024,
} as const;

async function fetchBufferWithTimeout(url: string, timeoutMs = 10_000): Promise<Buffer | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'Orbis-Planetary/2.0',
        Accept: 'image/jpeg,image/png,image/webp,*/*;q=0.8',
      },
    });
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    return ab.byteLength > 0 ? Buffer.from(ab) : null;
  } catch {
    return null;
  }
}

/**
 * Fetches and stitches a real NASA GIBS 2048x1024 equirectangular satellite Earth map:
 * - 'day': BlueMarble_ShadedRelief_Bathymetry (real satellite continents + ocean floor relief)
 * - 'night': VIIRS_Black_Marble (real Suomi-NPP nighttime Earth city lights)
 */
export async function fetchEarthEquirectangularTexture(layer: 'day' | 'night'): Promise<Buffer> {
  const cached = earthTextureCache.get(layer);
  if (cached) return cached;

  let inflight = earthTextureInflight.get(layer);
  if (!inflight) {
    inflight = (async () => {
      const { cols, rows, tileSize, stitchWidth, stitchHeight, equirectWidth, equirectHeight, outputWidth, outputHeight } =
        NASA_GIBS_Z2_SPEC;

      const jobs: Array<Promise<{ input: Buffer; left: number; top: number } | null>> = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          jobs.push(
            (async () => {
              let buf: Buffer | null = null;
              if (layer === 'day') {
                buf = await fetchBufferWithTimeout(
                  `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_ShadedRelief_Bathymetry/default/500m/2/${r}/${c}.jpeg`,
                  12_000
                );
                if (!buf) {
                  buf = await fetchBufferWithTimeout(
                    `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_NextGeneration/default/500m/2/${r}/${c}.jpeg`,
                    12_000
                  );
                }
              } else {
                buf = await fetchBufferWithTimeout(
                  `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/2/${r}/${c}.png`,
                  12_000
                );
                if (!buf) {
                  buf = await fetchBufferWithTimeout(
                    `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_CityLights_2012/default/500m/2/${r}/${c}.jpg`,
                    12_000
                  );
                }
              }
              if (!buf) return null;
              return { input: buf, left: c * tileSize, top: r * tileSize };
            })()
          );
        }
      }

      const settled = await Promise.all(jobs);
      const validTiles = settled.filter(
        (t): t is { input: Buffer; left: number; top: number } => t !== null
      );
      if (validTiles.length < 8) {
        throw new Error(`NASA GIBS ${layer} tiles unavailable (${validTiles.length}/15 fetched)`);
      }

      const rawStitched = await sharp({
        create: {
          width: stitchWidth,
          height: stitchHeight,
          channels: 3,
          background: layer === 'day' ? { r: 8, g: 24, b: 48 } : { r: 0, g: 0, b: 0 },
        },
      })
        .composite(validTiles)
        .removeAlpha()
        .raw()
        .toBuffer();

      const stitched = await sharp(rawStitched, {
        raw: { width: stitchWidth, height: stitchHeight, channels: 3 },
      })
        .extract({ left: 0, top: 0, width: equirectWidth, height: equirectHeight })
        .resize(outputWidth, outputHeight, { fit: 'fill', kernel: 'lanczos3' })
        .jpeg({ quality: 88, mozjpeg: true })
        .toBuffer();

      earthTextureCache.set(layer, stitched);
      return stitched;
    })().finally(() => {
      earthTextureInflight.delete(layer);
    });
    earthTextureInflight.set(layer, inflight);
  }

  return inflight;
}

async function stitchTileWindow(
  win: TileCropWindow,
  urlBuilder: (z: number, x: number, y: number) => string,
  bg: { r: number; g: number; b: number }
): Promise<ReturnType<typeof sharp>> {
  const n = 2 ** win.zoom;
  const cols = win.maxTx - win.minTx + 1;
  const rows = win.maxTy - win.minTy + 1;

  const jobs: Array<Promise<{ input: Buffer; left: number; top: number } | null>> = [];
  for (let ty = win.minTy; ty <= win.maxTy; ty++) {
    for (let tx = win.minTx; tx <= win.maxTx; tx++) {
      const wrappedX = ((tx % n) + n) % n;
      const left = (tx - win.minTx) * win.tileSize;
      const top = (ty - win.minTy) * win.tileSize;
      jobs.push(
        fetchBufferWithTimeout(urlBuilder(win.zoom, wrappedX, ty), 9000).then((buf) =>
          buf ? { input: buf, left, top } : null
        )
      );
    }
  }

  const settled = await Promise.all(jobs);
  const valid = settled.filter(
    (t): t is { input: Buffer; left: number; top: number } => t !== null
  );

  const gridW = cols * win.tileSize;
  const gridH = rows * win.tileSize;
  const rawGrid = await sharp({
    create: {
      width: gridW,
      height: gridH,
      channels: 3,
      background: bg,
    },
  })
    .composite(valid)
    .removeAlpha()
    .raw()
    .toBuffer();

  return sharp(rawGrid, {
    raw: { width: gridW, height: gridH, channels: 3 },
  }).extract({
    left: win.cropLeft,
    top: win.cropTop,
    width: win.cropWidth,
    height: win.cropHeight,
  });
}

/**
 * Downsamples a decoded Float32 elevation grid (srcW x srcH) to targetSize x targetSize
 * using area averaging AFTER Terrarium RGB decoding (preventing RGB carry-bit spikes).
 */
export function downsampleElevationGrid(
  decodedMeters: Float32Array,
  srcSize: number,
  targetSize: number
): { elevationsM: number[]; minElevM: number; maxElevM: number; meanElevM: number } {
  const elevationsM = new Array<number>(targetSize * targetSize);
  let minElevM = Infinity;
  let maxElevM = -Infinity;
  let sum = 0;

  const scale = (srcSize - 1) / Math.max(1, targetSize - 1);
  for (let gy = 0; gy < targetSize; gy++) {
    const syFloat = gy * scale;
    const sy0 = Math.min(srcSize - 1, Math.floor(syFloat));
    const sy1 = Math.min(srcSize - 1, sy0 + 1);
    const fy = syFloat - sy0;

    for (let gx = 0; gx < targetSize; gx++) {
      const sxFloat = gx * scale;
      const sx0 = Math.min(srcSize - 1, Math.floor(sxFloat));
      const sx1 = Math.min(srcSize - 1, sx0 + 1);
      const fx = sxFloat - sx0;

      const v00 = decodedMeters[sy0 * srcSize + sx0];
      const v10 = decodedMeters[sy0 * srcSize + sx1];
      const v01 = decodedMeters[sy1 * srcSize + sx0];
      const v11 = decodedMeters[sy1 * srcSize + sx1];

      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      const val = Math.round((top + (bot - top) * fy) * 10) / 10;

      elevationsM[gy * targetSize + gx] = val;
      if (val < minElevM) minElevM = val;
      if (val > maxElevM) maxElevM = val;
      sum += val;
    }
  }

  return {
    elevationsM,
    minElevM: Number.isFinite(minElevM) ? minElevM : 0,
    maxElevM: Number.isFinite(maxElevM) ? maxElevM : 0,
    meanElevM: Math.round((sum / elevationsM.length) * 10) / 10,
  };
}

/**
 * Fetches a pixel-aligned real AWS Terrarium DEM heightfield + real Esri World Imagery
 * satellite orthophoto centered on (lat, lon) for the Three.js 3D Topographic Relief Studio.
 */
export async function fetchRealTerrainPatch(
  lat: number,
  lon: number,
  zoom = 11
): Promise<RealTerrainPatchData> {
  const safeZoom = Math.max(8, Math.min(13, Math.round(zoom)));
  const cacheKey = `${lat.toFixed(4)},${lon.toFixed(4)},z${safeZoom}`;
  const cached = terrainPatchCache.get(cacheKey);
  if (cached) return cached;

  let inflight = terrainPatchInflight.get(cacheKey);
  if (!inflight) {
    inflight = (async () => {
      // DEM at safeZoom (2x2 tile span = 512x512 pixels), Esri satellite at safeZoom+1 (4x4 tile span = 1024x1024 crisp pixels!)
      const demWin = computeCenteredTileCrop(lat, lon, safeZoom, 2, 256);
      const imgZoom = Math.min(16, safeZoom + 1);
      const imgWin = computeCenteredTileCrop(lat, lon, imgZoom, 4, 256);

      const [demPipeline, imgPipeline] = await Promise.all([
        stitchTileWindow(
          demWin,
          (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
          { r: 128, g: 0, b: 0 } // Terrarium 0m sea level
        ),
        stitchTileWindow(
          imgWin,
          (z, x, y) =>
            `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
          { r: 14, g: 24, b: 38 }
        ),
      ]);

      const [demRaw, imgBuf] = await Promise.all([
        demPipeline.removeAlpha().raw().toBuffer({ resolveWithObject: true }),
        imgPipeline
          .resize(1024, 1024, { fit: 'fill', kernel: 'lanczos3' })
          .jpeg({ quality: 86, mozjpeg: true })
          .toBuffer(),
      ]);

      const srcSize = demRaw.info.width;
      const decoded = new Float32Array(srcSize * srcSize);
      const data = demRaw.data;
      const ch = demRaw.info.channels;
      for (let i = 0; i < srcSize * srcSize; i++) {
        const off = i * ch;
        decoded[i] = decodeTerrariumElevationM(data[off], data[off + 1], data[off + 2]);
      }

      const gridSize = 112;
      const { elevationsM, minElevM, maxElevM, meanElevM } = downsampleElevationGrid(
        decoded,
        srcSize,
        gridSize
      );

      const result: RealTerrainPatchData = {
        lat,
        lon,
        zoom: safeZoom,
        gridSize,
        spanMeters: Math.round(demWin.spanMeters),
        minElevM,
        maxElevM,
        meanElevM,
        elevationsM,
        imageryDataUrl: `data:image/jpeg;base64,${imgBuf.toString('base64')}`,
        source: 'terrarium-esri-live',
      };
      terrainPatchCache.set(cacheKey, result);
      return result;
    })().finally(() => {
      terrainPatchInflight.delete(cacheKey);
    });
    terrainPatchInflight.set(cacheKey, inflight);
  }

  return inflight;
}

/**
 * Fetches a real Esri World Imagery satellite orthophoto JPEG precisely cropped to
 * `spanMeters x spanMeters` centered on (lat, lon) for draping under 3D OSM buildings.
 */
export async function fetchUrbanOrthophoto(
  lat: number,
  lon: number,
  spanMeters = 540
): Promise<Buffer> {
  const safeSpan = Math.max(150, Math.min(2000, Math.round(spanMeters)));
  const cacheKey = `${lat.toFixed(5)},${lon.toFixed(5)},${safeSpan}`;
  const cached = orthophotoCache.get(cacheKey);
  if (cached) return cached;

  let inflight = orthophotoInflight.get(cacheKey);
  if (!inflight) {
    inflight = (async () => {
      // At zoom 17, 1 tile is ~305m at equator (~200m at 48°N), so 540m spans ~2.7 tiles (~700px native)
      const zoom = safeSpan <= 650 ? 17 : 16;
      const win = computeMetricOrthophotoCrop(lat, lon, safeSpan, zoom, 256);
      const pipeline = await stitchTileWindow(
        win,
        (z, x, y) =>
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        { r: 17, g: 24, b: 39 }
      );
      const jpg = await pipeline
        .resize(1024, 1024, { fit: 'fill', kernel: 'lanczos3' })
        .jpeg({ quality: 86, mozjpeg: true })
        .toBuffer();
      orthophotoCache.set(cacheKey, jpg);
      return jpg;
    })().finally(() => {
      orthophotoInflight.delete(cacheKey);
    });
    orthophotoInflight.set(cacheKey, inflight);
  }

  return inflight;
}
