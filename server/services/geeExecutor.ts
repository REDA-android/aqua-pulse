import { analyzeAlphaEarthGee } from './alphaEarthGee.ts';
import {
  classifyGeeDatasetSupport,
  type GeeDatasetSupport,
  type GeeInferredMode,
} from './geeSupport.ts';
import { fetchNasaPowerAgro } from './nasaPower.ts';
import {
  getLiveSpectralTile,
  getPcCollectionTile,
  globalWorldUrlForDomain,
} from './planetaryTiles.ts';
import type { SpectralSensor } from './spectralFormula.ts';
import { fetchWeatherNextForecast } from './weatherNext.ts';

export { classifyGeeDatasetSupport, type GeeDatasetSupport, type GeeInferredMode };

export interface ParsedGeeScript {
  lat: number;
  lon: number;
  zoom: number;
  datasetId: string;
  layerName: string;
  inferredMode: GeeInferredMode;
  spectralIndex: string;
  sarPol: 'vv' | 'vh';
  min: number;
  max: number;
  hasExplicitVisRange: boolean;
  palette: string[];
  hasExplicitPalette: boolean;
  hasAddLayer: boolean;
  isVectorTable: boolean;
  enable3dGlobe: boolean;
  unsupportedBandPair: string | null;
  unsupportedReason: string | null;
  warnings: string[];
}

export interface GeeExecutionResult {
  ok: boolean;
  engine_mode?: 'gee_cloud' | 'open_cloud_fallback';
  project_id?: string | null;
  layer_name: string;
  dataset_id: string;
  sensor?: SpectralSensor;
  min_zoom?: number;
  center: { lat: number; lon: number };
  zoom: number;
  tile_url: string;
  mosaic_tile_url: string | null;
  global_mid_tile_url: string | null;
  global_world_tile_url: string | null;
  max_native_zoom: number;
  bbox: [number, number, number, number] | null;
  min: number;
  max: number;
  palette: string[];
  gradient: string;
  legend_left: string;
  legend_mid: string;
  legend_right: string;
  legend_meaning: string;
  dataset_note?: string;
  enable_3d_globe?: boolean;
  expression: string;
  scene_date: string;
  cloud_cover_pct: number | null;
  metrics: Array<{ label: string; value: string }>;
  logs: string[];
  console_outputs?: string[];
  layers?: Array<{ name: string; tile_url: string; shown: boolean; opacity: number }>;
  source: string;
}

const DEFAULT_PALETTE = ['#0f172a', '#0284c7', '#10b981', '#f59e0b', '#ef4444'];

const CSS_COLOR_ALIASES: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ef4444',
  green: '#22c55e',
  blue: '#2563eb',
  cyan: '#06b6d4',
  aqua: '#06b6d4',
  yellow: '#eab308',
  orange: '#f97316',
  brown: '#78350f',
  gray: '#64748b',
  grey: '#64748b',
  purple: '#9333ea',
  magenta: '#d946ef',
  pink: '#ec4899',
  navy: '#1e3a8a',
  darkblue: '#1d4ed8',
  lightblue: '#7dd3fc',
  darkgreen: '#15803d',
  lightgreen: '#86efac',
};

export function normalizeGeeColor(raw: string): string {
  const s = (raw || '').trim().replace(/^['"]|['"]$/g, '');
  if (!s) return '#38bdf8';
  const lower = s.toLowerCase();
  if (CSS_COLOR_ALIASES[lower]) return CSS_COLOR_ALIASES[lower];
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
  if (/^[0-9a-f]{6}$/i.test(s) || /^[0-9a-f]{3}$/i.test(s)) return `#${s}`;
  return s;
}

/**
 * Balanced-parenthesis extractor for `Map.addLayer(arg1, arg2, arg3)` so commas
 * inside `.filterDate('2020-01-01', '2024-01-01')` or `.select(['B8', 'B4'])` never break parsing.
 */
export function extractMapAddLayerArgs(script: string): {
  imageExpr: string;
  visBlock: string;
  layerName: string | null;
} | null {
  const m = /Map\.addLayer\s*\(/i.exec(script);
  if (!m) return null;

  let i = m.index + m[0].length;
  const args: string[] = [];
  let cur = '';
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let inQuote: string | null = null;

  for (; i < script.length; i += 1) {
    const ch = script[i];
    const prev = i > 0 ? script[i - 1] : '';

    if (inQuote) {
      cur += ch;
      if (ch === inQuote && prev !== '\\') {
        inQuote = null;
      }
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      inQuote = ch;
      cur += ch;
      continue;
    }

    if (ch === '(') depthParen += 1;
    else if (ch === ')') {
      if (depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
        args.push(cur.trim());
        break;
      }
      depthParen = Math.max(0, depthParen - 1);
    } else if (ch === '{') depthBrace += 1;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === '[') depthBracket += 1;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === ',' && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      args.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }

  const imageExpr = args[0] ?? '';
  const visBlock = args[1] && args[1].startsWith('{') ? args[1] : '';
  const rawNameArg = args[1] && !args[1].startsWith('{') ? args[1] : args[2] ?? '';
  const nameMatch = rawNameArg.match(/^['"]([\s\S]*?)['"]$/);
  const layerName = nameMatch ? nameMatch[1].trim() : null;

  return { imageExpr, visBlock, layerName };
}

const ALL_SPECTRAL_INDEX_NAMES: string[] = [
  'AFRI1600', 'AFRI2100', 'ANDWI', 'ARI', 'ARI2', 'ARVI', 'AshburnVI', 'ATSAVI', 'AVI',
  'AWEInsh', 'AWEIsh', 'BaI', 'BAI', 'BAIM', 'BAIS2', 'BCC', 'BI', 'BITM', 'BIXS', 'BLFEI',
  'BNDVI', 'bNIRv', 'BRBA', 'BSI', 'BWDRVI', 'CCI', 'CI1SWIR', 'CI1woSWIR', 'CI2SWIR', 'CI2woSWIR',
  'CIG', 'CIRE', 'CLOSDI', 'CRI550', 'CRI700', 'CRSWIR', 'CSI', 'CSISWIR', 'CSIT', 'CSIwoSWIR',
  'CVI', 'DBI', 'DBSI', 'DPDD', 'DpRVIHH', 'DpRVIVV', 'DSI', 'DSWI1', 'DSWI2', 'DSWI3', 'DSWI4',
  'DSWI5', 'DVI', 'DVIplus', 'EBBI', 'EBI', 'EMBI', 'ENDVI', 'EVI', 'EVI2', 'EVIv', 'ExG', 'ExGR',
  'ExR', 'FAI', 'FCVI', 'FDI', 'FWEI', 'GARI', 'GBNDVI', 'GCC', 'GDVI', 'GEMI', 'GLI', 'GM1',
  'GM2', 'GNDVI', 'GOSAVI', 'GRARI', 'GRNDVI', 'GRVI', 'GSAVI', 'GVMI', 'IAVI', 'IBI', 'IKAW',
  'IPVI', 'IRECI', 'IRGBVI', 'KDI', 'kEVI', 'kIPVI', 'kNDVI', 'kRVI', 'kVARI', 'LSWI', 'MBI',
  'MBWI', 'MCARI', 'MCARI1', 'MCARI2', 'MCARI705', 'MCARIOSAVI', 'MCARIOSAVI705', 'MGRVI', 'MI',
  'MIRBI', 'MLSWI26', 'MLSWI27', 'mND705', 'MNDVI', 'MNDWI', 'MNLI', 'MRBVI', 'MSAVI', 'MSI',
  'MSR', 'mSR705', 'MSR705', 'MTCI', 'MTVI1', 'MTVI2', 'MuWIR', 'MVI', 'NBAI', 'NBLI', 'NBLIOLI',
  'NBR', 'NBR2', 'NBRplus', 'NBRSWIR', 'NBRT1', 'NBRT2', 'NBRT3', 'NBSIMS', 'NBUI', 'ND705',
  'NDBaI', 'NDBI', 'NDCI', 'NDDI', 'NDGI', 'NDGlaI', 'NDII', 'NDISIb', 'NDISIg', 'NDISImndwi',
  'NDISIndwi', 'NDISIr', 'NDMI', 'NDPI', 'NDPolI', 'NDPonI', 'NDREI', 'NDSaII', 'NDSI', 'NDSII',
  'NDSIITM', 'NDSInw', 'NDSIWV', 'NDSoI', 'NDSWIR', 'NDTI', 'NDTI4RE', 'NDTillI', 'NDVI',
  'NDVI4RE', 'NDVI705', 'NDVIMNDWI', 'NDVIT', 'NDWI', 'NDWIns', 'NDYI', 'NGRDI', 'NHFD', 'NIRv',
  'NIRvH2', 'NIRvP', 'NLI', 'NMDI', 'NormG', 'NormNIR', 'NormR', 'NPCI', 'NRFIg', 'NRFIr', 'NSDS',
  'NSDSI1', 'NSDSI2', 'NSDSI3', 'NSTv1', 'NSTv2', 'NWI', 'OCVI', 'OSAVI', 'OSI', 'PI', 'PISI',
  'PSRI', 'QpRVI', 'RCC', 'RDVI', 'REDSI', 'RENDVI', 'RFDI', 'RGBVI', 'RGRI', 'RI', 'RI4XS',
  'RNDVI', 'RVI', 'RVI4RE', 'RWI', 'S2REP', 'S2WI', 'S3', 'SARVI', 'SAVI', 'SAVI2', 'SAVI4RE',
  'SAVIT', 'SCoWI', 'SeLI', 'SEVI', 'SI', 'SIPI', 'SLAVI', 'SNDTI', 'SNDTI4RE', 'sNIRvLSWI',
  'sNIRvNDPI', 'sNIRvNDVILSWIP', 'sNIRvNDVILSWIS', 'sNIRvSWIR', 'SR', 'SR2', 'SR3', 'SR555',
  'SR705', 'SRVI', 'SRWI', 'STI', 'STI4RE', 'SWI', 'SWM', 'TCARI', 'TCARIOSAVI', 'TCARIOSAVI705',
  'TCI', 'TDVI', 'TGI', 'TriVI', 'TRRVI', 'TSAVI', 'TTVI', 'TVI', 'TWI', 'UI', 'VARI', 'VARI700',
  'VDDPI', 'VgNIRBI', 'VHVVD', 'VHVVP', 'VHVVR', 'VI6T', 'VI700', 'VIBI', 'VIG', 'VrNIRBI',
  'VVVHD', 'VVVHR', 'VVVHS', 'WCI1', 'WCI2', 'WDRVI', 'WDVI', 'WI1', 'WI2', 'WI2015', 'WRI',
].sort((a, b) => b.length - a.length);

// Short ambiguous 2-char codes that must NEVER match common variable names (`var sr = ...`, `S2_SR`)
const AMBIGUOUS_SHORT_CODES = new Set(['SR', 'S3', 'SI', 'MI', 'PI', 'RI', 'BI', 'UI']);

function canonicalizeBandToken(rawBand: string, dsUpper: string): string | null {
  const b = (rawBand || '').trim().toUpperCase();
  if (!b) return null;
  const isLandsatLegacy = /LANDSAT\/L[TE]0[457]/.test(dsUpper);
  const isLandsatOli = /LANDSAT\/LC0[89]/.test(dsUpper) || /^SR_B/.test(b);

  if (b === 'VV' || b === 'VH' || b === 'HH' || b === 'HV') return b;
  if (b === 'Y' || b === 'YELLOW') return 'Y';
  if (b === 'ST_B10' || b === 'B10' || b === 'ST_B6' || b === 'LWIR11' || b === 'T' || b === 'T1') return 'T';

  if (isLandsatLegacy) {
    const legacyMap: Record<string, string> = {
      SR_B1: 'B', B1: 'B',
      SR_B2: 'G', B2: 'G',
      SR_B3: 'R', B3: 'R',
      SR_B4: 'N', B4: 'N',
      SR_B5: 'S1', B5: 'S1',
      SR_B6: 'T', B6: 'T',
      SR_B7: 'S2', B7: 'S2',
    };
    return legacyMap[b] ?? null;
  }

  if (isLandsatOli) {
    const oliMap: Record<string, string> = {
      SR_B1: 'A', B1: 'A',
      SR_B2: 'B', B2: 'B',
      SR_B3: 'G', B3: 'G',
      SR_B4: 'R', B4: 'R',
      SR_B5: 'N', B5: 'N',
      SR_B6: 'S1', B6: 'S1',
      SR_B7: 'S2', B7: 'S2',
    };
    return oliMap[b] ?? null;
  }

  // Sentinel-2 L2A band tokens
  const s2Map: Record<string, string> = {
    B01: 'A', B1: 'A', A: 'A',
    B02: 'B', B2: 'B', B: 'B', BLUE: 'B',
    B03: 'G', B3: 'G', G: 'G', G1: 'G', GREEN: 'G',
    B04: 'R', B4: 'R', R: 'R', RED: 'R',
    B05: 'RE1', B5: 'RE1', RE1: 'RE1',
    B06: 'RE2', B6: 'RE2', RE2: 'RE2',
    B07: 'RE3', B7: 'RE3', RE3: 'RE3',
    B08: 'N', B8: 'N', N: 'N', NIR: 'N',
    B8A: 'N2', N2: 'N2',
    B11: 'S1', S1: 'S1', SWIR1: 'S1',
    B12: 'S2', S2: 'S2', SWIR2: 'S2',
  };
  return s2Map[b] ?? null;
}

const CANONICAL_NORM_DIFF_MAP: Record<string, string> = {
  'G,N': 'NDWI',
  'G,N2': 'NDWI',
  'G,S1': 'MNDWI',
  'G,S2': 'WI1',
  'B,S2': 'WI2',
  'N,R': 'NDVI',
  'N2,R': 'NDVI',
  'N,G': 'GNDVI',
  'N2,G': 'GNDVI',
  'N,B': 'BNDVI',
  'N,RE1': 'NDREI',
  'N2,RE1': 'SeLI',
  'RE1,R': 'NDCI',
  'RE2,RE1': 'ND705',
  'RE2,A': 'mSR705',
  'G,R': 'NGRDI',
  'R,G': 'NDTI',
  'N,S1': 'NDMI',
  'N2,S1': 'NDMI',
  'N,S2': 'NBR',
  'N2,S2': 'NBR',
  'S1,N': 'NDBI',
  'S1,N2': 'NDBI',
  'S2,N': 'UI',
  'S1,S2': 'NBR2',
  'S1,G': 'NDPonI',
  'RE1,S2': 'S2WI',
  'RE1,A': 'NHFD',
  'R,A': 'NPCI',
  'R,B': 'IKAW',
  'G,B': 'NDYI',
  'R,N': 'RNDVI',
  'S2,G': 'NDSoI',
  'R,T': 'NBLI',
  'S1,T': 'NDBaI',
  'VV,VH': 'NDPolI',
  'HH,HV': 'RFDI',
  'G,Y': 'NDSIWV',
};

function inferIndexFromBands(b1: string, b2: string, dsUpper = ''): string | null {
  const c1 = canonicalizeBandToken(b1, dsUpper);
  const c2 = canonicalizeBandToken(b2, dsUpper);
  if (!c1 || !c2 || c1 === c2) return null;
  const pair = `${c1},${c2}`;
  if (pair === 'G,S1' && /SNOW|GLACIER|ICE|NDSI/.test(dsUpper)) {
    return 'NDSI';
  }
  return CANONICAL_NORM_DIFF_MAP[pair] ?? null;
}

function stripCommentsAndAssets(script: string): string {
  return script
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/ee\.(?:ImageCollection|Image|FeatureCollection)\(\s*['"][^'"]*['"]\s*\)/gi, 'ee.Asset()');
}

function inferIndexFromExpression(codeOnly: string, dsUpper: string): string | null {
  const exprCall = codeOnly.match(
    /\.expression\(\s*['"]([^'"]+)['"]\s*,\s*\{([^}]+)\}/i
  );
  if (!exprCall) return null;
  const formula = exprCall[1].replace(/\s+/g, '');
  const mapBlock = exprCall[2];
  const aliasToBand: Record<string, string> = {};
  for (const m of mapBlock.matchAll(/([A-Za-z0-9_]+)\s*:\s*[^,}]*?\.select\(\s*['"]([A-Za-z0-9_]+)['"]\s*\)/g)) {
    aliasToBand[m[1].toUpperCase()] = m[2].toUpperCase();
  }
  const ndPattern = formula.match(
    /^\(?([A-Za-z0-9_]+)-([A-Za-z0-9_]+)\)?\/\(?([A-Za-z0-9_]+)\+([A-Za-z0-9_]+)\)?$/
  );
  if (ndPattern && ndPattern[1] === ndPattern[3] && ndPattern[2] === ndPattern[4]) {
    const raw1 = aliasToBand[ndPattern[1].toUpperCase()] ?? ndPattern[1];
    const raw2 = aliasToBand[ndPattern[2].toUpperCase()] ?? ndPattern[2];
    return inferIndexFromBands(raw1, raw2, dsUpper);
  }
  return null;
}

function matchExplicitSpectralIndex(
  codeOnly: string,
  layerLabel: string,
  dsUpper: string
): { index: string; explicit: boolean; unsupportedNormDiff: string | null } {
  // 1. Direct `.spectralIndex(['NDCI'])` or `.spectralIndex('NDCI')`
  const specCall = codeOnly.match(
    /\.spectralIndex\(\s*(?:\[\s*)?['"]([A-Za-z0-9_]+)['"]/i
  );
  if (specCall?.[1]) {
    const candidate = specCall[1].trim();
    const canonical = ALL_SPECTRAL_INDEX_NAMES.find((n) => n.toLowerCase() === candidate.toLowerCase());
    return { index: canonical ?? candidate, explicit: true, unsupportedNormDiff: null };
  }

  // 2. `.normalizedDifference(['b1', 'b2'])`
  const normDiffMatch = codeOnly.match(
    /normalizedDifference\(\s*\[\s*['"]([A-Za-z0-9_]+)['"]\s*,\s*['"]([A-Za-z0-9_]+)['"]\s*\]\s*\)/i
  );
  if (normDiffMatch) {
    const inferred = inferIndexFromBands(normDiffMatch[1], normDiffMatch[2], dsUpper);
    if (inferred) {
      return { index: inferred, explicit: true, unsupportedNormDiff: null };
    }
    return {
      index: 'NDWI',
      explicit: false,
      unsupportedNormDiff: `normalizedDifference(['${normDiffMatch[1]}', '${normDiffMatch[2]}'])`,
    };
  }

  // 3. `.expression('(NIR - RED)/(NIR + RED)', {NIR: ..., RED: ...})`
  const exprInferred = inferIndexFromExpression(codeOnly, dsUpper);
  if (exprInferred) {
    return { index: exprInferred, explicit: true, unsupportedNormDiff: null };
  }

  // 4. Explicit catalog index token inside code or layer name (longest first so `MCARIOSAVI705` wins over `SAVI`, `kNDVI` over `NDVI`, `MNDWI` over `NDWI`)
  const codeAndLabel = `${layerLabel}\n${codeOnly}`;
  for (const shortName of ALL_SPECTRAL_INDEX_NAMES) {
    const escaped = shortName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (shortName === 'BaI') {
      if (/\bBaI\b/.test(codeAndLabel)) {
        return { index: 'BaI', explicit: true, unsupportedNormDiff: null };
      }
      continue;
    }
    if (AMBIGUOUS_SHORT_CODES.has(shortName)) {
      const strictRe = new RegExp(`(?:\\.select\\(\\s*['"]${escaped}['"]\\s*\\)|Map\\.addLayer\\(\\s*${escaped}\\b)`);
      const labelWordRe = new RegExp(`\\b${escaped}\\b`);
      if (strictRe.test(codeOnly) || labelWordRe.test(layerLabel)) {
        return { index: shortName, explicit: true, unsupportedNormDiff: null };
      }
      continue;
    }
    if (shortName.length <= 3) {
      const exactRe = new RegExp(`\\b${escaped}\\b`);
      if (exactRe.test(codeAndLabel)) {
        return { index: shortName, explicit: true, unsupportedNormDiff: null };
      }
      continue;
    }
    const ciRe = new RegExp(`\\b${escaped}\\b`, 'i');
    if (ciRe.test(codeAndLabel)) {
      return { index: shortName, explicit: true, unsupportedNormDiff: null };
    }
  }

  return { index: 'NDWI', explicit: false, unsupportedNormDiff: null };
}

export function parseGeeScript(
  rawScript: string,
  fallbackLat: number,
  fallbackLon: number
): ParsedGeeScript {
  const script = (rawScript || '').trim();
  if (!script) {
    throw new Error('Le script Google Earth Engine est vide.');
  }

  let lat = fallbackLat;
  let lon = fallbackLon;
  let zoom = 11;
  const warnings: string[] = [];

  // 1. Parse coordinates from ee.Geometry.Point([lon, lat]) or Map.setCenter(lon, lat, zoom)
  const pointMatch = script.match(
    /ee\.Geometry\.Point\(\s*\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]\s*\)/i
  );
  if (pointMatch) {
    const parsedLon = Number(pointMatch[1]);
    const parsedLat = Number(pointMatch[2]);
    if (
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLon) &&
      parsedLat >= -90 &&
      parsedLat <= 90 &&
      parsedLon >= -180 &&
      parsedLon <= 180
    ) {
      lon = parsedLon;
      lat = parsedLat;
    }
  } else {
    const setCenterMatch = script.match(
      /Map\.setCenter\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)/i
    );
    if (setCenterMatch) {
      const parsedLon = Number(setCenterMatch[1]);
      const parsedLat = Number(setCenterMatch[2]);
      if (
        Number.isFinite(parsedLat) &&
        Number.isFinite(parsedLon) &&
        parsedLat >= -90 &&
        parsedLat <= 90 &&
        parsedLon >= -180 &&
        parsedLon <= 180
      ) {
        lon = parsedLon;
        lat = parsedLat;
      }
      if (setCenterMatch[3]) {
        zoom = Math.max(3, Math.min(16, Math.round(Number(setCenterMatch[3]))));
      }
    }
  }

  // 2. Parse Map.centerObject(..., zoom)
  const centerObjMatch = script.match(
    /Map\.centerObject\(\s*[^,)]+\s*,\s*(\d+(?:\.\d+)?)\s*\)/i
  );
  if (centerObjMatch) {
    zoom = Math.max(3, Math.min(16, Math.round(Number(centerObjMatch[1]))));
  }

  // 3. Parse ee.ImageCollection('...'), ee.Image('...'), or ee.FeatureCollection('...')
  const assetMatch = script.match(
    /ee\.(?:ImageCollection|Image|FeatureCollection)\(\s*['"]([^'"]+)['"]\s*\)/i
  );
  const headerAssetMatch = script.match(/\/\/\s*Asset:\s*([^\n\r]+)/i);
  let datasetId = assetMatch
    ? assetMatch[1].trim()
    : headerAssetMatch
    ? headerAssetMatch[1].trim()
    : '';
  const isVectorTable =
    /ee\.FeatureCollection\(/i.test(script) ||
    /\/\/\s*Type:\s*TABLE\b/i.test(script);

  // 4. Parse Map.addLayer(obj, visParams, 'Layer Name') using balanced parentheses
  const addLayerArgs = extractMapAddLayerArgs(script);
  const hasAddLayer = Boolean(addLayerArgs);
  let min = -0.5;
  let max = 0.5;
  let hasExplicitVisRange = false;
  let palette = DEFAULT_PALETTE;
  let hasExplicitPalette = false;
  let layerName = 'Couche GEE Exécutée';

  if (addLayerArgs) {
    const visBlock = addLayerArgs.visBlock;
    if (addLayerArgs.layerName) {
      layerName = addLayerArgs.layerName;
    }
    const minM = visBlock.match(/min\s*:\s*(-?\d+(?:\.\d+)?)/i);
    const maxM = visBlock.match(/max\s*:\s*(-?\d+(?:\.\d+)?)/i);
    if (minM && maxM) {
      min = Number(minM[1]);
      max = Number(maxM[1]);
      if (Number.isFinite(min) && Number.isFinite(max) && max > min) {
        hasExplicitVisRange = true;
      }
    } else {
      if (minM) min = Number(minM[1]);
      if (maxM) max = Number(maxM[1]);
    }

    const palM = visBlock.match(/palette\s*:\s*\[([^\]]+)\]/i);
    if (palM) {
      const parsedColors = Array.from(palM[1].matchAll(/['"]([^'"]+)['"]/g)).map((m) =>
        normalizeGeeColor(m[1])
      );
      if (parsedColors.length >= 2) {
        palette = parsedColors;
        hasExplicitPalette = true;
      }
    }
  }

  // 5. Determine authentic 1-to-1 execution engine (ZERO silent NDVI/NDWI/sensor substitution)
  const dsUpper = datasetId.toUpperCase();
  const codeOnly = stripCommentsAndAssets(script);
  const layerLabel = addLayerArgs?.layerName ?? '';
  const explicitMatch = matchExplicitSpectralIndex(codeOnly, layerLabel, dsUpper);

  let inferredMode: GeeInferredMode = 'unsupported';
  let spectralIndex = '';
  let unsupportedReason: string | null = null;
  const unsupportedBandPair = explicitMatch.explicit ? null : explicitMatch.unsupportedNormDiff;
  const sarPol: 'vv' | 'vh' = /\bVH\b/.test(codeOnly.toUpperCase()) ? 'vh' : 'vv';

  if (isVectorTable) {
    inferredMode = 'unsupported';
    unsupportedReason =
      "Table vectorielle GEE (FeatureCollection) : requiert Google Earth Engine Cloud. Aucun raster de substitution n'est appliqué.";
  } else if (!datasetId) {
    if (explicitMatch.explicit) {
      datasetId = 'COPERNICUS/S2_SR_HARMONIZED';
      inferredMode = 'spectral';
      spectralIndex = explicitMatch.index;
      if (!addLayerArgs?.layerName) layerName = `Indice ${spectralIndex} (Sentinel-2)`;
    } else {
      inferredMode = 'unsupported';
      unsupportedReason =
        "Aucune collection GEE compatible détectée dans ce script. Utilisez une collection supportée (ex. COPERNICUS/S2_SR_HARMONIZED, LANDSAT/LC09/C02/T1_L2, MODIS/061/MOD13Q1).";
    }
  } else {
    const support = classifyGeeDatasetSupport(datasetId, isVectorTable ? 'table' : '');
    if (!support.executable) {
      inferredMode = 'unsupported';
      unsupportedReason =
        support.reason ??
        "Dataset GEE externe (requiert Google Earth Engine Cloud). Aucun indice ni capteur de substitution n'est appliqué.";
    } else if (support.mode === 'modis_ndvi') {
      const wantsEvi =
        /\.select\(\s*['"](?:250m_16_days_)?EVI['"]\s*\)/i.test(codeOnly) ||
        (/\bEVI\b/.test(layerLabel) && !/\bNDVI\b/.test(layerLabel));
      inferredMode = wantsEvi ? 'modis_evi' : 'modis_ndvi';
      if (!addLayerArgs?.layerName) {
        layerName = wantsEvi ? 'MODIS Terra EVI 250m' : 'MODIS Terra NDVI 250m';
      }
    } else if (
      support.mode === 's2_rgb' ||
      support.mode === 'landsat_rgb' ||
      support.mode === 'sar'
    ) {
      if (explicitMatch.explicit) {
        inferredMode = 'spectral';
        spectralIndex = explicitMatch.index;
        if (!addLayerArgs?.layerName) layerName = `${spectralIndex} (${datasetId})`;
      } else {
        inferredMode = support.mode;
        if (!addLayerArgs?.layerName) {
          layerName =
            support.mode === 's2_rgb'
              ? 'Sentinel-2 L2A Surface Reflectance RGB (10m)'
              : support.mode === 'landsat_rgb'
              ? 'Landsat 8/9 C2 L2 Surface Reflectance RGB (30m)'
              : `Radar SAR Sentinel-1 (${sarPol.toUpperCase()})`;
        }
      }
    } else {
      inferredMode = support.mode;
      if (!addLayerArgs?.layerName) {
        const defaultLabels: Partial<Record<GeeInferredMode, string>> = {
          smap: 'NASA SMAP L4 · Humidité du Sol',
          lst: 'MODIS Terra LST 1km · Température de Surface',
          modis_snow: 'MODIS Terra Neige NDSI (500m)',
          modis_rgb: 'MODIS Réflectance de Surface RGB (500m)',
          imerg_precip: 'NASA GPM IMERG · Précipitations',
          jrc_water: 'JRC Global Surface Water (30m)',
          dem: 'Copernicus DEM GLO-30 (30m)',
          nasadem: 'NASA NASADEM / SRTM (30m)',
          worldcover: 'ESA WorldCover 10m',
          dynamic_world: 'Occupation des Sols Sentinel-2 (10m)',
        };
        layerName = defaultLabels[support.mode] ?? layerName;
      }
    }
  }

  const enable3dGlobe = inferredMode === 'dem' || inferredMode === 'nasadem';

  return {
    lat,
    lon,
    zoom,
    datasetId,
    layerName,
    inferredMode,
    spectralIndex,
    sarPol,
    min,
    max,
    hasExplicitVisRange,
    palette,
    hasExplicitPalette,
    hasAddLayer,
    isVectorTable,
    enable3dGlobe,
    unsupportedBandPair,
    unsupportedReason,
    warnings,
  };
}

export function inferTitilerColormapFromPalette(
  palette: string[]
): { colormap: string; gradient: string } | null {
  if (!Array.isArray(palette) || palette.length < 2) return null;
  const first = normalizeGeeColor(palette[0]).toLowerCase();
  const last = normalizeGeeColor(palette[palette.length - 1]).toLowerCase();
  const mid = palette.length >= 3 ? normalizeGeeColor(palette[Math.floor(palette.length / 2)]).toLowerCase() : '';

  const isBlueLike = (c: string) =>
    c === '#2563eb' || c === '#1d4ed8' || c === '#1e3a8a' || c === '#0000ff' || c === '#06b6d4' || c === '#0284c7' || c.endsWith('ff') && parseInt(c.slice(5, 7), 16) > 170 && parseInt(c.slice(1, 3), 16) < 90;
  const isRedLike = (c: string) =>
    c === '#ef4444' || c === '#dc2626' || c === '#ff0000' || c === '#78350f' || (c.startsWith('#') && c.length === 7 && parseInt(c.slice(1, 3), 16) > 180 && parseInt(c.slice(5, 7), 16) < 90);
  const isGreenLike = (c: string) =>
    c === '#22c55e' || c === '#15803d' || c === '#10b981' || c === '#008000' || c === '#00ff00' || (c.startsWith('#') && c.length === 7 && parseInt(c.slice(3, 5), 16) > 130 && parseInt(c.slice(1, 3), 16) < 100);
  const isLightLike = (c: string) =>
    c === '#ffffff' || c === '#ffffe5' || c === '#ffffcc' || c === '#fff7fb' || c === '#f8fafc';
  const isYellowLike = (c: string) =>
    c === '#eab308' || c === '#ffff00' || c === '#fde047' || isYellowRgb(c);

  function isYellowRgb(c: string): boolean {
    if (!c.startsWith('#') || c.length !== 7) return false;
    const r = parseInt(c.slice(1, 3), 16);
    const g = parseInt(c.slice(3, 5), 16);
    const b = parseInt(c.slice(5, 7), 16);
    return r > 200 && g > 180 && b < 120;
  }

  if (isLightLike(first) && isBlueLike(last)) {
    return {
      colormap: 'pubu',
      gradient: 'linear-gradient(to right, #fff7fb, #d0d1e6, #74a9cf, #0570b0, #023858)',
    };
  }
  if (isYellowLike(first) && isBlueLike(last)) {
    return {
      colormap: 'ylgnbu',
      gradient: 'linear-gradient(to right, #ffffd9, #edf8b1, #7fcdbb, #41b6c4, #225ea8, #081d58)',
    };
  }
  if (isBlueLike(first) && (isLightLike(last) || isYellowLike(last))) {
    return {
      colormap: 'ylgnbu_r',
      gradient: 'linear-gradient(to right, #081d58, #225ea8, #41b6c4, #7fcdbb, #edf8b1, #ffffd9)',
    };
  }
  if (isRedLike(first) && isGreenLike(last)) {
    return {
      colormap: 'rdylgn',
      gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)',
    };
  }
  if (isGreenLike(first) && isRedLike(last)) {
    return {
      colormap: 'rdylgn_r',
      gradient: 'linear-gradient(to right, #006837, #66bd63, #ffffbf, #f46d43, #a50026)',
    };
  }
  if (isRedLike(first) && isBlueLike(last)) {
    return {
      colormap: 'rdylbu',
      gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)',
    };
  }
  if (isBlueLike(first) && isRedLike(last)) {
    return {
      colormap: 'rdylbu_r',
      gradient: 'linear-gradient(to right, #313695, #74add1, #ffffbf, #f46d43, #a50026)',
    };
  }
  if ((isYellowLike(first) || isLightLike(first)) && isRedLike(last)) {
    return {
      colormap: 'ylorrd',
      gradient: 'linear-gradient(to right, #ffffcc, #feb24c, #f03b20, #bd0026)',
    };
  }
  if (mid && isYellowLike(mid) && isGreenLike(last)) {
    return {
      colormap: 'rdylgn',
      gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)',
    };
  }
  return null;
}

function adjustTileUrlVis(
  rawUrl: string | null,
  parsed: ParsedGeeScript,
  colormapOverride: string | null = null
): string | null {
  if (!rawUrl || (!parsed.hasExplicitVisRange && !colormapOverride)) return rawUrl;
  try {
    const qIdx = rawUrl.indexOf('?');
    if (qIdx === -1) return rawUrl;
    const base = rawUrl.slice(0, qIdx);
    const params = new URLSearchParams(rawUrl.slice(qIdx + 1));
    if (parsed.hasExplicitVisRange) {
      params.set('rescale', `${parsed.min},${parsed.max}`);
    }
    if (colormapOverride) {
      params.set('colormap_name', colormapOverride);
    }
    return `${base}?${params.toString()}`;
  } catch {
    return rawUrl;
  }
}

export async function executeGeeScript(params: {
  script: string;
  lat: number;
  lon: number;
}): Promise<GeeExecutionResult> {
  const parsed = parseGeeScript(params.script, params.lat, params.lon);
  if (parsed.unsupportedBandPair) {
    const err = new Error(
      `Combinaison de bandes non reconnue dans ${parsed.unsupportedBandPair}. Aucun indice de substitution n'a été appliqué.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  if (parsed.inferredMode === 'unsupported') {
    const err = new Error(
      parsed.unsupportedReason ||
        `Le dataset ${parsed.datasetId || 'demandé'} requiert Google Earth Engine Cloud. Aucun indice de substitution n'a été appliqué.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const logs: string[] = [
    `> ee.Initialize() — point [${parsed.lon.toFixed(4)}, ${parsed.lat.toFixed(4)}]`,
    `> Collection: ${parsed.datasetId}`,
  ];

  const needsSpectralTile = parsed.inferredMode === 'spectral';

  const [nasa, weather, gibs, spectralFetch] = await Promise.all([
    fetchNasaPowerAgro(parsed.lat, parsed.lon, 30).catch(() => null),
    fetchWeatherNextForecast(parsed.lat, parsed.lon, 7).catch(() => null),
    Promise.resolve(analyzeAlphaEarthGee(parsed.lat, parsed.lon, 2023, 2024, 2000)),
    needsSpectralTile
      ? getLiveSpectralTile(parsed.lat, parsed.lon, parsed.spectralIndex, 'map')
          .then((tile) => ({ ok: true as const, tile }))
          .catch((error: unknown) => ({ ok: false as const, error }))
      : Promise.resolve(null),
  ]);

  if (parsed.inferredMode === 's2_rgb') {
    const s2 = await getPcCollectionTile({
      collection: 'sentinel-2-l2a',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: 'visual',
      assetBidx: 'visual|1,2,3',
    }).catch(() => null);
    if (!s2?.tile_url) {
      const err = new Error(
        "Tuiles Sentinel-2 L2A Surface Reflectance RGB indisponibles sur cette zone (aucun indice NDVI/NDWI substitué)."
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    logs.push(`> Map.addLayer("${parsed.layerName}") · Sentinel-2 L2A True Color RGB (${s2.item?.id ?? 'Mosaic'})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      sensor: 'sentinel-2-l2a',
      min_zoom: 9,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.max(10, parsed.zoom),
      tile_url: s2.tile_url,
      mosaic_tile_url: s2.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 15,
      bbox: s2.bbox,
      min: 0,
      max: 3000,
      palette: ['#1e3a5f', '#3f6212', '#a16207', '#d6d3d1'],
      gradient: 'linear-gradient(to right, #1e3a5f, #3f6212, #a16207, #d6d3d1)',
      legend_left: 'Eau / Ombre',
      legend_mid: 'Végétation',
      legend_right: 'Sol nu / Bâti',
      legend_meaning: 'Réflectance de surface optique Sentinel-2 L2A en couleurs réelles (B4-B3-B2 · 10m)',
      expression: 'Sentinel-2 L2A True Color RGB (B4, B3, B2)',
      scene_date: s2.scene_date,
      cloud_cover_pct: s2.cloud_cover_pct,
      metrics: [
        { label: 'Capteur', value: 'Sentinel-2 L2A RGB' },
        {
          label: 'Scène S2',
          value: s2.cloud_cover_pct !== null ? `${s2.scene_date} (${s2.cloud_cover_pct}%)` : s2.scene_date,
        },
      ],
      logs,
      source: 'Exécution GEE · Sentinel-2 L2A Surface Reflectance 10m (Planetary Computer)',
    };
  }

  if (parsed.inferredMode === 'landsat_rgb') {
    const ls = await getPcCollectionTile({
      collection: 'landsat-c2-l2',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: ['red', 'green', 'blue'],
      colorFormula: 'gamma RGB 2.7, saturation 1.5, sigmoidal RGB 15 0.55',
      nodata: '0',
    }).catch(() => null);
    if (!ls?.tile_url) {
      const err = new Error(
        "Tuiles Landsat 8/9 C2 L2 Surface Reflectance RGB indisponibles sur cette zone (aucun indice substitué)."
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    logs.push(`> Map.addLayer("${parsed.layerName}") · Landsat 8/9 C2 L2 RGB (${ls.item?.id ?? 'Mosaic'})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      sensor: 'landsat-c2-l2',
      min_zoom: 8,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.max(9, parsed.zoom),
      tile_url: ls.tile_url,
      mosaic_tile_url: ls.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 13,
      bbox: ls.bbox,
      min: 0,
      max: 0.3,
      palette: ['#1e3a5f', '#3f6212', '#a16207', '#d6d3d1'],
      gradient: 'linear-gradient(to right, #1e3a5f, #3f6212, #a16207, #d6d3d1)',
      legend_left: 'Eau / Ombre',
      legend_mid: 'Végétation',
      legend_right: 'Sol nu / Bâti',
      legend_meaning: 'Réflectance de surface optique Landsat 8/9 C2 L2 en couleurs réelles (SR_B4-B3-B2 · 30m)',
      expression: 'Landsat C2 L2 True Color RGB (SR_B4, SR_B3, SR_B2)',
      scene_date: ls.scene_date,
      cloud_cover_pct: ls.cloud_cover_pct,
      metrics: [
        { label: 'Capteur', value: 'Landsat 8/9 RGB 30m' },
        {
          label: 'Scène',
          value: ls.cloud_cover_pct !== null ? `${ls.scene_date} (${ls.cloud_cover_pct}%)` : ls.scene_date,
        },
      ],
      logs,
      source: 'Exécution GEE · Landsat 8/9 Collection 2 L2 (Planetary Computer)',
    };
  }

  if (parsed.inferredMode === 'modis_ndvi' || parsed.inferredMode === 'modis_evi') {
    const isEvi = parsed.inferredMode === 'modis_evi';
    const modis = await getPcCollectionTile({
      collection: 'modis-13Q1-061',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: isEvi ? '250m_16_days_EVI' : '250m_16_days_NDVI',
      colormapName: 'rdylgn',
      rescale: isEvi ? '-500,6500' : '-1000,8500',
    }).catch(() => null);
    if (!modis?.tile_url) {
      const err = new Error(
        `Tuiles MODIS 13Q1 (${isEvi ? 'EVI' : 'NDVI'} 250m) indisponibles sur cette zone (aucun autre capteur substitué).`
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    logs.push(`> Map.addLayer("${parsed.layerName}") · MODIS 13Q1 250m (${modis.item?.id ?? 'Mosaic'})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: isEvi ? 5 : 2,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.min(Math.max(6, parsed.zoom), 10),
      tile_url: modis.tile_url,
      mosaic_tile_url: modis.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: isEvi ? null : globalWorldUrlForDomain('vegetation', 'NDVI'),
      max_native_zoom: 12,
      bbox: modis.bbox,
      min: isEvi ? -0.05 : -0.1,
      max: isEvi ? 0.65 : 0.85,
      palette: ['#a50026', '#f46d43', '#ffffbf', '#66bd63', '#006837'],
      gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)',
      legend_left: 'Sol nu / Eau',
      legend_mid: 'Végétation modérée',
      legend_right: 'Couvert dense',
      legend_meaning: isEvi
        ? 'MODIS Terra 16 jours · EVI 250m (Enhanced Vegetation Index)'
        : 'MODIS Terra 16 jours · NDVI 250m (Normalized Difference Vegetation Index)',
      expression: isEvi ? 'MOD13Q1 · 250m_16_days_EVI' : 'MOD13Q1 · 250m_16_days_NDVI',
      scene_date: modis.scene_date,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Produit MODIS', value: isEvi ? 'MOD13Q1 EVI 250m' : 'MOD13Q1 NDVI 250m' },
        { label: 'Composite 16j', value: modis.scene_date },
      ],
      logs,
      source: 'Exécution GEE · MODIS Terra 13Q1 250m (Planetary Computer)',
    };
  }

  if (parsed.inferredMode === 'modis_rgb') {
    const modisRgb = await getPcCollectionTile({
      collection: 'modis-43A4-061',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: ['Nadir_Reflectance_Band1', 'Nadir_Reflectance_Band4', 'Nadir_Reflectance_Band3'],
      rescale: '0,3500',
    }).catch(() => null);
    if (!modisRgb?.tile_url) {
      const err = new Error(
        "Tuiles MODIS MCD43A4 Surface Reflectance 500m indisponibles sur cette zone."
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    logs.push(`> Map.addLayer("${parsed.layerName}") · MODIS MCD43A4 RGB 500m (${modisRgb.item?.id ?? 'Mosaic'})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 5,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.min(Math.max(6, parsed.zoom), 10),
      tile_url: modisRgb.tile_url,
      mosaic_tile_url: modisRgb.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 11,
      bbox: modisRgb.bbox,
      min: 0,
      max: 3500,
      palette: ['#1e3a5f', '#3f6212', '#a16207', '#d6d3d1'],
      gradient: 'linear-gradient(to right, #1e3a5f, #3f6212, #a16207, #d6d3d1)',
      legend_left: 'Eau / Ombre',
      legend_mid: 'Végétation',
      legend_right: 'Sol nu / Neige',
      legend_meaning: 'Réflectance Nadir BRDF MODIS MCD43A4 en couleurs réelles (Bandes 1-4-3 · 500m)',
      expression: 'MCD43A4 · Nadir RGB (Band1, Band4, Band3)',
      scene_date: modisRgb.scene_date,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Produit MODIS', value: 'MCD43A4 RGB 500m' },
        { label: 'Date', value: modisRgb.scene_date },
      ],
      logs,
      source: 'Exécution GEE · MODIS MCD43A4 500m (Planetary Computer)',
    };
  }

  if (parsed.inferredMode === 'modis_snow') {
    const d5 = new Date(Date.now() - 5 * 86400 * 1000).toISOString().slice(0, 10);
    const snowUrl =
      `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/` +
      `MODIS_Terra_NDSI_Snow_Cover/default/${d5}/` +
      `GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`;
    logs.push(`> Map.addLayer("${parsed.layerName}") · NASA GIBS MODIS Terra NDSI Snow Cover (${d5})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 2,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.min(parsed.zoom, 8),
      tile_url: snowUrl,
      mosaic_tile_url: null,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 8,
      bbox: null,
      min: 0,
      max: 100,
      palette: ['#0f172a', '#38bdf8', '#bae6fd', '#ffffff'],
      gradient: 'linear-gradient(to right, #0f172a, #38bdf8, #bae6fd, #ffffff)',
      legend_left: 'Sans neige (0%)',
      legend_mid: 'Partiel (50%)',
      legend_right: 'Neige dense (100%)',
      legend_meaning: 'Couverture neigeuse MODIS Terra NDSI 500m (NASA GIBS)',
      expression: 'MODIS_Terra_NDSI_Snow_Cover (0–100%)',
      scene_date: d5,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Produit', value: 'MOD10A1 NDSI Neige' },
        { label: 'Date', value: d5 },
      ],
      logs,
      source: 'Exécution GEE · NASA GIBS MODIS Terra NDSI Snow Cover',
    };
  }

  if (parsed.inferredMode === 'imerg_precip') {
    const d5 = new Date(Date.now() - 5 * 86400 * 1000).toISOString().slice(0, 10);
    const imergUrl =
      `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/` +
      `IMERG_Precipitation_Rate/default/${d5}/` +
      `GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`;
    logs.push(`> Map.addLayer("${parsed.layerName}") · NASA GIBS GPM IMERG Precipitation (${d5})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 2,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.min(parsed.zoom, 6),
      tile_url: imergUrl,
      mosaic_tile_url: null,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 6,
      bbox: null,
      min: 0,
      max: 50,
      palette: ['#1e3a8a', '#06b6d4', '#22c55e', '#eab308', '#ef4444'],
      gradient: 'linear-gradient(to right, #1e3a8a, #06b6d4, #22c55e, #eab308, #ef4444)',
      legend_left: '0.1 mm/h',
      legend_mid: '10 mm/h',
      legend_right: '50+ mm/h',
      legend_meaning: 'Taux de précipitations instantané NASA GPM IMERG (mm/h)',
      expression: 'GPM_IMERG_Precipitation_Rate',
      scene_date: d5,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Pluie 30j (POWER)', value: nasa ? `${nasa.summary.total_precip_30d_mm} mm` : 'N/A' },
        { label: 'Prévision 7j', value: weather ? `${weather.summary.total_precip_7d_mm} mm` : 'N/A' },
      ],
      logs,
      source: 'Exécution GEE · NASA GPM IMERG (GIBS)',
    };
  }

  if (parsed.inferredMode === 'nasadem') {
    const rescaleStr = parsed.hasExplicitVisRange ? `${parsed.min},${parsed.max}` : '-50,2500';
    const ndem = await getPcCollectionTile({
      collection: 'nasadem',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: 'elevation',
      colormapName: 'terrain',
      rescale: rescaleStr,
    }).catch(() => null);
    if (!ndem?.tile_url) {
      const err = new Error(
        'Tuiles NASA NASADEM / SRTM 30m indisponibles sur cette zone (aucun autre capteur substitué).'
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    const dMin = parsed.hasExplicitVisRange ? parsed.min : -50;
    const dMax = parsed.hasExplicitVisRange ? parsed.max : 2500;
    const dMid = Math.round((dMin + dMax) / 2);
    logs.push(`> Map.addLayer("${parsed.layerName}") · NASA NASADEM 30m (${ndem.item?.id ?? 'Mosaic'})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 7,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.max(9, parsed.zoom),
      tile_url: ndem.tile_url,
      mosaic_tile_url: ndem.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 13,
      bbox: ndem.bbox,
      min: dMin,
      max: dMax,
      palette: ['#1d4ed8', '#22c55e', '#eab308', '#92400e', '#f8fafc'],
      gradient: 'linear-gradient(to right, #1d4ed8, #22c55e, #eab308, #92400e, #f8fafc)',
      legend_left: `${dMin} m`,
      legend_mid: `${dMid} m`,
      legend_right: `${dMax} m`,
      legend_meaning: 'Altitude topographique NASA NASADEM / SRTM 30m (en mètres)',
      enable_3d_globe: true,
      expression: `NASADEM_HGT (${dMin}..${dMax} m)`,
      scene_date: ndem.scene_date,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Modèle', value: 'NASA NASADEM 30m' },
        { label: 'Dalle', value: ndem.item?.id?.slice(-15) ?? 'Mosaïque 30m' },
      ],
      logs,
      source: 'Exécution GEE · NASA NASADEM / SRTM 30m (Planetary Computer)',
    };
  }

  if (parsed.inferredMode === 'smap') {
    const soilMean = nasa?.summary.mean_soil_wetness_root;
    const soilTop = nasa?.summary.mean_soil_wetness_top;
    logs.push(`> Map.addLayer("${parsed.layerName}") · NASA SMAP L4 + POWER`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 2,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.min(parsed.zoom, 6),
      tile_url: gibs.smap_soil_tile_url,
      mosaic_tile_url: null,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 6,
      bbox: null,
      min: 0,
      max: 100,
      palette: ['#7c2d12', '#d97706', '#eab308', '#38bdf8', '#1d4ed8'],
      gradient: 'linear-gradient(to right, #7c2d12, #d97706, #eab308, #38bdf8, #1d4ed8)',
      legend_left: 'Sec (0%)',
      legend_mid: 'Humide (50%)',
      legend_right: 'Saturé (100%)',
      legend_meaning: 'Brun = sol sec · Jaune = humidité modérée · Bleu = sol saturé',
      expression: 'SMAP_L4_RootZone_Wetness',
      scene_date: nasa?.window.end ?? new Date().toISOString().slice(0, 10),
      cloud_cover_pct: null,
      metrics: [
        {
          label: 'Humidité racinaire',
          value: soilMean !== null && soilMean !== undefined ? `${Math.round(soilMean * 100)}%` : 'N/A',
        },
        {
          label: 'Surface (0–5 cm)',
          value: soilTop !== null && soilTop !== undefined ? `${Math.round(soilTop * 100)}%` : 'N/A',
        },
      ],
      logs,
      source: 'Exécution GEE Engine · NASA SMAP L4 & POWER',
    };
  }

  if (parsed.inferredMode === 'lst') {
    const peakT = weather?.summary.max_temp_7d_c ?? nasa?.summary.peak_temp_max_c;
    logs.push(`> Map.addLayer("${parsed.layerName}") · MODIS Terra LST 8-Day`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 2,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.min(parsed.zoom, 7),
      tile_url: gibs.lst_tile_url,
      mosaic_tile_url: null,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 7,
      bbox: null,
      min: 0,
      max: 45,
      palette: ['#1d4ed8', '#38bdf8', '#fde047', '#f97316', '#dc2626'],
      gradient: 'linear-gradient(to right, #1d4ed8, #38bdf8, #fde047, #f97316, #dc2626)',
      legend_left: 'Frais (0 °C)',
      legend_mid: 'Tempéré (22 °C)',
      legend_right: 'Chaud (45+ °C)',
      legend_meaning: 'Bleu = frais · Jaune = tempéré · Orange/Rouge = chaleur de surface',
      expression: 'MODIS_LST_Day_1km',
      scene_date: nasa?.window.end ?? new Date().toISOString().slice(0, 10),
      cloud_cover_pct: null,
      metrics: [
        {
          label: 'Temp. max 7j',
          value: peakT !== null && peakT !== undefined ? `${peakT.toFixed(1)} °C` : 'N/A',
        },
        {
          label: 'ET0 7j',
          value: weather ? `${weather.summary.total_et0_7d_mm} mm` : 'N/A',
        },
      ],
      logs,
      source: 'Exécution GEE Engine · MODIS LST & WeatherNext',
    };
  }

  if (parsed.inferredMode === 'jrc_water') {
    const jrc = await getPcCollectionTile({
      collection: 'jrc-gsw',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: 'occurrence',
      colormapName: 'jrc-occurrence',
      nodata: '0',
    }).catch(() => null);
    if (!jrc?.tile_url) {
      const err = new Error(
        'Tuiles JRC Global Surface Water indisponibles sur cette zone (aucun indice de substitution appliqué).'
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    logs.push(`> Map.addLayer("${parsed.layerName}") · JRC Global Surface Water (${jrc.item?.id ?? 'Mosaic'})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 4,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.max(8, parsed.zoom),
      tile_url: jrc.tile_url,
      mosaic_tile_url: jrc.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 13,
      bbox: jrc.bbox,
      min: 0,
      max: 100,
      palette: ['#ffffff', '#93c5fd', '#2563eb', '#1e3a8a'],
      gradient: 'linear-gradient(to right, #e2e8f0, #93c5fd, #2563eb, #1e3a8a)',
      legend_left: 'Rare (1%)',
      legend_mid: 'Saisonnier (50%)',
      legend_right: 'Permanent (100%)',
      legend_meaning: 'Bleu clair = eau saisonnière · Bleu foncé = eau permanente (1984–2021)',
      dataset_note: parsed.isVectorTable
        ? 'Trait de côte / vecteur rendu avec la couche d’occurrence d’eau JRC 30m.'
        : undefined,
      expression: 'JRC_GSW_Occurrence (0–100%)',
      scene_date: jrc.scene_date,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Couche GEE', value: 'JRC GSW 30m' },
        { label: 'Tuile', value: jrc.item?.id ?? 'Mosaïque globale' },
      ],
      logs,
      source: 'Exécution GEE · JRC Global Surface Water (Planetary Computer)',
    };
  }

  if (parsed.inferredMode === 'dem') {
    const rescaleStr = parsed.hasExplicitVisRange ? `${parsed.min},${parsed.max}` : '-50,2500';
    const dem = await getPcCollectionTile({
      collection: 'cop-dem-glo-30',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: 'data',
      colormapName: 'terrain',
      rescale: rescaleStr,
    }).catch(() => null);
    if (!dem?.tile_url) {
      const err = new Error(
        'Tuiles Copernicus DEM 30m indisponibles sur cette zone (aucun indice de substitution appliqué).'
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    const dMin = parsed.hasExplicitVisRange ? parsed.min : -50;
    const dMax = parsed.hasExplicitVisRange ? parsed.max : 2500;
    const dMid = Math.round((dMin + dMax) / 2);
    logs.push(
      `> Map.addLayer("${parsed.layerName}") · Globe 3D + Copernicus DEM GLO-30 (${dem.item?.id ?? 'Relief 3D Terrarium'})`
    );
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 8,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.max(9, parsed.zoom),
      tile_url: dem.tile_url,
      mosaic_tile_url: dem.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 13,
      bbox: dem.bbox,
      min: dMin,
      max: dMax,
      palette: ['#1d4ed8', '#22c55e', '#eab308', '#92400e', '#f8fafc'],
      gradient: 'linear-gradient(to right, #1d4ed8, #22c55e, #eab308, #92400e, #f8fafc)',
      legend_left: `${dMin} m`,
      legend_mid: `${dMid} m`,
      legend_right: `${dMax} m`,
      legend_meaning: 'Vert = plaines/vallées · Jaune/Brun = collines · Blanc = sommets (Relief 3D DEM)',
      dataset_note: 'Élévation 3D Copernicus DEM 30m + extrusion topographique Globe 3D.',
      enable_3d_globe: true,
      expression: `COP_DEM_GLO30 (${dMin}..${dMax} m)`,
      scene_date: dem.scene_date,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Mode 3D', value: 'Globe + Relief DEM' },
        { label: 'Résolution', value: '30m GLO-30' },
        { label: 'Dalle DEM', value: dem.item?.id?.slice(-15) ?? 'Terrarium 3D' },
      ],
      logs,
      source: 'Exécution GEE 3D · Copernicus DEM 30m & Relief Terrarium',
    };
  }

  if (parsed.inferredMode === 'dynamic_world') {
    const lulc = await getPcCollectionTile({
      collection: 'io-lulc-annual-v02',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: 'data',
      colormapName: 'io-lulc-9-class',
    }).catch(() => null);
    if (!lulc?.tile_url) {
      const err = new Error(
        'Tuiles Dynamic World / LULC 10m indisponibles sur cette zone (aucun indice de substitution appliqué).'
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    logs.push(`> Map.addLayer("${parsed.layerName}") · 10m LULC Global (${lulc.item?.id ?? 'Mosaic'})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 9,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.max(10, parsed.zoom),
      tile_url: lulc.tile_url,
      mosaic_tile_url: lulc.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 14,
      bbox: lulc.bbox,
      min: 1,
      max: 11,
      palette: ['#419bdf', '#397d49', '#e49635', '#c4281b', '#a59b8f'],
      gradient: 'linear-gradient(to right, #419bdf, #397d49, #e49635, #c4281b, #a59b8f)',
      legend_left: 'Eau',
      legend_mid: 'Forêt / Cultures',
      legend_right: 'Bâti / Sol nu',
      legend_meaning: 'Bleu = eau · Vert = forêt/zones humides · Ocre = cultures · Rouge = bâti',
      dataset_note: 'Occupation du sol 10m Sentinel-2 (Dynamic World / Impact Observatory LULC).',
      enable_3d_globe: parsed.enable3dGlobe,
      expression: 'LULC_10m_9Class (Sentinel-2 AI)',
      scene_date: lulc.scene_date,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Résolution', value: '10m Sentinel-2' },
        { label: 'Tuile', value: lulc.item?.id ?? 'Globale' },
      ],
      logs,
      source: 'Exécution GEE · Dynamic World / LULC 10m (Planetary Computer)',
    };
  }

  if (parsed.inferredMode === 'worldcover') {
    const wc = await getPcCollectionTile({
      collection: 'esa-worldcover',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: 'map',
      colormapName: 'esa-worldcover',
    }).catch(() => null);
    if (!wc?.tile_url) {
      const err = new Error(
        'Tuiles ESA WorldCover 10m indisponibles sur cette zone (aucun indice de substitution appliqué).'
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    logs.push(`> Map.addLayer("${parsed.layerName}") · ESA WorldCover 10m (${wc.item?.id ?? 'Mosaic'})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      min_zoom: 6,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.max(9, parsed.zoom),
      tile_url: wc.tile_url,
      mosaic_tile_url: wc.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 14,
      bbox: wc.bbox,
      min: 10,
      max: 100,
      palette: ['#006400', '#ffff4c', '#f096ff', '#fa0000', '#0064c8'],
      gradient: 'linear-gradient(to right, #006400, #ffff4c, #f096ff, #fa0000, #0064c8)',
      legend_left: 'Forêt',
      legend_mid: 'Cultures / Bâti',
      legend_right: 'Eau',
      legend_meaning: 'Vert = forêt · Jaune = savane/champs · Rouge = urbain · Bleu = eau',
      enable_3d_globe: parsed.enable3dGlobe,
      expression: 'ESA_WorldCover_10m_v200',
      scene_date: wc.scene_date,
      cloud_cover_pct: null,
      metrics: [
        { label: 'Classes', value: '11 classes 10m' },
        { label: 'Tuile', value: wc.item?.id?.slice(-8) ?? 'Globale' },
      ],
      logs,
      source: 'Exécution GEE · ESA WorldCover 10m (Planetary Computer)',
    };
  }

  if (parsed.inferredMode === 'sar') {
    const sar = await getPcCollectionTile({
      collection: 'sentinel-1-rtc',
      lat: parsed.lat,
      lon: parsed.lon,
      assets: parsed.sarPol,
      colormapName: 'viridis',
      rescale: parsed.hasExplicitVisRange ? `${parsed.min},${parsed.max}` : '0,0.35',
    }).catch(() => null);
    if (!sar?.tile_url) {
      const err = new Error(
        `Tuiles Sentinel-1 SAR (${parsed.sarPol.toUpperCase()}) indisponibles sur cette zone (aucun indice optique substitué).`
      ) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    const sMin = parsed.hasExplicitVisRange ? parsed.min : 0;
    const sMax = parsed.hasExplicitVisRange ? parsed.max : 0.35;
    logs.push(`> Map.addLayer("${parsed.layerName}") · Sentinel-1 RTC (${parsed.sarPol.toUpperCase()})`);
    return {
      ok: true,
      layer_name: parsed.layerName,
      dataset_id: parsed.datasetId,
      sensor: 'sentinel-1-rtc',
      min_zoom: 8,
      center: { lat: parsed.lat, lon: parsed.lon },
      zoom: Math.max(9, parsed.zoom),
      tile_url: sar.tile_url,
      mosaic_tile_url: sar.mosaic_tile_url,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      max_native_zoom: 14,
      bbox: sar.bbox,
      min: sMin,
      max: sMax,
      palette: ['#440154', '#31688e', '#35b779', '#fde725'],
      gradient: 'linear-gradient(to right, #440154, #31688e, #35b779, #fde725)',
      legend_left: `Eau lisse (${sMin})`,
      legend_mid: `Sol/Cultures (${Math.round(((sMin + sMax) / 2) * 100) / 100})`,
      legend_right: `Bâti/Relief (${sMax}+)`,
      legend_meaning: 'Violet foncé = eau calme/lisse · Vert/Jaune = végétation, bâti ou relief',
      expression: `Sentinel1_RTC_${parsed.sarPol.toUpperCase()}`,
      scene_date: sar.scene_date,
      cloud_cover_pct: 0,
      metrics: [
        { label: 'Polarisation', value: parsed.sarPol.toUpperCase() },
        { label: 'Scène S1', value: sar.scene_date },
      ],
      logs,
      source: 'Exécution GEE · Sentinel-1 Radar SAR RTC (Planetary Computer)',
    };
  }

  // Multi-Sensor Explicit Spectral Execution (Sentinel-2 L2A / Sentinel-1 SAR Indices / Landsat 8-9 Thermal TIR)
  if (!spectralFetch || !spectralFetch.ok) {
    const rawErr = spectralFetch && !spectralFetch.ok ? spectralFetch.error : null;
    if (rawErr instanceof Error) {
      throw rawErr;
    }
    const err = new Error(
      `Impossible de calculer l'indice ${parsed.spectralIndex} sur cette zone (aucune scène compatible disponible — aucun substitut appliqué).`
    ) as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }
  const tile = spectralFetch.tile;

  const metrics: Array<{ label: string; value: string }> = [];
  const sensorTag =
    tile.sensor === 'sentinel-1-rtc'
      ? 'Sentinel-1 SAR'
      : tile.sensor === 'landsat-c2-l2'
      ? 'Landsat TIR'
      : 'Sentinel-2';
  metrics.push({ label: 'Indice calculé', value: tile.index });
  metrics.push({ label: `Scène ${sensorTag}`, value: `${tile.scene_date} (${tile.cloud_cover_pct}%)` });
  if (nasa?.summary.latest_soil_wetness_root !== null && nasa?.summary.latest_soil_wetness_root !== undefined) {
    metrics.push({
      label: 'Humidité sol',
      value: `${Math.round(nasa.summary.latest_soil_wetness_root * 100)}%`,
    });
  }
  logs.push(`> Expression ${sensorTag}: ${tile.s2_expression} · ${tile.scene_id}`);
  logs.push(`> Map.addLayer("${parsed.layerName}") prêt sur la carte.`);

  const [rMinStr, rMaxStr] = tile.legend.rescale.split(',');
  const tileMin = Number(rMinStr);
  const tileMax = Number(rMaxStr);

  const outMin = parsed.hasExplicitVisRange ? parsed.min : Number.isFinite(tileMin) ? tileMin : parsed.min;
  const outMax = parsed.hasExplicitVisRange ? parsed.max : Number.isFinite(tileMax) ? tileMax : parsed.max;

  const paletteStyle = parsed.hasExplicitPalette
    ? inferTitilerColormapFromPalette(parsed.palette)
    : null;

  const adjustedTileUrl = adjustTileUrlVis(tile.tile_url, parsed, paletteStyle?.colormap ?? null) ?? tile.tile_url;
  const adjustedMosaicUrl = adjustTileUrlVis(tile.mosaic_tile_url, parsed, paletteStyle?.colormap ?? null);
  const adjustedMidUrl = adjustTileUrlVis(tile.global_mid_tile_url, parsed, paletteStyle?.colormap ?? null);

  return {
    ok: true,
    layer_name: parsed.layerName,
    dataset_id: parsed.datasetId,
    sensor: tile.sensor,
    min_zoom: tile.min_zoom,
    center: { lat: parsed.lat, lon: parsed.lon },
    zoom: Math.max(tile.min_zoom, parsed.zoom),
    tile_url: adjustedTileUrl,
    mosaic_tile_url: adjustedMosaicUrl,
    global_mid_tile_url: adjustedMidUrl,
    global_world_tile_url: tile.global_world_tile_url ?? null,
    max_native_zoom: tile.sensor === 'landsat-c2-l2' ? 13 : 15,
    bbox: tile.bbox,
    min: outMin,
    max: outMax,
    palette: parsed.palette,
    gradient: paletteStyle ? paletteStyle.gradient : tile.legend.gradient,
    legend_left: parsed.hasExplicitVisRange ? String(outMin) : tile.legend.left,
    legend_mid: parsed.hasExplicitVisRange
      ? String(Math.round(((outMin + outMax) / 2) * 100) / 100)
      : tile.legend.mid,
    legend_right: parsed.hasExplicitVisRange ? String(outMax) : tile.legend.right,
    legend_meaning: tile.legend.meaning,
    enable_3d_globe: parsed.enable3dGlobe,
    expression: tile.s2_expression,
    scene_date: tile.scene_date,
    cloud_cover_pct: tile.cloud_cover_pct,
    metrics,
    logs,
    source: `Exécution GEE · ${tile.source}`,
  };
}
