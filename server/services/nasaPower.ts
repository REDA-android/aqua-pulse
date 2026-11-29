import { TtlCache } from './cache.ts';

const NASA_POWER_URL = 'https://power.larc.nasa.gov/api/temporal/daily/point';
const nasaCache = new TtlCache<NasaPowerData>(15 * 60 * 1000, 150);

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
  return nasaCache.getOrCompute(cacheKey, () => fetchNasaPowerAgroUncached(lat, lon, days));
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

  const resp = await fetch(`${NASA_POWER_URL}?${params.toString()}`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) {
    throw new Error(`NASA POWER HTTP ${resp.status}`);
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
