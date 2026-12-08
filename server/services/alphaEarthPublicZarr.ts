import zlib from 'node:zlib';
import sharp from 'sharp';
import {
  ALPHAEARTH_ALL_BANDS,
  ALPHAEARTH_BAND_COUNT,
  buildAlphaEarthExecutionResult,
  summarizeEmbeddingVector,
  type AlphaEarthAnalysisMode,
  type AlphaEarthLiveResult,
  type NormalizedAlphaEarthParams,
} from './alphaEarthEngine.ts';

export const AEF_MOSAIC_BASE_URL = 'https://data.source.coop/tge-labs/aef-mosaic';
export const AEF_MOSAIC_MIN_YEAR = 2017;
export const AEF_MOSAIC_MAX_YEAR = 2025;
export const AEF_SHAPE_Y = 1_859_584;
export const AEF_SHAPE_X = 4_009_984;
export const AEF_SHARD_SIZE = 4096;
export const AEF_CHUNK_SIZE = 256;
export const AEF_CHUNKS_PER_AXIS = AEF_SHARD_SIZE / AEF_CHUNK_SIZE; // 16
export const AEF_INDEX_ENTRIES = AEF_CHUNKS_PER_AXIS * AEF_CHUNKS_PER_AXIS; // 256
export const AEF_INDEX_FOOTER_BYTES = AEF_INDEX_ENTRIES * 16 + 4; // 4100 bytes
export const AEF_GSD_DEG = 0.00008983111749910169;
export const AEF_ORIGIN_LON = -180.0;
export const AEF_ORIGIN_LAT = 83.68570533713473;
export const AEF_NODATA_INT8 = -128;

const UINT64_MAX = 0xffff_ffff_ffff_ffffn;
const EXPECTED_CHUNK_BYTES = ALPHAEARTH_BAND_COUNT * AEF_CHUNK_SIZE * AEF_CHUNK_SIZE; // 4,194,304

export interface AefGridCoord {
  gx: number;
  gy: number;
  sx: number;
  sy: number;
  ix: number;
  iy: number;
  px: number;
  py: number;
}

export interface ShardChunkEntry {
  offset: number;
  length: number;
}

export function clampAefYear(year: number): number {
  if (!Number.isFinite(year)) return 2024;
  return Math.max(AEF_MOSAIC_MIN_YEAR, Math.min(AEF_MOSAIC_MAX_YEAR, Math.round(year)));
}

export function yearToTimeIndex(year: number): number {
  return clampAefYear(year) - AEF_MOSAIC_MIN_YEAR;
}

export function latLonToAefGrid(lat: number, lon: number): AefGridCoord | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const wrappedLon = ((((lon + 180) % 360) + 360) % 360) - 180;
  const gx = Math.floor((wrappedLon - AEF_ORIGIN_LON) / AEF_GSD_DEG);
  const gy = Math.floor((AEF_ORIGIN_LAT - lat) / AEF_GSD_DEG);
  if (gx < 0 || gx >= AEF_SHAPE_X || gy < 0 || gy >= AEF_SHAPE_Y) {
    return null;
  }
  const sx = Math.floor(gx / AEF_SHARD_SIZE);
  const sy = Math.floor(gy / AEF_SHARD_SIZE);
  const remX = gx % AEF_SHARD_SIZE;
  const remY = gy % AEF_SHARD_SIZE;
  const ix = Math.floor(remX / AEF_CHUNK_SIZE);
  const iy = Math.floor(remY / AEF_CHUNK_SIZE);
  const px = remX % AEF_CHUNK_SIZE;
  const py = remY % AEF_CHUNK_SIZE;
  return { gx, gy, sx, sy, ix, iy, px, py };
}

export function dequantizeAefInt8(q: number): number | null {
  if (!Number.isFinite(q) || q === AEF_NODATA_INT8) return null;
  const clamped = Math.max(-127, Math.min(127, q));
  const norm = clamped / 127.5;
  return norm * norm * Math.sign(clamped);
}

export function parseZarrShardIndex(footer: Buffer): ShardChunkEntry[] {
  if (footer.length < AEF_INDEX_ENTRIES * 16) {
    throw new Error(`Zarr shard index footer too small (${footer.length} bytes).`);
  }
  const entries: ShardChunkEntry[] = new Array(AEF_INDEX_ENTRIES);
  for (let i = 0; i < AEF_INDEX_ENTRIES; i++) {
    const offBig = footer.readBigUInt64LE(i * 16);
    const lenBig = footer.readBigUInt64LE(i * 16 + 8);
    if (offBig === UINT64_MAX || lenBig === UINT64_MAX || lenBig === 0n) {
      entries[i] = { offset: -1, length: 0 };
    } else {
      entries[i] = { offset: Number(offBig), length: Number(lenBig) };
    }
  }
  return entries;
}

export function tilePixelToLatLon(
  z: number,
  x: number,
  y: number,
  px: number,
  py: number,
  tileSize = 256
): { lat: number; lon: number } {
  const n = 2 ** z;
  const lon = ((x + (px + 0.5) / tileSize) / n) * 360 - 180;
  const mercN = Math.PI * (1 - (2 * (y + (py + 0.5) / tileSize)) / n);
  const lat = (Math.atan(Math.sinh(mercN)) * 180) / Math.PI;
  return { lat, lon };
}

export function bandNameToIndex(band: string): number {
  const m = /^A(\d{2})$/i.exec(band.trim());
  if (!m) return 0;
  const idx = Number(m[1]);
  return idx >= 0 && idx < ALPHAEARTH_BAND_COUNT ? idx : 0;
}

function interpolateHexPalette(stops: [number, number, number][], t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac),
  ];
}

const DRIFT_STOPS: [number, number, number][] = [
  [15, 23, 42], // #0f172a
  [2, 132, 199], // #0284c7
  [16, 185, 129], // #10b981
  [245, 158, 11], // #f59e0b
  [239, 68, 68], // #ef4444
];

const SIMILARITY_STOPS: [number, number, number][] = [
  [9, 13, 26], // #090d1a
  [30, 58, 138], // #1e3a8a
  [6, 182, 212], // #06b6d4
  [52, 211, 153], // #34d399
  [253, 224, 71], // #fde047
];

export function colorizeRgb64D(rVal: number, gVal: number, bVal: number): [number, number, number, number] {
  const scale = (v: number) => Math.max(0, Math.min(255, Math.round(((v + 0.3) / 0.6) * 255)));
  return [scale(rVal), scale(gVal), scale(bVal), 232];
}

export function colorizeDrift(drift: number): [number, number, number, number] {
  const t = Math.max(0, Math.min(1, drift / 0.35));
  const [r, g, b] = interpolateHexPalette(DRIFT_STOPS, t);
  const alpha = drift < 0.025 ? 150 : 228;
  return [r, g, b, alpha];
}

export function colorizeSimilarity(similarity: number): [number, number, number, number] {
  const t = Math.max(0, Math.min(1, (similarity - 0.55) / 0.45));
  const [r, g, b] = interpolateHexPalette(SIMILARITY_STOPS, t);
  const alpha = similarity < 0.55 ? 85 : 228;
  return [r, g, b, alpha];
}

// Bounded in-memory LRU caches with in-flight deduplication
class BoundedLru<K, V> {
  private readonly map = new Map<K, V>();
  private readonly maxEntries: number;
  constructor(maxEntries: number) {
    this.maxEntries = maxEntries;
  }
  get(key: K): V | undefined {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }
  set(key: K, val: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, val);
    if (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }
}

const shardIndexCache = new BoundedLru<string, ShardChunkEntry[] | null>(128);
const shardIndexInFlight = new Map<string, Promise<ShardChunkEntry[] | null>>();

// 24 decompressed chunks * 4 MB = ~96 MB max heap footprint
const chunkDataCache = new BoundedLru<string, Int8Array | null>(24);
const chunkDataInFlight = new Map<string, Promise<Int8Array | null>>();

function buildShardUrl(year: number, sy: number, sx: number): string {
  const tIdx = yearToTimeIndex(year);
  return `${AEF_MOSAIC_BASE_URL}/embeddings/c/${tIdx}/0/${sy}/${sx}`;
}

async function fetchShardIndex(year: number, sy: number, sx: number): Promise<ShardChunkEntry[] | null> {
  const key = `${year}:${sy}:${sx}`;
  const cached = shardIndexCache.get(key);
  if (cached !== undefined) return cached;

  const existing = shardIndexInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const url = buildShardUrl(year, sy, sx);
      const res = await fetch(url, {
        headers: { Range: `bytes=-${AEF_INDEX_FOOTER_BYTES}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 404 || res.status === 416) {
        shardIndexCache.set(key, null);
        return null;
      }
      if (!res.ok) {
        throw new Error(`Source Coop HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const entries = parseZarrShardIndex(buf);
      shardIndexCache.set(key, entries);
      return entries;
    } catch {
      return null;
    } finally {
      shardIndexInFlight.delete(key);
    }
  })();

  shardIndexInFlight.set(key, task);
  return task;
}

async function fetchInnerChunk(
  year: number,
  sy: number,
  sx: number,
  iy: number,
  ix: number
): Promise<Int8Array | null> {
  const key = `${year}:${sy}:${sx}:${iy}:${ix}`;
  const cached = chunkDataCache.get(key);
  if (cached !== undefined) return cached;

  const existing = chunkDataInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const index = await fetchShardIndex(year, sy, sx);
      if (!index) {
        chunkDataCache.set(key, null);
        return null;
      }
      const entry = index[iy * AEF_CHUNKS_PER_AXIS + ix];
      if (!entry || entry.offset < 0 || entry.length <= 0) {
        chunkDataCache.set(key, null);
        return null;
      }
      const url = buildShardUrl(year, sy, sx);
      const res = await fetch(url, {
        headers: { Range: `bytes=${entry.offset}-${entry.offset + entry.length - 1}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        return null;
      }
      const compressed = Buffer.from(await res.arrayBuffer());
      const decompressed = zlib.zstdDecompressSync(compressed);
      if (decompressed.length < EXPECTED_CHUNK_BYTES) {
        return null;
      }
      const arr = new Int8Array(
        decompressed.buffer,
        decompressed.byteOffset,
        EXPECTED_CHUNK_BYTES
      );
      chunkDataCache.set(key, arr);
      return arr;
    } catch {
      return null;
    } finally {
      chunkDataInFlight.delete(key);
    }
  })();

  chunkDataInFlight.set(key, task);
  return task;
}

function readPixelVectorFromChunk(
  chunk: Int8Array,
  px: number,
  py: number
): Float32Array | null {
  const stride = AEF_CHUNK_SIZE * AEF_CHUNK_SIZE;
  const offsetPx = py * AEF_CHUNK_SIZE + px;
  const firstQ = chunk[offsetPx];
  if (firstQ === AEF_NODATA_INT8) return null;
  const vec = new Float32Array(ALPHAEARTH_BAND_COUNT);
  for (let b = 0; b < ALPHAEARTH_BAND_COUNT; b++) {
    const q = chunk[b * stride + offsetPx];
    if (q === AEF_NODATA_INT8) return null;
    const val = dequantizeAefInt8(q);
    if (val === null) return null;
    vec[b] = val;
  }
  return vec;
}

function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < ALPHAEARTH_BAND_COUNT; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA <= 1e-12 || normB <= 1e-12) return 0;
  return Math.max(-1, Math.min(1, dot / Math.sqrt(normA * normB)));
}

export async function getPublicAlphaEarthVectorAtPoint(
  year: number,
  lat: number,
  lon: number
): Promise<Float32Array | null> {
  const grid = latLonToAefGrid(lat, lon);
  if (!grid) return null;
  const chunk = await fetchInnerChunk(year, grid.sy, grid.sx, grid.iy, grid.ix);
  if (!chunk) return null;
  return readPixelVectorFromChunk(chunk, grid.px, grid.py);
}

async function runConcurrency<T>(tasks: Array<() => Promise<T>>, concurrency = 4): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const i = cursor++;
      results[i] = await tasks[i]();
    }
  });
  await Promise.all(workers);
  return results;
}

export async function runAlphaEarthPublicZarrAnalysis(
  normalized: NormalizedAlphaEarthParams
): Promise<AlphaEarthLiveResult> {
  const startedAt = Date.now();
  const centerGrid = latLonToAefGrid(normalized.lat, normalized.lon);
  if (!centerGrid) {
    throw Object.assign(
      new Error('Zone hors couverture AlphaEarth 64D (±83.5° latitude).'),
      { statusCode: 400 }
    );
  }

  const chunkEnd = await fetchInnerChunk(
    normalized.yearEnd,
    centerGrid.sy,
    centerGrid.sx,
    centerGrid.iy,
    centerGrid.ix
  );

  // Sample exact 64D center vector (fallback to nearest valid pixel within 5px if exact pixel is masked water)
  let centerVec = chunkEnd ? readPixelVectorFromChunk(chunkEnd, centerGrid.px, centerGrid.py) : null;
  if (!centerVec && chunkEnd) {
    outer: for (let r = 1; r <= 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = centerGrid.px + dx;
          const ny = centerGrid.py + dy;
          if (nx >= 0 && nx < AEF_CHUNK_SIZE && ny >= 0 && ny < AEF_CHUNK_SIZE) {
            const candidate = readPixelVectorFromChunk(chunkEnd, nx, ny);
            if (candidate) {
              centerVec = candidate;
              break outer;
            }
          }
        }
      }
    }
  }

  const sampleRecord: Record<string, number> = {};
  if (centerVec) {
    for (let i = 0; i < ALPHAEARTH_ALL_BANDS.length; i++) {
      sampleRecord[ALPHAEARTH_ALL_BANDS[i]] = centerVec[i];
    }
  }
  const vectorSummary = summarizeEmbeddingVector(sampleRecord);

  let meanCosineDrift: number | null = null;
  let p90CosineDrift: number | null = null;
  let similarityMean: number | null = null;

  if (normalized.mode === 'drift' && chunkEnd) {
    const chunkStart = await fetchInnerChunk(
      normalized.yearStart,
      centerGrid.sy,
      centerGrid.sx,
      centerGrid.iy,
      centerGrid.ix
    );
    if (chunkStart) {
      const drifts: number[] = [];
      const step = 12; // ~120 m stride inside the 256x256 (~2.5 km) chunk
      for (let py = 8; py < AEF_CHUNK_SIZE; py += step) {
        for (let px = 8; px < AEF_CHUNK_SIZE; px += step) {
          const v1 = readPixelVectorFromChunk(chunkStart, px, py);
          const v2 = readPixelVectorFromChunk(chunkEnd, px, py);
          if (v1 && v2) {
            const drift = Math.max(0, Math.min(2, 1 - cosineSimilarity(v1, v2)));
            drifts.push(drift);
          }
        }
      }
      if (drifts.length > 0) {
        drifts.sort((a, b) => a - b);
        const sum = drifts.reduce((acc, v) => acc + v, 0);
        meanCosineDrift = Number((sum / drifts.length).toFixed(4));
        const p90Idx = Math.min(drifts.length - 1, Math.floor(drifts.length * 0.9));
        p90CosineDrift = Number(drifts[p90Idx].toFixed(4));
      }
    }
  } else if (normalized.mode === 'similarity' && chunkEnd && centerVec) {
    const sims: number[] = [];
    const step = 16;
    for (let py = 8; py < AEF_CHUNK_SIZE; py += step) {
      for (let px = 8; px < AEF_CHUNK_SIZE; px += step) {
        const v = readPixelVectorFromChunk(chunkEnd, px, py);
        if (v) {
          sims.push(Math.max(0, cosineSimilarity(v, centerVec)));
        }
      }
    }
    if (sims.length > 0) {
      const sum = sims.reduce((acc, v) => acc + v, 0);
      similarityMean = Number((sum / sims.length).toFixed(4));
    }
  }

  const cosLat = Math.max(0.25, Math.cos((normalized.lat * Math.PI) / 180));
  const halfLat = 0.045; // ~5 km
  const halfLon = 0.045 / cosLat;
  const bbox: [number, number, number, number] = [
    Number((normalized.lon - halfLon).toFixed(5)),
    Number(Math.max(-83, normalized.lat - halfLat).toFixed(5)),
    Number((normalized.lon + halfLon).toFixed(5)),
    Number(Math.min(83, normalized.lat + halfLat).toFixed(5)),
  ];

  const qs = new URLSearchParams({
    mode: normalized.mode,
    yearStart: String(normalized.yearStart),
    yearEnd: String(normalized.yearEnd),
    bands: normalized.bands.join(','),
    targetLat: normalized.lat.toFixed(5),
    targetLon: normalized.lon.toFixed(5),
  });
  const tileUrl = `/api/alphaearth/tile/{z}/{x}/{y}.png?${qs.toString()}`;
  const latencyMs = Date.now() - startedAt;

  const result = buildAlphaEarthExecutionResult({
    normalized,
    projectId: 'source-coop-open-data',
    authMode: 'public_open_data',
    tileUrl,
    latencyMs,
    meanCosineDrift,
    p90CosineDrift,
    similarityMean,
    vectorSummary,
  });

  result.gee_execution.min_zoom = 12;
  result.gee_execution.zoom = 13;
  result.gee_execution.max_native_zoom = 17;
  result.gee_execution.bbox = bbox;
  return result;
}

let transparentPngCache: Buffer | null = null;
async function getTransparentPng(): Promise<Buffer> {
  if (!transparentPngCache) {
    transparentPngCache = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toBuffer();
  }
  return transparentPngCache;
}

export async function renderPublicAlphaEarthTilePng(params: {
  z: number;
  x: number;
  y: number;
  mode: AlphaEarthAnalysisMode;
  yearStart: number;
  yearEnd: number;
  bands: [string, string, string];
  targetLat: number;
  targetLon: number;
}): Promise<Buffer> {
  const { z, x, y, mode, yearStart, yearEnd, bands, targetLat, targetLon } = params;
  if (!Number.isInteger(z) || z < 12 || z > 18) {
    return getTransparentPng();
  }
  const n = 2 ** z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= n || y >= n) {
    return getTransparentPng();
  }

  const nw = tilePixelToLatLon(z, x, y, 0, 0);
  const se = tilePixelToLatLon(z, x, y, 255, 255);
  const gNW = latLonToAefGrid(nw.lat, nw.lon);
  const gSE = latLonToAefGrid(se.lat, se.lon);
  if (!gNW && !gSE) {
    return getTransparentPng();
  }

  const minGx = Math.max(0, Math.min(gNW?.gx ?? gSE!.gx, gSE?.gx ?? gNW!.gx));
  const maxGx = Math.min(AEF_SHAPE_X - 1, Math.max(gNW?.gx ?? gSE!.gx, gSE?.gx ?? gNW!.gx));
  const minGy = Math.max(0, Math.min(gNW?.gy ?? gSE!.gy, gSE?.gy ?? gNW!.gy));
  const maxGy = Math.min(AEF_SHAPE_Y - 1, Math.max(gNW?.gy ?? gSE!.gy, gSE?.gy ?? gNW!.gy));

  const cMinX = Math.floor(minGx / AEF_CHUNK_SIZE);
  const cMaxX = Math.floor(maxGx / AEF_CHUNK_SIZE);
  const cMinY = Math.floor(minGy / AEF_CHUNK_SIZE);
  const cMaxY = Math.floor(maxGy / AEF_CHUNK_SIZE);

  const chunkCoords: Array<{ sy: number; sx: number; iy: number; ix: number; key: string }> = [];
  for (let cy = cMinY; cy <= cMaxY; cy++) {
    for (let cx = cMinX; cx <= cMaxX; cx++) {
      const sy = Math.floor(cy / AEF_CHUNKS_PER_AXIS);
      const sx = Math.floor(cx / AEF_CHUNKS_PER_AXIS);
      const iy = cy % AEF_CHUNKS_PER_AXIS;
      const ix = cx % AEF_CHUNKS_PER_AXIS;
      chunkCoords.push({ sy, sx, iy, ix, key: `${sy}:${sx}:${iy}:${ix}` });
    }
  }

  if (chunkCoords.length === 0 || chunkCoords.length > 20) {
    return getTransparentPng();
  }

  const chunksEnd = new Map<string, Int8Array | null>();
  const chunksStart = new Map<string, Int8Array | null>();

  await runConcurrency(
    chunkCoords.map((cc) => async () => {
      chunksEnd.set(cc.key, await fetchInnerChunk(yearEnd, cc.sy, cc.sx, cc.iy, cc.ix));
    }),
    4
  );

  if (mode === 'drift') {
    await runConcurrency(
      chunkCoords.map((cc) => async () => {
        chunksStart.set(cc.key, await fetchInnerChunk(yearStart, cc.sy, cc.sx, cc.iy, cc.ix));
      }),
      4
    );
  }

  let refVec: Float32Array | null = null;
  if (mode === 'similarity') {
    refVec = await getPublicAlphaEarthVectorAtPoint(yearEnd, targetLat, targetLon);
    if (!refVec) {
      return getTransparentPng();
    }
  }

  const bandIdx = bands.map(bandNameToIndex) as [number, number, number];
  const stride = AEF_CHUNK_SIZE * AEF_CHUNK_SIZE;
  const rgba = Buffer.alloc(256 * 256 * 4);
  let hasAnyPixel = false;

  for (let py = 0; py < 256; py++) {
    const mercN = Math.PI * (1 - (2 * (y + (py + 0.5) / 256)) / n);
    const lat = (Math.atan(Math.sinh(mercN)) * 180) / Math.PI;
    const gy = Math.floor((AEF_ORIGIN_LAT - lat) / AEF_GSD_DEG);
    if (gy < 0 || gy >= AEF_SHAPE_Y) continue;
    const sy = Math.floor(gy / AEF_SHARD_SIZE);
    const remY = gy % AEF_SHARD_SIZE;
    const iy = Math.floor(remY / AEF_CHUNK_SIZE);
    const lpy = remY % AEF_CHUNK_SIZE;

    for (let px = 0; px < 256; px++) {
      const lon = ((x + (px + 0.5) / 256) / n) * 360 - 180;
      const gx = Math.floor((lon - AEF_ORIGIN_LON) / AEF_GSD_DEG);
      if (gx < 0 || gx >= AEF_SHAPE_X) continue;
      const sx = Math.floor(gx / AEF_SHARD_SIZE);
      const remX = gx % AEF_SHARD_SIZE;
      const ix = Math.floor(remX / AEF_CHUNK_SIZE);
      const lpx = remX % AEF_CHUNK_SIZE;

      const cKey = `${sy}:${sx}:${iy}:${ix}`;
      const cEnd = chunksEnd.get(cKey);
      if (!cEnd) continue;
      const offsetPx = lpy * AEF_CHUNK_SIZE + lpx;

      let rgbaTuple: [number, number, number, number] | null = null;

      if (mode === 'rgb') {
        const q0 = cEnd[bandIdx[0] * stride + offsetPx];
        const q1 = cEnd[bandIdx[1] * stride + offsetPx];
        const q2 = cEnd[bandIdx[2] * stride + offsetPx];
        const v0 = dequantizeAefInt8(q0);
        const v1 = dequantizeAefInt8(q1);
        const v2 = dequantizeAefInt8(q2);
        if (v0 !== null && v1 !== null && v2 !== null) {
          rgbaTuple = colorizeRgb64D(v0, v1, v2);
        }
      } else if (mode === 'drift') {
        const cStart = chunksStart.get(cKey);
        if (cStart) {
          const v1 = readPixelVectorFromChunk(cStart, lpx, lpy);
          const v2 = readPixelVectorFromChunk(cEnd, lpx, lpy);
          if (v1 && v2) {
            const drift = Math.max(0, Math.min(2, 1 - cosineSimilarity(v1, v2)));
            rgbaTuple = colorizeDrift(drift);
          }
        }
      } else if (mode === 'similarity' && refVec) {
        const v = readPixelVectorFromChunk(cEnd, lpx, lpy);
        if (v) {
          const sim = cosineSimilarity(v, refVec);
          rgbaTuple = colorizeSimilarity(sim);
        }
      }

      if (rgbaTuple) {
        const outIdx = (py * 256 + px) * 4;
        rgba[outIdx] = rgbaTuple[0];
        rgba[outIdx + 1] = rgbaTuple[1];
        rgba[outIdx + 2] = rgbaTuple[2];
        rgba[outIdx + 3] = rgbaTuple[3];
        hasAnyPixel = true;
      }
    }
  }

  if (!hasAnyPixel) {
    return getTransparentPng();
  }

  return sharp(rgba, {
    raw: { width: 256, height: 256, channels: 4 },
  })
    .png({ compressionLevel: 6 })
    .toBuffer();
}
