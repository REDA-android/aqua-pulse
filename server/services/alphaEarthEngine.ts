import type { GeeExecutionResult } from './geeExecutor.ts';

export const ALPHAEARTH_DATASET_ID = 'GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL';
export const ALPHAEARTH_MIN_YEAR = 2017;
export const ALPHAEARTH_MAX_YEAR = 2025;
export const ALPHAEARTH_BAND_COUNT = 64;

export type AlphaEarthAnalysisMode = 'rgb' | 'drift' | 'similarity';

export interface AlphaEarthBandPreset {
  id: string;
  label: string;
  bands: [string, string, string];
  description: string;
}

export const ALPHAEARTH_RGB_PRESETS: AlphaEarthBandPreset[] = [
  {
    id: 'landscape',
    label: 'Paysages (A01·A16·A09)',
    bands: ['A01', 'A16', 'A09'],
    description: 'Contraste général végétation, relief et occupation des sols',
  },
  {
    id: 'hydro',
    label: 'Hydrologie (A04·A12·A28)',
    bands: ['A04', 'A12', 'A28'],
    description: 'Signature des zones humides, barrages et sols saturés',
  },
  {
    id: 'agro',
    label: 'Cultures (A07·A21·A33)',
    bands: ['A07', 'A21', 'A33'],
    description: 'Différenciation parcellaire, phénologie et biomasse',
  },
];

export const ALPHAEARTH_ALL_BANDS: string[] = Array.from({ length: ALPHAEARTH_BAND_COUNT }, (_, i) =>
  `A${String(i).padStart(2, '0')}`
);

const ALPHAEARTH_BAND_RE = /^A(?:[0-5][0-9]|6[0-3])$/;

export function isValidAlphaEarthBand(band: unknown): band is string {
  return typeof band === 'string' && ALPHAEARTH_BAND_RE.test(band.trim().toUpperCase());
}

export interface NormalizedAlphaEarthParams {
  mode: AlphaEarthAnalysisMode;
  lat: number;
  lon: number;
  yearStart: number;
  yearEnd: number;
  radiusM: number;
  bands: [string, string, string];
}

export function normalizeAlphaEarthParams(input: Record<string, unknown>): NormalizedAlphaEarthParams {
  const rawMode = typeof input.mode === 'string' ? input.mode.trim().toLowerCase() : 'drift';
  const mode: AlphaEarthAnalysisMode =
    rawMode === 'rgb' || rawMode === 'similarity' || rawMode === 'drift' ? rawMode : 'drift';

  const lat = Number(input.latitude ?? input.lat);
  const lon = Number(input.longitude ?? input.lon);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw Object.assign(new Error('Coordonnées latitude/longitude invalides pour AlphaEarth 64D.'), {
      statusCode: 400,
    });
  }

  const rawEnd = Number(input.yearEnd ?? input.year_end ?? ALPHAEARTH_MAX_YEAR);
  const yearEnd = Number.isFinite(rawEnd)
    ? Math.max(ALPHAEARTH_MIN_YEAR, Math.min(ALPHAEARTH_MAX_YEAR, Math.round(rawEnd)))
    : ALPHAEARTH_MAX_YEAR;

  const rawStart = Number(input.yearStart ?? input.year_start ?? Math.max(ALPHAEARTH_MIN_YEAR, yearEnd - 1));
  let yearStart = Number.isFinite(rawStart)
    ? Math.max(ALPHAEARTH_MIN_YEAR, Math.min(ALPHAEARTH_MAX_YEAR, Math.round(rawStart)))
    : Math.max(ALPHAEARTH_MIN_YEAR, yearEnd - 1);

  // Ensure drift compares two distinct ordered years
  if (mode === 'drift') {
    if (yearStart > yearEnd) {
      const tmp = yearStart;
      yearStart = yearEnd;
      return {
        mode,
        lat,
        lon,
        yearStart,
        yearEnd: tmp,
        radiusM: clampRadius(input.radiusM ?? input.radius_m),
        bands: parseBands(input.bands),
      };
    }
    if (yearStart === yearEnd) {
      if (yearEnd > ALPHAEARTH_MIN_YEAR) {
        yearStart = yearEnd - 1;
      } else {
        return {
          mode,
          lat,
          lon,
          yearStart: ALPHAEARTH_MIN_YEAR,
          yearEnd: ALPHAEARTH_MIN_YEAR + 1,
          radiusM: clampRadius(input.radiusM ?? input.radius_m),
          bands: parseBands(input.bands),
        };
      }
    }
  }

  return {
    mode,
    lat,
    lon,
    yearStart,
    yearEnd,
    radiusM: clampRadius(input.radiusM ?? input.radius_m),
    bands: parseBands(input.bands),
  };
}

function clampRadius(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 2500;
  return Math.max(500, Math.min(25_000, Math.round(n)));
}

function parseBands(raw: unknown): [string, string, string] {
  if (Array.isArray(raw) && raw.length === 3) {
    const cleaned = raw.map((b) => (typeof b === 'string' ? b.trim().toUpperCase() : ''));
    if (cleaned.every(isValidAlphaEarthBand)) {
      return [cleaned[0], cleaned[1], cleaned[2]];
    }
    throw Object.assign(
      new Error('Bandes AlphaEarth invalides (attendu 3 bandes entre A00 et A63, ex. A01, A16, A09).'),
      { statusCode: 400 }
    );
  }
  return ['A01', 'A16', 'A09'];
}

export interface AlphaEarthDimensionStat {
  band: string;
  value: number;
}

export interface AlphaEarthVectorSummary {
  values64: number[];
  l2Norm: number;
  topDimensions: AlphaEarthDimensionStat[];
  validBandCount: number;
}

export function summarizeEmbeddingVector(rawSample: Record<string, unknown> | null | undefined): AlphaEarthVectorSummary {
  const values64: number[] = [];
  const entries: AlphaEarthDimensionStat[] = [];
  let sumSq = 0;
  let validBandCount = 0;

  for (const band of ALPHAEARTH_ALL_BANDS) {
    const rawVal = rawSample ? Number(rawSample[band]) : NaN;
    const val = Number.isFinite(rawVal) ? Number(rawVal.toFixed(4)) : 0;
    if (Number.isFinite(rawVal)) {
      validBandCount += 1;
    }
    values64.push(val);
    sumSq += val * val;
    entries.push({ band, value: val });
  }

  const topDimensions = [...entries]
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .slice(0, 6);

  return {
    values64,
    l2Norm: Number(Math.sqrt(sumSq).toFixed(4)),
    topDimensions,
    validBandCount,
  };
}

export interface AlphaEarthDriftClassification {
  level: 'stable' | 'moderate' | 'high' | 'critical' | 'unavailable';
  label: string;
  summary: string;
}

export function classifyAlphaEarthDrift(
  meanDrift: number | null | undefined,
  p90Drift: number | null | undefined
): AlphaEarthDriftClassification {
  if (typeof meanDrift !== 'number' || !Number.isFinite(meanDrift)) {
    return {
      level: 'unavailable',
      label: 'Donnée ponctuelle',
      summary: 'Aucune couverture terrestre AlphaEarth 64D sur ce pixel (ex. haute mer).',
    };
  }
  const p90 = typeof p90Drift === 'number' && Number.isFinite(p90Drift) ? p90Drift : meanDrift;
  if (meanDrift >= 0.22 || p90 >= 0.34) {
    return {
      level: 'critical',
      label: 'Rupture paysagère forte',
      summary: 'Changement structurel majeur détecté (assèchement, défrichement, incendie ou urbanisation).',
    };
  }
  if (meanDrift >= 0.12 || p90 >= 0.22) {
    return {
      level: 'high',
      label: 'Mutation marquée',
      summary: 'Évolution nette de la signature spectrale-temporelle (rotation culturale ou stress hydrique).',
    };
  }
  if (meanDrift >= 0.05) {
    return {
      level: 'moderate',
      label: 'Variation saisonnière modérée',
      summary: 'Dynamique interannuelle modérée compatible avec des fluctuations climatiques.',
    };
  }
  return {
    level: 'stable',
    label: 'Empreinte stable',
    summary: 'Couverture de surface cohérente et peu altérée entre les deux années.',
  };
}

export interface AlphaEarthLiveResult {
  ok: true;
  mode: AlphaEarthAnalysisMode;
  dataset_id: string;
  project_id: string;
  auth_mode: 'oauth' | 'service_account' | 'public_open_data';
  latency_ms: number;
  center: { lat: number; lon: number };
  year_start: number;
  year_end: number;
  radius_m: number;
  bands: [string, string, string];
  tile_url: string;
  mean_cosine_drift: number | null;
  p90_cosine_drift: number | null;
  similarity_mean: number | null;
  drift_classification: AlphaEarthDriftClassification;
  vector_summary: AlphaEarthVectorSummary;
  gee_execution: GeeExecutionResult;
}

export function buildAlphaEarthExecutionResult(params: {
  normalized: NormalizedAlphaEarthParams;
  projectId: string;
  authMode: 'oauth' | 'service_account' | 'public_open_data';
  tileUrl: string;
  latencyMs: number;
  meanCosineDrift: number | null;
  p90CosineDrift: number | null;
  similarityMean: number | null;
  vectorSummary: AlphaEarthVectorSummary;
}): AlphaEarthLiveResult {
  const { normalized, projectId, authMode, tileUrl, latencyMs, meanCosineDrift, p90CosineDrift, similarityMean, vectorSummary } = params;
  const driftClassification = classifyAlphaEarthDrift(meanCosineDrift, p90CosineDrift);

  let layerName = `AlphaEarth 64D · Empreinte ${normalized.yearEnd}`;
  let palette = ['#1d4ed8', '#10b981', '#f59e0b'];
  let minVal = -0.3;
  let maxVal = 0.3;
  let legendLeft = `${normalized.bands[0]} (-0.30)`;
  let legendMid = `${normalized.bands[1]} (0.00)`;
  let legendRight = `${normalized.bands[2]} (+0.30)`;
  let legendMeaning = `Synthèse RGB 10 m des dimensions AlphaEarth (${normalized.bands.join(' / ')}) — chaque couleur encode une signature écologique, agricole ou urbaine unique.`;

  if (normalized.mode === 'drift') {
    layerName = `AlphaEarth 64D · Dérive ${normalized.yearStart}→${normalized.yearEnd}`;
    palette = ['#0f172a', '#0284c7', '#10b981', '#f59e0b', '#ef4444'];
    minVal = 0;
    maxVal = 0.35;
    legendLeft = 'Stable (0.00)';
    legendMid = 'Modérée (0.18)';
    legendRight = 'Rupture (0.35+)';
    legendMeaning = `Distance cosinus 64D (1 − cos) entre ${normalized.yearStart} et ${normalized.yearEnd} à 10 m : bleu/sombre = stable, orange/rouge = mutation forte.`;
  } else if (normalized.mode === 'similarity') {
    layerName = `AlphaEarth 64D · Similarité (${normalized.yearEnd})`;
    palette = ['#090d1a', '#1e3a8a', '#06b6d4', '#34d399', '#fde047'];
    minVal = 0.55;
    maxVal = 1.0;
    legendLeft = 'Différent (0.55)';
    legendMid = 'Proche (0.78)';
    legendRight = 'Identique (1.00)';
    legendMeaning = `Similarité cosinus 64D globale par rapport au point cliqué (${normalized.lat.toFixed(3)}°, ${normalized.lon.toFixed(3)}°) : jaune/vert = zones au même profil 10 m.`;
  }

  const isPublicOpenData = authMode === 'public_open_data';
  const metrics: Array<{ label: string; value: string }> = [
    { label: 'Modèle', value: 'AlphaEarth 64D' },
    { label: 'Résolution', value: '10 m · Global' },
    { label: isPublicOpenData ? 'Accès' : 'Projet GEE', value: isPublicOpenData ? 'Open Data Libre' : projectId },
    { label: 'Latence', value: `${latencyMs} ms` },
  ];

  if (normalized.mode === 'drift' && meanCosineDrift !== null) {
    metrics.push({ label: 'Dérive Moy.', value: meanCosineDrift.toFixed(3) });
    if (p90CosineDrift !== null) {
      metrics.push({ label: 'Dérive P90', value: p90CosineDrift.toFixed(3) });
    }
  } else if (normalized.mode === 'similarity' && similarityMean !== null) {
    metrics.push({ label: 'Simil. Locale', value: `${Math.round(similarityMean * 100)} %` });
    metrics.push({ label: 'Norme L2 64D', value: vectorSummary.l2Norm.toFixed(2) });
  } else {
    metrics.push({ label: 'Dimensions', value: `${vectorSummary.validBandCount} / 64` });
    metrics.push({ label: 'Norme L2', value: vectorSummary.l2Norm.toFixed(2) });
  }

  const geeExecution: GeeExecutionResult = {
    ok: true,
    engine_mode: isPublicOpenData ? 'open_cloud_fallback' : 'gee_cloud',
    project_id: projectId,
    layer_name: layerName,
    dataset_id: ALPHAEARTH_DATASET_ID,
    min_zoom: 2,
    center: { lat: normalized.lat, lon: normalized.lon },
    zoom: normalized.mode === 'similarity' ? 11 : 12,
    tile_url: tileUrl,
    mosaic_tile_url: null,
    global_mid_tile_url: null,
    global_world_tile_url: null,
    max_native_zoom: 18,
    bbox: null,
    min: minVal,
    max: maxVal,
    palette,
    gradient: `linear-gradient(90deg, ${palette.join(', ')})`,
    legend_left: legendLeft,
    legend_mid: legendMid,
    legend_right: legendRight,
    legend_meaning: legendMeaning,
    dataset_note: isPublicOpenData
      ? `Google DeepMind AlphaEarth Foundations (${ALPHAEARTH_DATASET_ID}) · GeoZarr Open Data (CC-BY 4.0 · Source Cooperative, sans connexion).`
      : `Google DeepMind AlphaEarth Foundations (${ALPHAEARTH_DATASET_ID}) calculé en direct via ${authMode === 'oauth' ? 'OAuth Google Earth Engine' : 'Compte de service GEE'}.`,
    expression:
      normalized.mode === 'drift'
        ? `1 - sum(emb_${normalized.yearStart} * emb_${normalized.yearEnd})`
        : normalized.mode === 'similarity'
        ? `dot(emb_${normalized.yearEnd}, ref_64D_point)`
        : `RGB(${normalized.bands.join(', ')}) · ${normalized.yearEnd}`,
    scene_date: `${normalized.yearEnd}-01-01`,
    cloud_cover_pct: 0,
    metrics: metrics.slice(0, 6),
    logs: [
      `[AlphaEarth 64D] Collection : ${ALPHAEARTH_DATASET_ID}`,
      `[AlphaEarth 64D] Mode : ${normalized.mode.toUpperCase()} (${normalized.yearStart} → ${normalized.yearEnd}) · ${isPublicOpenData ? 'Open Data Public' : `Projet ${projectId}`} (${latencyMs} ms)`,
      `[AlphaEarth 64D] Vecteur local : ${vectorSummary.validBandCount}/64 bandes valides (‖v‖₂ = ${vectorSummary.l2Norm})`,
    ],
    console_outputs: [],
    layers: [
      {
        name: layerName,
        tile_url: tileUrl,
        shown: true,
        opacity: 0.85,
      },
    ],
    source: isPublicOpenData
      ? 'Google DeepMind AlphaEarth 64D · Open Data GeoZarr (CC-BY 4.0)'
      : `Google DeepMind AlphaEarth 64D · GEE Cloud (${projectId})`,
  };

  return {
    ok: true,
    mode: normalized.mode,
    dataset_id: ALPHAEARTH_DATASET_ID,
    project_id: projectId,
    auth_mode: authMode,
    latency_ms: latencyMs,
    center: { lat: normalized.lat, lon: normalized.lon },
    year_start: normalized.yearStart,
    year_end: normalized.yearEnd,
    radius_m: normalized.radiusM,
    bands: normalized.bands,
    tile_url: tileUrl,
    mean_cosine_drift: meanCosineDrift,
    p90_cosine_drift: p90CosineDrift,
    similarity_mean: similarityMean,
    drift_classification: driftClassification,
    vector_summary: vectorSummary,
    gee_execution: geeExecution,
  };
}
