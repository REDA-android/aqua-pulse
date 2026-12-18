import { TtlCache } from './cache.ts';
import { loadSpectralIndices } from './catalogService.ts';
import { computeHydricRisk } from './hydricRisk.ts';
import { fetchNasaPowerAgro } from './nasaPower.ts';
import {
  CURATED_DOMAINS,
  CURATED_FORMULAS,
  type SpectralSensor,
  applyS2BoaOffset,
  classifyS2Support,
  styleForDomain,
  styleForLandsat,
  styleForS1,
  translateFormulaToLandsat,
  translateFormulaToS1,
  translateFormulaToS2,
} from './spectralFormula.ts';
import { fetchWeatherNextForecast } from './weatherNext.ts';

const STAC_SEARCH_URL = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
const TITILER_ITEM_BASE = 'https://planetarycomputer.microsoft.com/api/data/v1/item';

const timeSeriesCache = new TtlCache<MultiDateTimeSeriesResult>(20 * 60 * 1000, 80);
const timeSeriesStaleCache = new TtlCache<MultiDateTimeSeriesResult>(24 * 60 * 60 * 1000, 120);
const zonalStatsCache = new TtlCache<ZonalStatsResult>(15 * 60 * 1000, 60);
const zonalStaleCache = new TtlCache<ZonalStatsResult>(24 * 60 * 60 * 1000, 120);
const RETRYABLE_STAC_STATUSES = new Set([429, 500, 502, 503, 504]);

async function fetchStacWithRetry(
  url: string,
  init: RequestInit,
  maxAttempts = 3,
  timeoutMs = 15000
): Promise<Response> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const resp = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.ok) return resp;
      if (RETRYABLE_STAC_STATUSES.has(resp.status) && attempt < maxAttempts - 1) {
        const retryAfterSec = Number(resp.headers.get('retry-after'));
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(2500, retryAfterSec * 1000)
            : 450 * 2 ** attempt + Math.round(Math.random() * 180);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return resp;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
        continue;
      }
    }
  }
  throw lastError ?? new Error('Planetary Computer temporairement indisponible');
}

export type AnomalyStatus = 'normal' | 'watch_low' | 'watch_high' | 'anomaly_low' | 'anomaly_high';

export interface SpectralTimePoint {
  date: string;
  scene_id: string;
  cloud_cover_pct: number;
  value: number;
  z_score: number;
  anomaly: AnomalyStatus;
  tile_url: string;
}

export interface ClimateBaselinePoint {
  date: string;
  soil_wetness_top: number | null;
  soil_wetness_root: number | null;
  precip_mm: number | null;
  temp_max_c: number | null;
  soil_z_score: number | null;
}

export interface MultiDateTimeSeriesResult {
  index: string;
  long_name: string;
  domain: string;
  sensor: SpectralSensor;
  expression: string;
  months: number;
  max_cloud_pct: number;
  coordinates: { lat: number; lon: number };
  legend: {
    left: string;
    mid: string;
    right: string;
    meaning: string;
    rescale: string;
    gradient: string;
  };
  stats: {
    count: number;
    mean: number | null;
    std: number | null;
    min: number | null;
    max: number | null;
    latest_value: number | null;
    latest_date: string | null;
    latest_z_score: number | null;
    latest_anomaly: AnomalyStatus;
    delta_first_last: number | null;
    trend_per_year: number | null;
    anomaly_count: number;
  };
  points: SpectralTimePoint[];
  nasa_baseline: {
    days: number;
    mean_soil_wetness_root: number | null;
    total_precip_mm: number;
    mean_temp_max_c: number | null;
    series: ClimateBaselinePoint[];
  };
  source: string;
}

export interface PolygonGeometryMetrics {
  area_m2: number;
  area_ha: number;
  area_km2: number;
  perimeter_km: number;
  centroid: { lat: number; lon: number };
  bbox: [number, number, number, number];
  vertex_count: number;
}

export interface ZonalHistogramBin {
  label: string;
  start: number;
  end: number;
  count: number;
}

export interface ZonalStatsResult {
  index: string;
  long_name: string;
  domain: string;
  sensor: SpectralSensor;
  expression: string;
  scene_id: string;
  scene_date: string;
  cloud_cover_pct: number;
  tile_url: string;
  legend: {
    left: string;
    mid: string;
    right: string;
    meaning: string;
    rescale: string;
    gradient: string;
  };
  geometry: PolygonGeometryMetrics;
  stats: {
    min: number | null;
    p10: number | null;
    median: number | null;
    mean: number | null;
    p90: number | null;
    max: number | null;
    std: number | null;
    valid_pixels: number;
    valid_percent: number;
  };
  histogram: ZonalHistogramBin[];
  source: string;
}

export type WatchMetric =
  | 'spectral_index'
  | 'spectral_zscore'
  | 'hydric_risk'
  | 'temp_max_c'
  | 'precip_7d_mm'
  | 'soil_wetness';

export type WatchOperator = 'lt' | 'lte' | 'gt' | 'gte';
export type WatchSeverity = 'info' | 'warning' | 'critical';

export interface WatchZoneEvaluationInput {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  metric: WatchMetric;
  spectralIndex?: string;
  operator: WatchOperator;
  threshold: number;
  severity: WatchSeverity;
}

export interface WatchZoneEvaluationResult {
  id: string;
  ok: boolean;
  triggered: boolean;
  measured_value: number | null;
  unit: string;
  evaluated_at: string;
  scene_date?: string | null;
  summary: string;
  error?: string;
}

interface ResolvedIndexSpec {
  shortName: string;
  longName: string;
  domain: string;
  sensor: SpectralSensor;
  rawFormula: string;
  expression: string;
  legend: {
    left: string;
    mid: string;
    right: string;
    meaning: string;
    rescale: string;
    gradient: string;
  };
  colormap: string;
  sourceLabel: string;
}

interface StacCandidate {
  id: string;
  datetime: string;
  date: string;
  cloudCover: number;
}

function roundTo(n: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

export function classifyZScoreAnomaly(z: number): AnomalyStatus {
  if (!Number.isFinite(z)) return 'normal';
  if (z <= -1.8) return 'anomaly_low';
  if (z >= 1.8) return 'anomaly_high';
  if (z <= -1.15) return 'watch_low';
  if (z >= 1.15) return 'watch_high';
  return 'normal';
}

export function computeZScoreSeries<T extends { date: string; value: number }>(
  items: T[]
): {
  enriched: Array<T & { z_score: number; anomaly: AnomalyStatus }>;
  mean: number | null;
  std: number | null;
  min: number | null;
  max: number | null;
  deltaFirstLast: number | null;
  trendPerYear: number | null;
  anomalyCount: number;
} {
  const sorted = [...items]
    .filter((i) => Number.isFinite(i.value))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sorted.length === 0) {
    return {
      enriched: [],
      mean: null,
      std: null,
      min: null,
      max: null,
      deltaFirstLast: null,
      trendPerYear: null,
      anomalyCount: 0,
    };
  }

  const values = sorted.map((s) => s.value);
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  const variance =
    values.length > 1
      ? values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length
      : 0;
  const std = Math.sqrt(variance);
  const min = Math.min(...values);
  const max = Math.max(...values);

  let anomalyCount = 0;
  const enriched = sorted.map((item) => {
    const z = std > 1e-6 ? (item.value - mean) / std : 0;
    const anomaly = classifyZScoreAnomaly(z);
    if (anomaly === 'anomaly_low' || anomaly === 'anomaly_high') {
      anomalyCount += 1;
    }
    return {
      ...item,
      value: roundTo(item.value, 4),
      z_score: roundTo(z, 2),
      anomaly,
    };
  });

  const deltaFirstLast =
    sorted.length >= 2 ? roundTo(sorted[sorted.length - 1].value - sorted[0].value, 4) : null;

  // Linear regression slope (value change per 365 days)
  let trendPerYear: number | null = null;
  if (sorted.length >= 2) {
    const t0 = Date.parse(sorted[0].date);
    const xs = sorted.map((s) => (Date.parse(s.date) - t0) / (86400 * 1000 * 365.25));
    const xMean = xs.reduce((a, b) => a + b, 0) / xs.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) {
      const dx = xs[i] - xMean;
      num += dx * (values[i] - mean);
      den += dx * dx;
    }
    if (den > 1e-6) {
      trendPerYear = roundTo(num / den, 4);
    }
  }

  return {
    enriched,
    mean: roundTo(mean, 4),
    std: roundTo(std, 4),
    min: roundTo(min, 4),
    max: roundTo(max, 4),
    deltaFirstLast,
    trendPerYear,
    anomalyCount,
  };
}

/**
 * Picks up to `maxPoints` cloud-clearest scenes evenly distributed across time buckets
 * so the multi-date series spans the full requested 6-24 month window without clustering.
 */
export function sampleEvenlyByTime<T extends { date: string; cloudCover: number }>(
  items: T[],
  maxPoints: number
): T[] {
  if (items.length <= maxPoints) {
    return [...items].sort((a, b) => a.date.localeCompare(b.date));
  }
  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
  const tMin = Date.parse(sorted[0].date);
  const tMax = Date.parse(sorted[sorted.length - 1].date);
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax <= tMin) {
    return sorted.slice(0, maxPoints);
  }

  const bucketCount = Math.max(2, maxPoints);
  const span = tMax - tMin;
  const chosen: T[] = [];
  const usedIndices = new Set<number>();

  for (let b = 0; b < bucketCount; b++) {
    const bStart = tMin + (span * b) / bucketCount;
    const bEnd = b === bucketCount - 1 ? tMax + 1 : tMin + (span * (b + 1)) / bucketCount;
    let bestIdx = -1;
    let bestCloud = Infinity;
    for (let i = 0; i < sorted.length; i++) {
      if (usedIndices.has(i)) continue;
      const ts = Date.parse(sorted[i].date);
      if (ts >= bStart && ts < bEnd) {
        if (sorted[i].cloudCover < bestCloud) {
          bestCloud = sorted[i].cloudCover;
          bestIdx = i;
        }
      }
    }
    if (bestIdx >= 0) {
      usedIndices.add(bestIdx);
      chosen.push(sorted[bestIdx]);
    }
  }

  return chosen.sort((a, b) => a.date.localeCompare(b.date));
}

export function normalizeGeoJsonPolygon(input: unknown): {
  ring: [number, number][];
  feature: {
    type: 'Feature';
    properties: Record<string, unknown>;
    geometry: { type: 'Polygon'; coordinates: [number, number][][] };
  };
} {
  let coords: unknown = null;

  if (input && typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    if (obj.type === 'FeatureCollection' && Array.isArray(obj.features) && obj.features.length > 0) {
      return normalizeGeoJsonPolygon(obj.features[0]);
    }
    if (obj.type === 'Feature' && obj.geometry) {
      return normalizeGeoJsonPolygon(obj.geometry);
    }
    if (obj.type === 'Polygon' && Array.isArray(obj.coordinates) && Array.isArray(obj.coordinates[0])) {
      coords = obj.coordinates[0];
    } else if (
      obj.type === 'MultiPolygon' &&
      Array.isArray(obj.coordinates) &&
      Array.isArray(obj.coordinates[0]) &&
      Array.isArray(obj.coordinates[0][0])
    ) {
      coords = obj.coordinates[0][0];
    } else if (Array.isArray(obj.ring)) {
      coords = obj.ring;
    }
  } else if (Array.isArray(input)) {
    coords = input;
  }

  if (!Array.isArray(coords)) {
    const err = new Error('Polygone GeoJSON invalide : tableau de coordonnées attendu.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const cleaned: [number, number][] = [];
  for (const pt of coords) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (lat < -85 || lat > 85 || lon < -180 || lon > 180) continue;
    cleaned.push([roundTo(lon, 6), roundTo(lat, 6)]);
    if (cleaned.length >= 200) break;
  }

  // Ensure at least 3 distinct vertices
  const distinct = cleaned.filter((pt, idx) => {
    if (idx === 0) return true;
    const prev = cleaned[idx - 1];
    return Math.abs(pt[0] - prev[0]) > 1e-7 || Math.abs(pt[1] - prev[1]) > 1e-7;
  });

  if (distinct.length < 3) {
    const err = new Error('Le polygone AOI doit contenir au moins 3 sommets distincts.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const first = distinct[0];
  const last = distinct[distinct.length - 1];
  const isClosed = Math.abs(first[0] - last[0]) < 1e-7 && Math.abs(first[1] - last[1]) < 1e-7;
  const closedRing: [number, number][] = isClosed ? distinct : [...distinct, [first[0], first[1]]];

  if (closedRing.length < 4) {
    const err = new Error('Le polygone AOI fermé doit contenir au moins 3 sommets valides.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  return {
    ring: closedRing,
    feature: {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [closedRing],
      },
    },
  };
}

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Computes spherical geodesic area (Chamberlain & Duquette formula), perimeter, centroid, and bbox.
 * Expects a closed [lon, lat] ring.
 */
export function computePolygonGeometryMetrics(closedRing: [number, number][]): PolygonGeometryMetrics {
  const R = 6378137;
  const toRad = Math.PI / 180;
  const n = closedRing.length - 1;

  let areaSum = 0;
  let perimeterKm = 0;
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  let sumLat = 0;
  let sumLon = 0;

  for (let i = 0; i < n; i++) {
    const [lon1, lat1] = closedRing[i];
    const [lon2, lat2] = closedRing[i + 1];
    west = Math.min(west, lon1);
    east = Math.max(east, lon1);
    south = Math.min(south, lat1);
    north = Math.max(north, lat1);
    sumLat += lat1;
    sumLon += lon1;

    perimeterKm += haversineDistanceKm(lat1, lon1, lat2, lon2);

    const p1Lon = lon1 * toRad;
    const p2Lon = lon2 * toRad;
    const p1Lat = lat1 * toRad;
    const p2Lat = lat2 * toRad;
    areaSum += (p2Lon - p1Lon) * (2 + Math.sin(p1Lat) + Math.sin(p2Lat));
  }

  const areaM2 = Math.abs((areaSum * R * R) / 2);
  const areaHa = areaM2 / 10000;
  const areaKm2 = areaM2 / 1_000_000;

  return {
    area_m2: Math.round(areaM2),
    area_ha: roundTo(areaHa, 2),
    area_km2: roundTo(areaKm2, 3),
    perimeter_km: roundTo(perimeterKm, 3),
    centroid: {
      lat: roundTo(sumLat / Math.max(1, n), 5),
      lon: roundTo(sumLon / Math.max(1, n), 5),
    },
    bbox: [roundTo(west, 5), roundTo(south, 5), roundTo(east, 5), roundTo(north, 5)],
    vertex_count: n,
  };
}

export function evaluateThresholdCondition(
  value: number,
  operator: WatchOperator,
  threshold: number
): boolean {
  if (!Number.isFinite(value) || !Number.isFinite(threshold)) return false;
  switch (operator) {
    case 'lt':
      return value < threshold;
    case 'lte':
      return value <= threshold;
    case 'gt':
      return value > threshold;
    case 'gte':
      return value >= threshold;
    default:
      return false;
  }
}

async function resolveSpectralIndexSpec(indexName: string): Promise<ResolvedIndexSpec> {
  const indices = await loadSpectralIndices();
  const normalized = indexName.trim().toLowerCase();
  const target = indices.find((i) => i.short_name.toLowerCase() === normalized);
  const curatedKey = Object.keys(CURATED_FORMULAS).find((k) => k.toLowerCase() === normalized);

  if (!target && !curatedKey) {
    const err = new Error(
      `Indice spectral inconnu : ${indexName.trim()}. Aucun indice de substitution ne sera appliqué.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const shortName = target ? target.short_name : curatedKey!;
  const longName = target ? target.long_name : shortName;
  const rawFormula = target ? target.formula : CURATED_FORMULAS[curatedKey!];
  const domain = target
    ? target.application_domain
    : (CURATED_DOMAINS[shortName.toUpperCase()] ?? 'water');

  const support = classifyS2Support(shortName, rawFormula);
  if (!support.computable || !support.sensor) {
    const err = new Error(
      `Indice ${shortName} indisponible (${support.reason || 'bandes incompatibles'}).`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  if (support.sensor === 'sentinel-1-rtc') {
    const expr = translateFormulaToS1(shortName, rawFormula);
    if (!expr) {
      const err = new Error(`Formule Radar SAR invalide pour ${shortName}.`) as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }
    const style = styleForS1(domain, shortName, expr);
    return {
      shortName,
      longName,
      domain,
      sensor: 'sentinel-1-rtc',
      rawFormula,
      expression: expr,
      colormap: style.colormap,
      legend: {
        left: style.legend_left,
        mid: style.legend_mid,
        right: style.legend_right,
        meaning: style.legend_meaning,
        rescale: style.rescale,
        gradient: style.gradient,
      },
      sourceLabel: 'Planetary Computer · Sentinel-1 RTC SAR (10m)',
    };
  }

  if (support.sensor === 'landsat-c2-l2') {
    const expr = translateFormulaToLandsat(shortName, rawFormula);
    if (!expr) {
      const err = new Error(`Formule Landsat invalide pour ${shortName}.`) as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }
    const style = styleForLandsat(domain, shortName, rawFormula);
    return {
      shortName,
      longName,
      domain,
      sensor: 'landsat-c2-l2',
      rawFormula,
      expression: expr,
      colormap: style.colormap,
      legend: {
        left: style.legend_left,
        mid: style.legend_mid,
        right: style.legend_right,
        meaning: style.legend_meaning,
        rescale: style.rescale,
        gradient: style.gradient,
      },
      sourceLabel: 'Planetary Computer · Landsat 8/9 C2 L2 (30m)',
    };
  }

  const s2Base = translateFormulaToS2(shortName, rawFormula);
  if (!s2Base) {
    const err = new Error(`Formule Sentinel-2 invalide pour ${shortName}.`) as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }
  const expr = applyS2BoaOffset(s2Base);
  const style = styleForDomain(domain, shortName, rawFormula);
  return {
    shortName,
    longName,
    domain,
    sensor: 'sentinel-2-l2a',
    rawFormula,
    expression: expr,
    colormap: style.colormap,
    legend: {
      left: style.legend_left,
      mid: style.legend_mid,
      right: style.legend_right,
      meaning: style.legend_meaning,
      rescale: style.rescale,
      gradient: style.gradient,
    },
    sourceLabel: 'Planetary Computer · Sentinel-2 L2A (10m)',
  };
}

function buildItemTileUrl(spec: ResolvedIndexSpec, itemId: string): string {
  const params = new URLSearchParams({
    collection: spec.sensor,
    item: itemId,
    expression: spec.expression,
    asset_as_band: 'true',
    rescale: spec.legend.rescale,
    colormap_name: spec.colormap,
  });
  return `${TITILER_ITEM_BASE}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.webp?${params.toString()}`;
}

async function searchStacScenes(params: {
  sensor: SpectralSensor;
  intersects: Record<string, unknown>;
  months: number;
  maxCloudPct: number;
  limit?: number;
}): Promise<StacCandidate[]> {
  const now = new Date();
  const startDt = new Date(now.getTime() - params.months * 30.5 * 86400 * 1000);
  const datetime = `${startDt.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`;

  const body: Record<string, unknown> = {
    collections: [params.sensor],
    intersects: params.intersects,
    datetime,
    limit: params.limit ?? 80,
    sortby: [{ field: 'datetime', direction: 'desc' }],
  };

  if (params.sensor === 'sentinel-2-l2a') {
    body.query = { 'eo:cloud_cover': { lt: params.maxCloudPct } };
  } else if (params.sensor === 'landsat-c2-l2') {
    body.query = {
      'eo:cloud_cover': { lt: params.maxCloudPct },
      platform: { in: ['landsat-8', 'landsat-9'] },
    };
  }

  const resp = await fetchStacWithRetry(
    STAC_SEARCH_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    3,
    12000
  );
  if (!resp.ok) {
    const err = new Error(`Planetary Computer STAC HTTP ${resp.status}`) as Error & {
      statusCode?: number;
    };
    if (resp.status === 429) err.statusCode = 429;
    throw err;
  }

  const data = (await resp.json()) as {
    features?: Array<{
      id?: string;
      properties?: { datetime?: string; 'eo:cloud_cover'?: number };
    }>;
  };

  const features = data.features ?? [];
  const byDate = new Map<string, StacCandidate>();
  for (const f of features) {
    if (!f.id || !f.properties?.datetime) continue;
    const date = f.properties.datetime.slice(0, 10);
    const cloudCover =
      params.sensor === 'sentinel-1-rtc'
        ? 0
        : roundTo(Number(f.properties['eo:cloud_cover'] ?? 0), 1);
    const existing = byDate.get(date);
    if (!existing || cloudCover < existing.cloudCover) {
      byDate.set(date, {
        id: f.id,
        datetime: f.properties.datetime,
        date,
        cloudCover,
      });
    }
  }
  return Array.from(byDate.values());
}

async function sampleTitilerPointValue(
  spec: ResolvedIndexSpec,
  itemId: string,
  lat: number,
  lon: number
): Promise<number | null> {
  const qs = new URLSearchParams({
    collection: spec.sensor,
    item: itemId,
    expression: spec.expression,
    asset_as_band: 'true',
  });
  const url = `${TITILER_ITEM_BASE}/point/${roundTo(lon, 5)},${roundTo(lat, 5)}?${qs.toString()}`;
  try {
    const resp = await fetchStacWithRetry(url, {}, 2, 10000);
    if (!resp.ok) return null;
    const payload = (await resp.json()) as { values?: unknown[] };
    const raw = Array.isArray(payload.values) ? Number(payload.values[0]) : NaN;
    if (!Number.isFinite(raw) || Math.abs(raw) > 1e5) return null;
    return raw;
  } catch {
    return null;
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx]);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function fetchMultiDateSpectralSeries(params: {
  lat: number;
  lon: number;
  index: string;
  months?: number;
  maxCloudPct?: number;
}): Promise<MultiDateTimeSeriesResult> {
  const months = Math.max(3, Math.min(24, Math.round(params.months ?? 12)));
  const maxCloudPct = Math.max(5, Math.min(80, Math.round(params.maxCloudPct ?? 35)));
  const cacheKey = `${params.lat.toFixed(3)},${params.lon.toFixed(3)},${params.index.trim().toUpperCase()},${months},${maxCloudPct}`;

  try {
    const fresh = await timeSeriesCache.getOrCompute(cacheKey, async () => {
      const spec = await resolveSpectralIndexSpec(params.index);

    const nasaDays = Math.min(365, Math.max(90, months * 30));
    const [candidates, nasaData] = await Promise.all([
      searchStacScenes({
        sensor: spec.sensor,
        intersects: { type: 'Point', coordinates: [params.lon, params.lat] },
        months,
        maxCloudPct,
        limit: 90,
      }),
      fetchNasaPowerAgro(params.lat, params.lon, nasaDays).catch(() => null),
    ]);

    const selected = sampleEvenlyByTime(candidates, months >= 18 ? 12 : 9);

    const sampledRaw = await mapWithConcurrency(selected, 4, async (scene) => {
      const val = await sampleTitilerPointValue(spec, scene.id, params.lat, params.lon);
      if (val === null) return null;
      return {
        date: scene.date,
        scene_id: scene.id,
        cloud_cover_pct: scene.cloudCover,
        value: val,
        tile_url: buildItemTileUrl(spec, scene.id),
      };
    });

    const validSamples = sampledRaw.filter(
      (s): s is NonNullable<typeof s> => s !== null
    );

    const zStats = computeZScoreSeries(validSamples);
    const points: SpectralTimePoint[] = zStats.enriched;
    const latest = points.length > 0 ? points[points.length - 1] : null;

    // Build NASA POWER climate baseline (downsampled to weekly averages if > 90 days for crisp charts)
    const nasaSeriesRaw = nasaData?.series ?? [];
    const validSoil = nasaSeriesRaw
      .map((p) => p.soil_wetness_root)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const soilMean =
      validSoil.length > 0 ? validSoil.reduce((a, b) => a + b, 0) / validSoil.length : null;
    const soilStd =
      validSoil.length > 1 && soilMean !== null
        ? Math.sqrt(
            validSoil.reduce((acc, v) => acc + (v - soilMean) ** 2, 0) / validSoil.length
          )
        : 0;

    const bucketSize = nasaSeriesRaw.length > 120 ? 7 : nasaSeriesRaw.length > 60 ? 3 : 1;
    const climateSeries: ClimateBaselinePoint[] = [];
    for (let i = 0; i < nasaSeriesRaw.length; i += bucketSize) {
      const slice = nasaSeriesRaw.slice(i, i + bucketSize);
      const avg = (arr: (number | null)[]) => {
        const nums = arr.filter((v): v is number => v !== null && Number.isFinite(v));
        return nums.length ? roundTo(nums.reduce((a, b) => a + b, 0) / nums.length, 3) : null;
      };
      const sum = (arr: (number | null)[]) => {
        const nums = arr.filter((v): v is number => v !== null && Number.isFinite(v));
        return nums.length ? roundTo(nums.reduce((a, b) => a + b, 0), 2) : null;
      };
      const rootAvg = avg(slice.map((s) => s.soil_wetness_root));
      const soilZ =
        rootAvg !== null && soilMean !== null && soilStd > 1e-5
          ? roundTo((rootAvg - soilMean) / soilStd, 2)
          : null;
      climateSeries.push({
        date: slice[slice.length - 1].date,
        soil_wetness_top: avg(slice.map((s) => s.soil_wetness_top)),
        soil_wetness_root: rootAvg,
        precip_mm: sum(slice.map((s) => s.precip_mm)),
        temp_max_c: avg(slice.map((s) => s.temp_max_c)),
        soil_z_score: soilZ,
      });
    }

    return {
      index: spec.shortName,
      long_name: spec.longName,
      domain: spec.domain,
      sensor: spec.sensor,
      expression: spec.expression,
      months,
      max_cloud_pct: maxCloudPct,
      coordinates: { lat: roundTo(params.lat, 5), lon: roundTo(params.lon, 5) },
      legend: spec.legend,
      stats: {
        count: points.length,
        mean: zStats.mean,
        std: zStats.std,
        min: zStats.min,
        max: zStats.max,
        latest_value: latest ? latest.value : null,
        latest_date: latest ? latest.date : null,
        latest_z_score: latest ? latest.z_score : null,
        latest_anomaly: latest ? latest.anomaly : 'normal',
        delta_first_last: zStats.deltaFirstLast,
        trend_per_year: zStats.trendPerYear,
        anomaly_count: zStats.anomalyCount,
      },
      points,
      nasa_baseline: {
        days: nasaSeriesRaw.length,
        mean_soil_wetness_root: nasaData?.summary.mean_soil_wetness_root ?? null,
        total_precip_mm: nasaData?.summary.total_precip_30d_mm ?? 0,
        mean_temp_max_c: nasaData?.summary.mean_temp_max_c ?? null,
        series: climateSeries,
      },
      source: `${spec.sourceLabel} + NASA POWER`,
    };
    });
    timeSeriesStaleCache.set(cacheKey, fresh);
    return fresh;
  } catch (err) {
    const stale = timeSeriesStaleCache.get(cacheKey);
    if (stale) {
      return {
        ...stale,
        source: `${stale.source} (Cache)`,
      };
    }
    throw err;
  }
}

export async function computeZonalStatistics(params: {
  polygon: unknown;
  index: string;
}): Promise<ZonalStatsResult> {
  const { ring, feature } = normalizeGeoJsonPolygon(params.polygon);
  const geom = computePolygonGeometryMetrics(ring);

  if (geom.area_km2 > 25000) {
    const err = new Error(
      `Zone AOI trop vaste (${geom.area_km2.toFixed(0)} km²). Réduisez le polygone sous 25 000 km² pour des statistiques zonales haute résolution.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const spec = await resolveSpectralIndexSpec(params.index);
  const cacheKey = `${spec.shortName}:${geom.bbox.join(',')}:${geom.vertex_count}`;

  try {
    const fresh = await zonalStatsCache.getOrCompute(cacheKey, async () => {
      let candidates = await searchStacScenes({
        sensor: spec.sensor,
        intersects: feature.geometry,
        months: 6,
        maxCloudPct: 25,
        limit: 25,
      });

      if (candidates.length === 0) {
        candidates = await searchStacScenes({
          sensor: spec.sensor,
          intersects: feature.geometry,
          months: 18,
          maxCloudPct: 60,
          limit: 25,
        });
      }

      if (candidates.length === 0) {
        const err = new Error(
          `Aucune scène ${spec.sensor} claire trouvée sur ce polygone AOI.`
        ) as Error & { statusCode?: number };
        err.statusCode = 404;
        throw err;
      }

      // Pick clearest recent scenes (try up to 3 candidates on transient errors or empty pixel overlap)
      const rankedScenes = [...candidates]
        .sort((a, b) => {
          if (Math.abs(a.cloudCover - b.cloudCover) > 8) return a.cloudCover - b.cloudCover;
          return b.date.localeCompare(a.date);
        })
        .slice(0, 3);

      let chosenScene = rankedScenes[0];
      let chosenBand: {
        min?: number;
        max?: number;
        mean?: number;
        median?: number;
        std?: number;
        percentile_10?: number;
        percentile_90?: number;
        valid_pixels?: number;
        valid_percent?: number;
        histogram?: [number[], number[]];
      } | null = null;
      let lastUpstreamErr: Error | null = null;

      for (const candidate of rankedScenes) {
        const qs = new URLSearchParams({
          collection: spec.sensor,
          item: candidate.id,
          expression: spec.expression,
          asset_as_band: 'true',
          max_size: '512',
          histogram_bins: '10',
        });
        qs.append('p', '10');
        qs.append('p', '90');

        const statUrl = `${TITILER_ITEM_BASE}/statistics?${qs.toString()}`;
        try {
          const resp = await fetchStacWithRetry(
            statUrl,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(feature),
            },
            3,
            18000
          );

          if (!resp.ok) {
            const text = await resp.text().catch(() => '');
            const err = new Error(
              `Planetary Computer Zonal Stats HTTP ${resp.status}: ${text.slice(0, 140)}`
            ) as Error & { statusCode?: number };
            if (resp.status === 429) err.statusCode = 429;
            lastUpstreamErr = err;
            continue;
          }

          const payload = (await resp.json()) as {
            properties?: {
              statistics?: Record<
                string,
                {
                  min?: number;
                  max?: number;
                  mean?: number;
                  median?: number;
                  std?: number;
                  percentile_10?: number;
                  percentile_90?: number;
                  valid_pixels?: number;
                  valid_percent?: number;
                  histogram?: [number[], number[]];
                }
              >;
            };
          };

          const statsMap = payload.properties?.statistics ?? {};
          const firstBandKey = Object.keys(statsMap)[0];
          const band = firstBandKey ? statsMap[firstBandKey] : null;
          if (band && band.valid_pixels) {
            chosenScene = candidate;
            chosenBand = band;
            break;
          }
        } catch (err) {
          lastUpstreamErr = err instanceof Error ? err : new Error(String(err));
        }
      }

      if (!chosenBand || !chosenBand.valid_pixels) {
        if (lastUpstreamErr) {
          throw lastUpstreamErr;
        }
        const err = new Error(
          `Aucun pixel satellite valide dans ce polygone pour ${spec.shortName} (scène ${chosenScene.date}).`
        ) as Error & { statusCode?: number };
        err.statusCode = 404;
        throw err;
      }

      const safeNum = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v) ? roundTo(v, 4) : null;

      const histogram: ZonalHistogramBin[] = [];
      if (
        Array.isArray(chosenBand.histogram) &&
        Array.isArray(chosenBand.histogram[0]) &&
        Array.isArray(chosenBand.histogram[1])
      ) {
        const [counts, edges] = chosenBand.histogram;
        for (let i = 0; i < counts.length; i++) {
          const start = Number(edges[i] ?? 0);
          const end = Number(edges[i + 1] ?? start);
          histogram.push({
            label: `${roundTo((start + end) / 2, 2)}`,
            start: roundTo(start, 3),
            end: roundTo(end, 3),
            count: Math.round(Number(counts[i] ?? 0)),
          });
        }
      }

      return {
        index: spec.shortName,
        long_name: spec.longName,
        domain: spec.domain,
        sensor: spec.sensor,
        expression: spec.expression,
        scene_id: chosenScene.id,
        scene_date: chosenScene.date,
        cloud_cover_pct: chosenScene.cloudCover,
        tile_url: buildItemTileUrl(spec, chosenScene.id),
        legend: spec.legend,
        geometry: geom,
        stats: {
          min: safeNum(chosenBand.min),
          p10: safeNum(chosenBand.percentile_10),
          median: safeNum(chosenBand.median),
          mean: safeNum(chosenBand.mean),
          p90: safeNum(chosenBand.percentile_90),
          max: safeNum(chosenBand.max),
          std: safeNum(chosenBand.std),
          valid_pixels: Math.round(Number(chosenBand.valid_pixels ?? 0)),
          valid_percent: roundTo(Number(chosenBand.valid_percent ?? 0), 1),
        },
        histogram,
        source: spec.sourceLabel,
      };
    });
    zonalStaleCache.set(cacheKey, fresh);
    return fresh;
  } catch (err) {
    const stale = zonalStaleCache.get(cacheKey);
    if (stale) {
      return {
        ...stale,
        source: `${stale.source} (Cache)`,
      };
    }
    throw err;
  }
}

export async function evaluateWatchZone(
  zone: WatchZoneEvaluationInput
): Promise<WatchZoneEvaluationResult> {
  const evaluatedAt = new Date().toISOString();
  const opLabel =
    zone.operator === 'lt'
      ? '<'
      : zone.operator === 'lte'
      ? '≤'
      : zone.operator === 'gt'
      ? '>'
      : '≥';

  try {
    if (zone.metric === 'spectral_index') {
      const idx = zone.spectralIndex || 'NDWI';
      const spec = await resolveSpectralIndexSpec(idx);
      const candidates = await searchStacScenes({
        sensor: spec.sensor,
        intersects: { type: 'Point', coordinates: [zone.longitude, zone.latitude] },
        months: 6,
        maxCloudPct: 35,
        limit: 12,
      });
      if (candidates.length === 0) {
        return {
          id: zone.id,
          ok: false,
          triggered: false,
          measured_value: null,
          unit: '',
          evaluated_at: evaluatedAt,
          summary: `Aucune scène claire récente pour ${spec.shortName}.`,
          error: 'Aucune scène disponible',
        };
      }
      const best = candidates[0];
      const val = await sampleTitilerPointValue(spec, best.id, zone.latitude, zone.longitude);
      if (val === null) {
        return {
          id: zone.id,
          ok: false,
          triggered: false,
          measured_value: null,
          unit: '',
          evaluated_at: evaluatedAt,
          scene_date: best.date,
          summary: `Pixel invalide sur la scène ${best.date}.`,
          error: 'Pixel invalide',
        };
      }
      const rounded = roundTo(val, 3);
      const triggered = evaluateThresholdCondition(rounded, zone.operator, zone.threshold);
      return {
        id: zone.id,
        ok: true,
        triggered,
        measured_value: rounded,
        unit: '',
        evaluated_at: evaluatedAt,
        scene_date: best.date,
        summary: `${spec.shortName} = ${rounded} (${best.date}) · seuil ${opLabel} ${zone.threshold}`,
      };
    }

    if (zone.metric === 'spectral_zscore') {
      const idx = zone.spectralIndex || 'NDWI';
      const ts = await fetchMultiDateSpectralSeries({
        lat: zone.latitude,
        lon: zone.longitude,
        index: idx,
        months: 12,
        maxCloudPct: 35,
      });
      const z = ts.stats.latest_z_score;
      if (z === null) {
        return {
          id: zone.id,
          ok: false,
          triggered: false,
          measured_value: null,
          unit: 'σ',
          evaluated_at: evaluatedAt,
          summary: `Historique insuffisant pour le Z-score ${ts.index}.`,
          error: 'Historique insuffisant',
        };
      }
      const triggered = evaluateThresholdCondition(z, zone.operator, zone.threshold);
      return {
        id: zone.id,
        ok: true,
        triggered,
        measured_value: z,
        unit: 'σ',
        evaluated_at: evaluatedAt,
        scene_date: ts.stats.latest_date,
        summary: `Z-score ${ts.index} = ${z > 0 ? `+${z}` : z}σ (${ts.stats.latest_date || 'récent'}) · seuil ${opLabel} ${zone.threshold}σ`,
      };
    }

    // Hydric risk & meteorological metrics
    const [nasa, weather] = await Promise.all([
      fetchNasaPowerAgro(zone.latitude, zone.longitude, 30),
      fetchWeatherNextForecast(zone.latitude, zone.longitude, 7),
    ]);

    if (zone.metric === 'hydric_risk') {
      const risk = computeHydricRisk(nasa, weather);
      const triggered = evaluateThresholdCondition(risk.score, zone.operator, zone.threshold);
      return {
        id: zone.id,
        ok: true,
        triggered,
        measured_value: risk.score,
        unit: '/100',
        evaluated_at: evaluatedAt,
        summary: `Indice terrain & géologique = ${risk.score}/100 (${risk.label}) · seuil ${opLabel} ${zone.threshold}`,
      };
    }

    if (zone.metric === 'temp_max_c') {
      const tMax = weather.summary.max_temp_7d_c;
      if (tMax === null) {
        return {
          id: zone.id,
          ok: false,
          triggered: false,
          measured_value: null,
          unit: '°C',
          evaluated_at: evaluatedAt,
          summary: 'Température prévisionnelle indisponible.',
        };
      }
      const triggered = evaluateThresholdCondition(tMax, zone.operator, zone.threshold);
      return {
        id: zone.id,
        ok: true,
        triggered,
        measured_value: roundTo(tMax, 1),
        unit: '°C',
        evaluated_at: evaluatedAt,
        summary: `T° max 7j = ${roundTo(tMax, 1)} °C · seuil ${opLabel} ${zone.threshold} °C`,
      };
    }

    if (zone.metric === 'precip_7d_mm') {
      const precip = roundTo(weather.summary.total_precip_7d_mm, 1);
      const triggered = evaluateThresholdCondition(precip, zone.operator, zone.threshold);
      return {
        id: zone.id,
        ok: true,
        triggered,
        measured_value: precip,
        unit: 'mm',
        evaluated_at: evaluatedAt,
        summary: `Pluie 7j = ${precip} mm · seuil ${opLabel} ${zone.threshold} mm`,
      };
    }

    // soil_wetness (root zone %)
    const rootPct =
      nasa.summary.latest_soil_wetness_root !== null
        ? roundTo(nasa.summary.latest_soil_wetness_root * 100, 1)
        : null;
    if (rootPct === null) {
      return {
        id: zone.id,
        ok: false,
        triggered: false,
        measured_value: null,
        unit: '%',
        evaluated_at: evaluatedAt,
        summary: 'Humidité racinaire NASA POWER indisponible.',
      };
    }
    const triggered = evaluateThresholdCondition(rootPct, zone.operator, zone.threshold);
    return {
      id: zone.id,
      ok: true,
      triggered,
      measured_value: rootPct,
      unit: '%',
      evaluated_at: evaluatedAt,
      summary: `Humidité sol = ${rootPct}% · seuil ${opLabel} ${zone.threshold}%`,
    };
  } catch (err) {
    return {
      id: zone.id,
      ok: false,
      triggered: false,
      measured_value: null,
      unit: '',
      evaluated_at: evaluatedAt,
      summary: err instanceof Error ? err.message : 'Erreur lors de l’évaluation',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function evaluateWatchZonesBatch(
  zones: WatchZoneEvaluationInput[]
): Promise<WatchZoneEvaluationResult[]> {
  const capped = zones.slice(0, 12);
  return mapWithConcurrency(capped, 3, evaluateWatchZone);
}
