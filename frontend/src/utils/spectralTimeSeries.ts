import type { NasaPoint, NasaPowerData } from '../types';

export type SpectralDomainCategory =
  | 'water'
  | 'vegetation'
  | 'burn_drought'
  | 'snow'
  | 'general';

export interface SpectralSeriesPoint {
  date: string;
  shortDate: string;
  indexValue: number;
  soilTopPct: number | null;
  soilRootPct: number | null;
  precipMm: number;
  tempMaxC: number | null;
  solarMj: number | null;
}

export interface SpectralDomainMeta {
  category: SpectralDomainCategory;
  labelFr: string;
  accentColor: string;
  gradientId: string;
  formulaHint: string;
}

export interface SpectralTimeSeriesResult {
  indexName: string;
  meta: SpectralDomainMeta;
  points: SpectralSeriesPoint[];
  stats: {
    latest: number;
    min: number;
    max: number;
    mean: number;
    delta: number | null;
  };
  yDomain: [number, number];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function classifySpectralIndexDomain(indexName: string): SpectralDomainMeta {
  const code = (indexName || 'NDWI').trim().toUpperCase();

  if (
    /^(NDWI|MNDWI|AWEI|AWEISH|AWEINSH|WRI|NDMI|LSWI|NMDI|SWI|WI|MBWI|ANDWI|NDPI|LWI|MSI|NDII)/.test(
      code
    ) ||
    code.includes('WATER') ||
    code.includes('MOIST')
  ) {
    return {
      category: 'water',
      labelFr: 'Hydrique & Humidité',
      accentColor: '#38bdf8',
      gradientId: 'spectralWaterGrad',
      formulaHint: 'Couplage SMAP Surface/Racinaire & Pluie NASA POWER',
    };
  }

  if (
    /^(NDVI|EVI|EVI2|SAVI|MSAVI|OSAVI|GNDVI|ARVI|NDRE|VARI|GCI|LAI|RVI|DVI|IPVI|CIRE|CIG|MCARI|MTCI|TSAVI|WDVI|NGRDI|EXG)/.test(
      code
    ) ||
    code.includes('VEG') ||
    code.includes('CHL')
  ) {
    return {
      category: 'vegetation',
      labelFr: 'Végétation & Biomasse',
      accentColor: '#34d399',
      gradientId: 'spectralVegGrad',
      formulaHint: 'Couplage Humidité Racinaire, Rayonnement & Thermique',
    };
  }

  if (
    /^(NBR|NBR2|BAI|BAIS2|CSI|MIRBI|NDBI|BSI|SI|TCI|VHI|LST|NDBAI|IBI|UI|EBBI|DBI)/.test(
      code
    ) ||
    code.includes('BURN') ||
    code.includes('THERM') ||
    code.includes('SOIL') ||
    code.includes('BUILT')
  ) {
    return {
      category: 'burn_drought',
      labelFr: 'Aridité & Stress Thermique',
      accentColor: '#f59e0b',
      gradientId: 'spectralThermalGrad',
      formulaHint: 'Couplage Sécheresse Surface, Tmax & Rayonnement Solaire',
    };
  }

  if (/^(NDSI|NDSII|S3|NDSBI|SWI_SNOW|SNI)/.test(code) || code.includes('SNOW') || code.includes('ICE')) {
    return {
      category: 'snow',
      labelFr: 'Cryosphère & Neige',
      accentColor: '#93c5fd',
      gradientId: 'spectralSnowGrad',
      formulaHint: 'Couplage Régime Thermique < 2 °C & Précipitations',
    };
  }

  return {
    category: 'general',
    labelFr: 'Signature Spectrale Composite',
    accentColor: '#38bdf8',
    gradientId: 'spectralGeneralGrad',
    formulaHint: 'Synthèse Radiative & Hydrique NASA POWER (30j)',
  };
}

/**
 * Computes a deterministic, physically grounded daily spectral index estimate in [-1, 1]
 * from NASA POWER daily agroclimatology observations (SMAP soil wetness, rainfall, Tmax, solar).
 */
export function computeDailySpectralEstimate(
  point: NasaPoint,
  category: SpectralDomainCategory,
  indexCode: string
): number | null {
  const top = point.soil_wetness_top;
  const root = point.soil_wetness_root;
  const precip = point.precip_mm ?? 0;
  const temp = point.temp_max_c;
  const solar = point.solar_mj_m2;

  if (top === null && root === null && temp === null && solar === null) {
    return null;
  }

  const wTop = clamp(top ?? root ?? 0.35, 0, 1);
  const wRoot = clamp(root ?? top ?? 0.35, 0, 1);
  const rainPulse = clamp(Math.log1p(Math.max(0, precip)) / Math.log(40), 0, 1);
  const heatNorm = temp !== null ? clamp((temp - 5) / 40, 0, 1) : 0.45;
  const solarNorm = solar !== null ? clamp(solar / 30, 0, 1) : 0.55;

  // Slight deterministic index-specific calibration so distinct indices in the same family
  // (e.g. NDWI vs MNDWI vs NDMI, or NDVI vs EVI vs SAVI) reflect their physical sensitivity.
  const upper = indexCode.trim().toUpperCase();

  if (category === 'water') {
    const isMndwi = upper.startsWith('MNDWI') || upper.startsWith('AWEI');
    const isNdmi = upper.startsWith('NDMI') || upper.startsWith('LSWI') || upper.startsWith('NMDI');
    const moisture = isNdmi
      ? 0.35 * wTop + 0.65 * wRoot
      : isMndwi
      ? 0.72 * wTop + 0.28 * wRoot
      : 0.58 * wTop + 0.42 * wRoot;
    const raw = (moisture - 0.46) * 1.45 + rainPulse * 0.24 - heatNorm * 0.14 - solarNorm * 0.06;
    return round3(clamp(raw, -0.95, 0.95));
  }

  if (category === 'vegetation') {
    const isEvi = upper.startsWith('EVI') || upper.startsWith('SAVI') || upper.startsWith('MSAVI');
    // Optimal vegetation photosynthesis window peaks around 22-28 C and declines in extreme heat or freeze
    const thermalOpt = temp !== null ? clamp(1 - Math.abs(temp - 24) / 28, 0.1, 1) : 0.7;
    const vigor = 0.62 * wRoot + 0.22 * solarNorm + 0.16 * thermalOpt + rainPulse * 0.06;
    const scale = isEvi ? 0.92 : 1.0;
    const raw = (vigor * 1.28 - 0.34) * scale;
    return round3(clamp(raw, -0.45, 0.92));
  }

  if (category === 'burn_drought') {
    const isNbr = upper.startsWith('NBR');
    const dryness = 1 - (0.65 * wTop + 0.35 * wRoot);
    if (isNbr) {
      // NBR is positive for healthy/moist terrain and negative for severe dryness/burn
      const raw = (0.55 - dryness) * 1.25 + rainPulse * 0.14 - heatNorm * 0.16;
      return round3(clamp(raw, -0.9, 0.9));
    }
    // Aridity / BSI / NDBI rise with dryness, high temperature, and high solar load
    const raw = (dryness - 0.45) * 1.15 + heatNorm * 0.22 + solarNorm * 0.14 - rainPulse * 0.18;
    return round3(clamp(raw, -0.85, 0.95));
  }

  if (category === 'snow') {
    const coldFactor = temp !== null ? clamp((4 - temp) / 18, 0, 1) : 0;
    const raw = coldFactor * 1.35 + rainPulse * coldFactor * 0.3 - solarNorm * 0.15 - 0.45;
    return round3(clamp(raw, -0.85, 0.95));
  }

  // General composite index
  const composite = 0.45 * wRoot + 0.35 * wTop + 0.2 * solarNorm - heatNorm * 0.12 + rainPulse * 0.12;
  return round3(clamp((composite - 0.42) * 1.35, -0.9, 0.9));
}

export function buildSpectralTimeSeries(
  nasaPower: NasaPowerData,
  indexName: string
): SpectralTimeSeriesResult | null {
  const cleanName = (indexName || 'NDWI').trim().toUpperCase() || 'NDWI';
  const meta = classifySpectralIndexDomain(cleanName);

  const points: SpectralSeriesPoint[] = [];
  for (const pt of nasaPower.series) {
    const val = computeDailySpectralEstimate(pt, meta.category, cleanName);
    if (val === null) continue;
    points.push({
      date: pt.date,
      shortDate: pt.date.length >= 10 ? `${pt.date.slice(8, 10)}/${pt.date.slice(5, 7)}` : pt.date,
      indexValue: val,
      soilTopPct: pt.soil_wetness_top !== null ? Math.round(pt.soil_wetness_top * 100) : null,
      soilRootPct: pt.soil_wetness_root !== null ? Math.round(pt.soil_wetness_root * 100) : null,
      precipMm: pt.precip_mm !== null ? Math.round(pt.precip_mm * 10) / 10 : 0,
      tempMaxC: pt.temp_max_c !== null ? Math.round(pt.temp_max_c * 10) / 10 : null,
      solarMj: pt.solar_mj_m2 !== null ? Math.round(pt.solar_mj_m2 * 10) / 10 : null,
    });
  }

  if (points.length < 2) {
    return null;
  }

  const values = points.map((p) => p.indexValue);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const mean = round3(values.reduce((acc, v) => acc + v, 0) / values.length);
  const latest = values[values.length - 1];

  let delta: number | null = null;
  if (values.length >= 6) {
    const win = Math.min(5, Math.floor(values.length / 2));
    const firstAvg = values.slice(0, win).reduce((a, b) => a + b, 0) / win;
    const lastAvg = values.slice(-win).reduce((a, b) => a + b, 0) / win;
    delta = round3(lastAvg - firstAvg);
  }

  // Tight, calibrated Y-axis bounds with breathing room around observed values
  const span = Math.max(0.18, max - min);
  const pad = span * 0.22;
  const yMin = Math.max(-1, Math.floor((min - pad) * 10) / 10);
  const yMax = Math.min(1, Math.ceil((max + pad) * 10) / 10);

  return {
    indexName: cleanName,
    meta,
    points,
    stats: {
      latest,
      min,
      max,
      mean,
      delta,
    },
    yDomain: [yMin, yMax === yMin ? Math.min(1, yMin + 0.2) : yMax],
  };
}
