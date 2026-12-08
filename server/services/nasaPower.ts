import { TtlCache } from './cache.ts';

const NASA_POWER_URL = 'https://power.larc.nasa.gov/api/temporal/daily/point';
const nasaCache = new TtlCache<NasaPowerData>(15 * 60 * 1000, 150);
const nasaStaleCache = new TtlCache<NasaPowerData>(24 * 60 * 60 * 1000, 300);
const RETRYABLE_NASA_STATUSES = new Set([429, 500, 502, 503, 504]);

export interface NasaPoint {
  date: string;
  soil_wetness_top: number | null;
  soil_wetness_root: number | null;
  precip_mm: number | null;
  temp_max_c: number | null;
  solar_mj_m2: number | null;
}

export interface NasaPowerData {
  source: string;
  window: {
    start: string;
    end: string;
    days_with_data: number;
  };
  summary: {
    mean_soil_wetness_top: number | null;
    mean_soil_wetness_root: number | null;
    latest_soil_wetness_root: number | null;
    total_precip_30d_mm: number;
    mean_temp_max_c: number | null;
    peak_temp_max_c: number | null;
  };
  series: NasaPoint[];
}

function formatYmdCompact(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function formatYmdIso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function clean(val: unknown): number | null {
  if (val === null || val === undefined || typeof val !== 'number' || Number.isNaN(val) || val <= -900) {
    return null;
  }
  return roundTo(val, 3);
}

export async function fetchNasaPowerAgro(lat: number, lon: number, days = 30): Promise<NasaPowerData> {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)},${days}`;
  try {
    const fresh = await nasaCache.getOrCompute(cacheKey, () =>
      fetchNasaPowerAgroUncached(lat, lon, days)
    );
    nasaStaleCache.set(cacheKey, fresh);
    return fresh;
  } catch (err) {
    const stale = nasaStaleCache.get(cacheKey);
    if (stale) {
      return {
        ...stale,
        source: `${stale.source} (Cache)`,
      };
    }
    throw err;
  }
}

async function fetchNasaPowerAgroUncached(lat: number, lon: number, days = 30): Promise<NasaPowerData> {
  const endDt = new Date(Date.now() - 5 * 86400 * 1000);
  const startDt = new Date(endDt.getTime() - days * 86400 * 1000);

  const params = new URLSearchParams({
    parameters: 'GWETTOP,GWETROOT,PRECTOTCORR,T2M_MAX,ALLSKY_SFC_SW_DWN',
    community: 'AG',
    longitude: String(roundTo(lon, 4)),
    latitude: String(roundTo(lat, 4)),
    start: formatYmdCompact(startDt),
    end: formatYmdCompact(endDt),
    format: 'JSON',
  });

  const url = `${NASA_POWER_URL}?${params.toString()}`;
  let resp: Response | null = null;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      resp = await fetch(url, { signal: AbortSignal.timeout(18000) });
      if (resp.ok) break;
      if (RETRYABLE_NASA_STATUSES.has(resp.status) && attempt < 2) {
        const retryAfterSec = Number(resp.headers.get('retry-after'));
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(2500, retryAfterSec * 1000)
            : 450 * 2 ** attempt + Math.round(Math.random() * 150);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      const err = new Error(`NASA POWER HTTP ${resp.status}`) as Error & { statusCode?: number };
      if (resp.status === 429) err.statusCode = 429;
      throw err;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if ((err as { statusCode?: number }).statusCode === 429) {
        throw err;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
        continue;
      }
      throw lastError;
    }
  }

  if (!resp || !resp.ok) {
    throw lastError ?? new Error('NASA POWER indisponible');
  }

  const payload = (await resp.json()) as {
    properties?: { parameter?: Record<string, Record<string, number>> };
  };
  const properties = payload.properties?.parameter ?? {};
  const gwetTop = properties.GWETTOP ?? {};
  const gwetRoot = properties.GWETROOT ?? {};
  const precip = properties.PRECTOTCORR ?? {};
  const t2mMax = properties.T2M_MAX ?? {};
  const solar = properties.ALLSKY_SFC_SW_DWN ?? {};

  const dates = Object.keys(gwetTop).sort();
  const series: NasaPoint[] = [];
  const validTop: number[] = [];
  const validRoot: number[] = [];
  const validPrecip: number[] = [];
  const validTmax: number[] = [];

  for (const d of dates) {
    const vt = clean(gwetTop[d]);
    const vr = clean(gwetRoot[d]);
    const vp = clean(precip[d]);
    const vm = clean(t2mMax[d]);
    const vs = clean(solar[d]);

    if (vt !== null) validTop.push(vt);
    if (vr !== null) validRoot.push(vr);
    if (vp !== null) validPrecip.push(vp);
    if (vm !== null) validTmax.push(vm);

    if (vt !== null || vr !== null || vp !== null || vm !== null) {
      series.push({
        date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
        soil_wetness_top: vt,
        soil_wetness_root: vr,
        precip_mm: vp,
        temp_max_c: vm,
        solar_mj_m2: vs,
      });
    }
  }

  const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);

  return {
    source: 'NASA POWER Agroclimatology (Satellite Daily)',
    window: {
      start: formatYmdIso(startDt),
      end: formatYmdIso(endDt),
      days_with_data: series.length,
    },
    summary: {
      mean_soil_wetness_top: validTop.length ? roundTo(sum(validTop) / validTop.length, 3) : null,
      mean_soil_wetness_root: validRoot.length ? roundTo(sum(validRoot) / validRoot.length, 3) : null,
      latest_soil_wetness_root: validRoot.length ? validRoot[validRoot.length - 1] : null,
      total_precip_30d_mm: validPrecip.length ? roundTo(sum(validPrecip), 2) : 0.0,
      mean_temp_max_c: validTmax.length ? roundTo(sum(validTmax) / validTmax.length, 1) : null,
      peak_temp_max_c: validTmax.length ? roundTo(Math.max(...validTmax), 1) : null,
    },
    series,
  };
}

export type SoilMoistureParam = 'GWETTOP' | 'GWETROOT';

export interface SoilMoistureHeatmapData {
  param: SoilMoistureParam;
  param_label: string;
  date: string;
  bbox: [number, number, number, number];
  lats: number[];
  lons: number[];
  values: (number | null)[][];
  point_count: number;
  stats: {
    min: number | null;
    max: number | null;
    mean: number | null;
  };
  source: string;
}

const NASA_POWER_REGIONAL_URL = 'https://power.larc.nasa.gov/api/temporal/daily/regional';
const heatmapCache = new TtlCache<SoilMoistureHeatmapData>(30 * 60 * 1000, 80);

export function parseNasaRegionalHeatmap(
  payload: unknown,
  param: SoilMoistureParam
): SoilMoistureHeatmapData {
  const features = Array.isArray((payload as { features?: unknown[] })?.features)
    ? ((payload as { features: Array<Record<string, unknown>> }).features)
    : [];

  const latSet = new Set<number>();
  const lonSet = new Set<number>();
  const cellMap = new Map<string, number>();
  const dateCounts = new Map<string, number>();

  for (const feat of features) {
    const geom = feat.geometry as { coordinates?: unknown[] } | undefined;
    const coords = Array.isArray(geom?.coordinates) ? geom!.coordinates : null;
    if (!coords || coords.length < 2) continue;

    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const props = feat.properties as { parameter?: Record<string, Record<string, unknown>> } | undefined;
    const paramSeries = props?.parameter?.[param];
    if (!paramSeries || typeof paramSeries !== 'object') continue;

    const datesDesc = Object.keys(paramSeries).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
    let pickedVal: number | null = null;
    let pickedDate: string | null = null;
    for (const d of datesDesc) {
      const cleaned = clean(paramSeries[d]);
      if (cleaned !== null && cleaned >= 0) {
        pickedVal = Math.max(0, Math.min(1, cleaned));
        pickedDate = d;
        break;
      }
    }

    const rLat = roundTo(lat, 4);
    const rLon = roundTo(lon, 4);
    latSet.add(rLat);
    lonSet.add(rLon);

    if (pickedVal !== null && pickedDate) {
      cellMap.set(`${rLat},${rLon}`, pickedVal);
      dateCounts.set(pickedDate, (dateCounts.get(pickedDate) ?? 0) + 1);
    }
  }

  const lats = Array.from(latSet).sort((a, b) => a - b);
  const lons = Array.from(lonSet).sort((a, b) => a - b);

  const values: (number | null)[][] = [];
  const validVals: number[] = [];

  for (const la of lats) {
    const row: (number | null)[] = [];
    for (const lo of lons) {
      const v = cellMap.get(`${la},${lo}`) ?? null;
      row.push(v);
      if (v !== null) validVals.push(v);
    }
    values.push(row);
  }

  let bestDate = '';
  let bestCount = -1;
  for (const [d, count] of dateCounts.entries()) {
    if (count > bestCount || (count === bestCount && d > bestDate)) {
      bestDate = d;
      bestCount = count;
    }
  }

  const formattedDate =
    bestDate.length === 8
      ? `${bestDate.slice(0, 4)}-${bestDate.slice(4, 6)}-${bestDate.slice(6, 8)}`
      : formatYmdIso(new Date(Date.now() - 5 * 86400 * 1000));

  const minVal = validVals.length ? roundTo(Math.min(...validVals), 3) : null;
  const maxVal = validVals.length ? roundTo(Math.max(...validVals), 3) : null;
  const meanVal = validVals.length
    ? roundTo(validVals.reduce((acc, n) => acc + n, 0) / validVals.length, 3)
    : null;

  const west = lons.length ? lons[0] : -180;
  const east = lons.length ? lons[lons.length - 1] : 180;
  const south = lats.length ? lats[0] : -90;
  const north = lats.length ? lats[lats.length - 1] : 90;

  return {
    param,
    param_label:
      param === 'GWETROOT'
        ? 'Humidité Zone Racinaire (0–100 cm)'
        : 'Humidité de Surface (0–5 cm)',
    date: formattedDate,
    bbox: [west, south, east, north],
    lats,
    lons,
    values,
    point_count: validVals.length,
    stats: {
      min: minVal,
      max: maxVal,
      mean: meanVal,
    },
    source: 'NASA POWER Regional Daily (MERRA-2 / GEOS)',
  };
}

export async function fetchNasaSoilHeatmap(
  lat: number,
  lon: number,
  param: SoilMoistureParam = 'GWETTOP'
): Promise<SoilMoistureHeatmapData> {
  const qLat = Math.round(lat * 2) / 2;
  const qLon = Math.round(lon * 2) / 2;
  const cacheKey = `${param}:${qLat.toFixed(1)},${qLon.toFixed(1)}`;
  return heatmapCache.getOrCompute(cacheKey, () => fetchNasaSoilHeatmapUncached(lat, lon, param));
}

async function fetchNasaSoilHeatmapUncached(
  lat: number,
  lon: number,
  param: SoilMoistureParam
): Promise<SoilMoistureHeatmapData> {
  const halfLat = 4.0;
  const halfLon = 4.5;
  let latMin = Math.max(-85, roundTo(lat - halfLat, 2));
  let latMax = Math.min(85, roundTo(lat + halfLat, 2));
  if (latMax - latMin < 2.5) {
    latMin = Math.max(-85, roundTo(latMax - 3.0, 2));
    latMax = Math.min(85, roundTo(latMin + 3.0, 2));
  }

  let lonMin = Math.max(-179.5, roundTo(lon - halfLon, 2));
  let lonMax = Math.min(179.5, roundTo(lon + halfLon, 2));
  if (lonMax - lonMin < 2.5) {
    lonMin = Math.max(-179.5, roundTo(lonMax - 3.0, 2));
    lonMax = Math.min(179.5, roundTo(lonMin + 3.0, 2));
  }

  const endDt = new Date(Date.now() - 4 * 86400 * 1000);
  const startDt = new Date(endDt.getTime() - 6 * 86400 * 1000);

  const params = new URLSearchParams({
    parameters: param,
    community: 'AG',
    'latitude-min': String(latMin),
    'latitude-max': String(latMax),
    'longitude-min': String(lonMin),
    'longitude-max': String(lonMax),
    start: formatYmdCompact(startDt),
    end: formatYmdCompact(endDt),
    format: 'JSON',
  });

  const resp = await fetch(`${NASA_POWER_REGIONAL_URL}?${params.toString()}`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) {
    throw new Error(`NASA POWER Regional HTTP ${resp.status}`);
  }

  const payload = await resp.json();
  const parsed = parseNasaRegionalHeatmap(payload, param);
  if (parsed.point_count === 0) {
    throw new Error('Aucune donnée NASA POWER valide disponible pour cette région.');
  }
  return parsed;
}

