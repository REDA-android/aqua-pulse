export interface SpectralStyleSpec {
  colormap: string;
  rescale: string;
  full_range: string;
  legend_left: string;
  legend_mid: string;
  legend_right: string;
  legend_meaning: string;
  gradient: string;
}

export type SpectralSensor = 'sentinel-2-l2a' | 'sentinel-1-rtc' | 'landsat-c2-l2';

export interface S2SupportInfo {
  computable: boolean;
  sensor?: SpectralSensor;
  reason?: string;
}

// Strict Sentinel-2 L2A band mapping.
// Never alias missing sensor bands like WorldView Yellow (Y) to Green (B03), which causes (G-Y)/(G+Y)=0.
export const BAND_MAP: Record<string, string> = {
  A: 'B01',
  B: 'B02',
  G: 'B03',
  G1: 'B03',
  R: 'B04',
  RE1: 'B05',
  RE2: 'B06',
  RE3: 'B07',
  N: 'B08',
  N2: 'B8A',
  WV: 'B09',
  S1: 'B11',
  S2: 'B12',
};

const CONST_MAP: Record<string, string> = {
  L: '0.5',
  g: '2.5',
  C1: '6.0',
  C2: '7.5',
  c: '1.0',
  alpha: '0.1',
  beta: '0.05',
  gamma: '1.0',
  omega: '2.0',
  epsilon: '1.0',
  lmb: '0.5',
  eta: '0.5',
  k: '0.0',
  fdelta: '0.581',
  sla: '1.0',
  slb: '0.0',
  nexp: '2.0',
  cexp: '1.16',
  p: '2.0',
  lambdaN: '842.0',
  lambdaN2: '865.0',
  lambdaR: '665.0',
  lambdaG: '560.0',
  lambdaS1: '1610.0',
  lambdaS2: '2190.0',
};

// Curated physical Sentinel-2 L2A formulas.
// Note: Sentinel-2 L2A & MODIS 43A4 COGs store reflectance scaled by 10000 (DN * 0.0001).
// Non-scale-invariant formulas must use reflectance in [0, 1] via `(BXX*0.0001)` or `scaleS2Expression`.
export const CURATED_FORMULAS: Record<string, string> = {
  NDWI: '(B03-B08)/(B03+B08)',
  MNDWI: '(B03-B11)/(B03+B11)',
  NDVI: '(B08-B04)/(B08+B04)',
  kNDVI: 'tanh(((B08-B04)/(B08+B04))**2.0)',
  NDMI: '(B08-B11)/(B08+B11)',
  NBR: '(B08-B12)/(B08+B12)',
  NDBI: '(B11-B08)/(B11+B08)',
  NDSI: '(B03-B11)/(B03+B11)',
  AWEInsh: '4.0*((B03*0.0001)-(B11*0.0001))-(0.25*(B08*0.0001)+2.75*(B12*0.0001))',
  AWEIsh: '(B02*0.0001)+2.5*(B03*0.0001)-1.5*((B08*0.0001)+(B11*0.0001))-0.25*(B12*0.0001)',
  WRI: '(B03+B04)/(B08+B11)',
  LSWI: '(B08-B11)/(B08+B11)',
  ANDWI: '(B02+B03+B04-B08-B11-B12)/(B02+B03+B04+B08+B11+B12)',
  SAVI: '1.5*((B08*0.0001)-(B04*0.0001))/((B08*0.0001)+(B04*0.0001)+0.5)',
  EVI: '2.5*((B08*0.0001)-(B04*0.0001))/((B08*0.0001)+6.0*(B04*0.0001)-7.5*(B02*0.0001)+1.0)',
  BSI: '((B11+B04)-(B08+B02))/((B11+B04)+(B08+B02))',
};

export const CURATED_DOMAINS: Record<string, string> = {
  NDWI: 'water',
  MNDWI: 'water',
  NDVI: 'vegetation',
  KNDVI: 'vegetation',
  NDMI: 'vegetation',
  NBR: 'burn',
  NDBI: 'urban',
  NDSI: 'snow',
  AWEINSH: 'water',
  AWEISH: 'water',
  WRI: 'water',
  LSWI: 'vegetation',
  ANDWI: 'water',
  SAVI: 'vegetation',
  EVI: 'vegetation',
  BSI: 'soil',
};

const VALID_BANDS = new Set(Object.values(BAND_MAP));
const ALLOWED_FUNCS = new Set(['tanh', 'exp', 'sqrt', 'abs', 'log']);
const UNSUPPORTED_TOKENS = [
  'T',
  'T1',
  'Y',
  'VV',
  'VH',
  'HH',
  'HV',
];

// Standard Camps-Valls et al. (2021) RBF kernel expansions (sigma = 0.15 -> 2*sigma^2 = 0.045)
const RBF_KERNEL_EXPANSIONS: Record<string, string> = {
  kNN: '1.0',
  kGG: '1.0',
  kNR: 'exp(-((((B08*0.0001)-(B04*0.0001))**2.0)/0.045))',
  kNB: 'exp(-((((B08*0.0001)-(B02*0.0001))**2.0)/0.045))',
  kNL: 'exp(-((((B08*0.0001)-0.5)**2.0)/0.045))',
  kGR: 'exp(-((((B03*0.0001)-(B04*0.0001))**2.0)/0.045))',
  kGB: 'exp(-((((B03*0.0001)-(B02*0.0001))**2.0)/0.045))',
};

// Authentic Sentinel-2 L2A Bottom-of-Atmosphere reflectance prototypes (0..1)
// used for scale-invariance detection, constant-formula rejection, polarity check, and rescale calibration.
export const REFERENCE_SPECTRA: Record<
  'water' | 'forest' | 'crop' | 'soil' | 'urban' | 'burn' | 'snow',
  Record<string, number>
> = {
  water: {
    B01: 0.05, B02: 0.04, B03: 0.05, B04: 0.03, B05: 0.02, B06: 0.015,
    B07: 0.015, B08: 0.01, B8A: 0.01, B09: 0.01, B11: 0.008, B12: 0.006,
  },
  forest: {
    B01: 0.02, B02: 0.025, B03: 0.055, B04: 0.03, B05: 0.08, B06: 0.24,
    B07: 0.30, B08: 0.38, B8A: 0.39, B09: 0.35, B11: 0.14, B12: 0.06,
  },
  crop: {
    B01: 0.04, B02: 0.05, B03: 0.09, B04: 0.07, B05: 0.14, B06: 0.28,
    B07: 0.33, B08: 0.42, B8A: 0.43, B09: 0.38, B11: 0.22, B12: 0.12,
  },
  soil: {
    B01: 0.12, B02: 0.14, B03: 0.20, B04: 0.28, B05: 0.31, B06: 0.33,
    B07: 0.35, B08: 0.36, B8A: 0.37, B09: 0.32, B11: 0.44, B12: 0.38,
  },
  urban: {
    B01: 0.14, B02: 0.16, B03: 0.18, B04: 0.20, B05: 0.21, B06: 0.22,
    B07: 0.23, B08: 0.22, B8A: 0.23, B09: 0.20, B11: 0.30, B12: 0.25,
  },
  burn: {
    B01: 0.04, B02: 0.04, B03: 0.05, B04: 0.06, B05: 0.07, B06: 0.08,
    B07: 0.09, B08: 0.08, B8A: 0.09, B09: 0.08, B11: 0.16, B12: 0.18,
  },
  snow: {
    B01: 0.85, B02: 0.86, B03: 0.87, B04: 0.85, B05: 0.84, B06: 0.82,
    B07: 0.80, B08: 0.78, B8A: 0.75, B09: 0.65, B11: 0.08, B12: 0.05,
  },
};

function evaluateExprOnSpectrum(
  expr: string,
  spectrum: Record<string, number>,
  bandScale: number
): number | null {
  try {
    const jsExpr = expr
      .replace(/\b(tanh|exp|sqrt|abs|log)\b/g, 'Math.$1')
      .replace(/\b(B(?:0[1-9]|1[12]|8A))\b/g, (b) =>
        String((spectrum[b] ?? 0.2) * bandScale)
      );
    const fn = new Function(`"use strict"; return (${jsExpr});`);
    const out = Number(fn());
    return Number.isFinite(out) ? out : null;
  } catch {
    return null;
  }
}

export function evaluateS2AcrossSpectra(
  s2Expr: string
): Record<'water' | 'forest' | 'crop' | 'soil' | 'urban' | 'burn' | 'snow', number | null> {
  const keys = Object.keys(REFERENCE_SPECTRA) as Array<keyof typeof REFERENCE_SPECTRA>;
  const out = {} as Record<keyof typeof REFERENCE_SPECTRA, number | null>;
  for (const k of keys) {
    out[k] = evaluateExprOnSpectrum(s2Expr, REFERENCE_SPECTRA[k], 10000);
  }
  return out;
}

function foldConstPowers(expr: string): string {
  // Planetary Computer / rio-tiler rejects `const**const` (e.g. `1.0**2.0` in ATSAVI, `2.0**0.5` in DPDD).
  return expr.replace(
    /(?<![A-Za-z0-9_])(\d+(?:\.\d+)?)\*\*(\d+(?:\.\d+)?)(?![A-Za-z0-9_])/g,
    (_m, baseStr, expStr) => {
      const val = Number(baseStr) ** Number(expStr);
      return Number.isFinite(val)
        ? String(Math.round(val * 10000) / 10000)
        : `${baseStr}*${baseStr}`;
    }
  );
}

function translateRawToUnscaledS2(rawFormula: string): string | null {
  if (!rawFormula) return null;
  let expr = rawFormula.replace(/\s+/g, '');
  if (UNSUPPORTED_TOKENS.some((tok) => new RegExp(`\\b${tok}\\b`).test(expr))) {
    return null;
  }

  // Expand RBF kernel tokens (kNN, kNR, kNB, kNL, kGG, kGR, kGB) before single-band mapping
  expr = expr.replace(
    /\b(kNN|kGG|kNR|kNB|kNL|kGR|kGB)\b/g,
    (tok) => RBF_KERNEL_EXPANSIONS[tok] ?? tok
  );

  const translated = expr.replace(/\b[A-Za-z][A-Za-z0-9]*\b/g, (tok) => {
    if (VALID_BANDS.has(tok)) return tok;
    if (BAND_MAP[tok]) return BAND_MAP[tok];
    if (CONST_MAP[tok]) return CONST_MAP[tok];
    if (ALLOWED_FUNCS.has(tok.toLowerCase())) return tok.toLowerCase();
    return tok;
  });

  const remainingIds = translated.match(/\b[A-Za-z][A-Za-z0-9]*\b/g) ?? [];
  const bandIds = remainingIds.filter((id) => VALID_BANDS.has(id));
  if (
    bandIds.length === 0 ||
    !remainingIds.every((id) => VALID_BANDS.has(id) || ALLOWED_FUNCS.has(id))
  ) {
    return null;
  }

  return foldConstPowers(translated);
}

/**
 * Determines whether a Sentinel-2 band expression is NOT homogeneous of degree 0
 * by testing across ALL reference land-cover spectra (prevents false scale-invariance
 * when a single sample spectrum happens to evaluate to 0, such as ExG = 2G - R - B).
 */
export function needsReflectanceScaling(s2Expr: string): boolean {
  if (s2Expr.includes('*0.0001')) return false;
  const spectra = Object.values(REFERENCE_SPECTRA);
  let validPairs = 0;
  for (const sp of spectra) {
    const valReflectance = evaluateExprOnSpectrum(s2Expr, sp, 1);
    const valRawDn = evaluateExprOnSpectrum(s2Expr, sp, 10000);
    if (valReflectance === null || valRawDn === null) continue;
    validPairs++;
    if (Math.abs(valReflectance - valRawDn) > 1e-4) {
      return true;
    }
  }
  return validPairs === 0;
}

export function scaleS2Expression(s2Expr: string): string {
  if (s2Expr.includes('*0.0001')) return s2Expr;
  return s2Expr.replace(/\b(B(?:0[1-9]|1[12]|8A))\b/g, '($1*0.0001)');
}

// Microsoft Planetary Computer TiTiler enforces a strict 384-character expression limit.
export const TITILER_MAX_EXPR_LENGTH = 384;

/**
 * Sentinel-2 L2A Processing Baseline 04.00+ (Jan 2022 onwards) adds a +1000 DN BOA offset
 * (reflectance = (DN - 1000) / 10000). Without subtracting 1000 before ratio/index math,
 * NDVI, NDWI, BSI, NBR, and all S2 indices compress toward zero and shift colors dramatically.
 * MODIS 43A4 does NOT have this offset, so only wrap Sentinel-2 tile URL expressions.
 *
 * When clamping each band via `where(BXX>1000,BXX-1000,1)` exceeds TiTiler's 384-char limit,
 * automatically switch to the algebraically equivalent compact `(BXX-1000)` form (16 chars shorter
 * per band occurrence) so complex multi-band formulas (ANDWI, BAIS2, MuWIR, NDDI, etc.) never HTTP 400.
 */
export function applyS2BoaOffset(s2Expr: string): string {
  if (!s2Expr || s2Expr.includes('where(')) return s2Expr;
  const clamped = s2Expr.replace(/\b(B(?:0[1-9]|1[12]|8A))\b/g, 'where($1>1000,$1-1000,1)');
  if (clamped.length <= TITILER_MAX_EXPR_LENGTH) {
    return clamped;
  }
  const compact = s2Expr.replace(/\b(B(?:0[1-9]|1[12]|8A))\b/g, '($1-1000)');
  if (compact.length <= TITILER_MAX_EXPR_LENGTH) {
    return compact;
  }
  return s2Expr;
}

export function translateFormulaToS2(shortName: string, rawFormula: string): string | null {
  if (CURATED_FORMULAS[shortName]) {
    return CURATED_FORMULAS[shortName];
  }
  const translated = translateRawToUnscaledS2(rawFormula);
  if (!translated) return null;
  return needsReflectanceScaling(translated) ? scaleS2Expression(translated) : translated;
}

// ── Sentinel-1 RTC SAR Radar (vv / vh linear gamma0) ──────────────────────────────────────────
export const REFERENCE_S1_SPECTRA: Record<
  'water' | 'forest' | 'crop' | 'soil' | 'urban' | 'burn' | 'snow',
  { vv: number; vh: number }
> = {
  water: { vv: 0.012, vh: 0.0025 },
  forest: { vv: 0.16, vh: 0.052 },
  crop: { vv: 0.11, vh: 0.028 },
  soil: { vv: 0.055, vh: 0.011 },
  urban: { vv: 0.36, vh: 0.095 },
  burn: { vv: 0.045, vh: 0.008 },
  snow: { vv: 0.08, vh: 0.018 },
};

export function translateFormulaToS1(_shortName: string, rawFormula: string): string | null {
  if (!rawFormula) return null;
  const expr = rawFormula.replace(/\s+/g, '');
  if (/\b(HH|HV)\b/.test(expr)) return null;
  if (!/\b(VV|VH)\b/.test(expr)) return null;

  const translated = expr.replace(/\b[A-Za-z][A-Za-z0-9]*\b/g, (tok) => {
    if (tok === 'VV') return 'vv';
    if (tok === 'VH') return 'vh';
    if (CONST_MAP[tok]) return CONST_MAP[tok];
    if (ALLOWED_FUNCS.has(tok.toLowerCase())) return tok.toLowerCase();
    return tok;
  });

  const ids = translated.match(/\b[A-Za-z][A-Za-z0-9]*\b/g) ?? [];
  const hasBand = ids.some((id) => id === 'vv' || id === 'vh');
  if (!hasBand || !ids.every((id) => id === 'vv' || id === 'vh' || ALLOWED_FUNCS.has(id))) {
    return null;
  }
  return foldConstPowers(translated);
}

export function evaluateS1AcrossSpectra(
  s1Expr: string
): Record<'water' | 'forest' | 'crop' | 'soil' | 'urban' | 'burn' | 'snow', number | null> {
  const keys = Object.keys(REFERENCE_S1_SPECTRA) as Array<keyof typeof REFERENCE_S1_SPECTRA>;
  const out = {} as Record<keyof typeof REFERENCE_S1_SPECTRA, number | null>;
  for (const k of keys) {
    try {
      const sp = REFERENCE_S1_SPECTRA[k];
      const jsExpr = s1Expr
        .replace(/\b(tanh|exp|sqrt|abs|log)\b/g, 'Math.$1')
        .replace(/\bvv\b/g, String(sp.vv))
        .replace(/\bvh\b/g, String(sp.vh));
      const fn = new Function(`"use strict"; return (${jsExpr});`);
      const v = Number(fn());
      out[k] = Number.isFinite(v) ? v : null;
    } catch {
      out[k] = null;
    }
  }
  return out;
}

// ── Landsat 8/9 Collection 2 L2 Thermal TIR (lwir11) + Optical ────────────────────────────────
const LANDSAT_BAND_MAP: Record<string, string> = {
  A: 'where(coastal>7273,coastal*0.0000275-0.2,0.001)',
  B: 'where(blue>7273,blue*0.0000275-0.2,0.001)',
  G: 'where(green>7273,green*0.0000275-0.2,0.001)',
  R: 'where(red>7273,red*0.0000275-0.2,0.001)',
  N: 'where(nir08>7273,nir08*0.0000275-0.2,0.001)',
  S1: 'where(swir16>7273,swir16*0.0000275-0.2,0.001)',
  S2: 'where(swir22>7273,swir22*0.0000275-0.2,0.001)',
};
// Compact linear Collection 2 L2 reflectance scaling (24 chars shorter per band occurrence)
// used automatically when the clamped `where(...)` form exceeds TiTiler's 384-char limit.
const LANDSAT_COMPACT_BAND_MAP: Record<string, string> = {
  A: 'coastal*2.75e-5-0.2',
  B: 'blue*2.75e-5-0.2',
  G: 'green*2.75e-5-0.2',
  R: 'red*2.75e-5-0.2',
  N: 'nir08*2.75e-5-0.2',
  S1: 'swir16*2.75e-5-0.2',
  S2: 'swir22*2.75e-5-0.2',
};
const LANDSAT_VALID_ASSETS = new Set([
  'coastal',
  'blue',
  'green',
  'red',
  'nir08',
  'swir16',
  'swir22',
  'lwir11',
  'where',
]);

const REFERENCE_THERMAL_KELVIN: Record<keyof typeof REFERENCE_SPECTRA, number> = {
  water: 290,
  forest: 294,
  crop: 298,
  soil: 316,
  urban: 319,
  burn: 324,
  snow: 268,
};

function compileLandsatFormula(expr: string, compact: boolean): string | null {
  // Formulas that explicitly divide T/10000 expect T in 0.1K (~3000) so T/10000 ≈ 0.30 (same scale as reflectance);
  // formulas using raw T alongside reflectance expect scaled BT (Kelvin / 1000 ≈ 0.30).
  const hasDiv10000 = /T1?\/10000/.test(expr);
  const tExpr = compact
    ? hasDiv10000
      ? '(lwir11*0.03418+1490)'
      : '(lwir11*3.418e-6+0.149)'
    : hasDiv10000
    ? '(where(lwir11>20000,lwir11*0.00341802+149.0,295.0)*10.0)'
    : '(where(lwir11>20000,lwir11*0.00341802+149.0,295.0)*0.001)';
  const bandMap = compact ? LANDSAT_COMPACT_BAND_MAP : LANDSAT_BAND_MAP;

  const translated = expr.replace(/\b[A-Za-z][A-Za-z0-9]*\b/g, (tok) => {
    if (tok === 'T' || tok === 'T1') return tExpr;
    if (bandMap[tok]) return `(${bandMap[tok]})`;
    if (CONST_MAP[tok]) return CONST_MAP[tok];
    if (ALLOWED_FUNCS.has(tok.toLowerCase())) return tok.toLowerCase();
    return tok;
  });

  // Ignore scientific notation `e` inside numeric literals like `2.75e-5`
  const sanitizedForIds = translated.replace(/\d(?:\.\d+)?e[+-]?\d+/gi, '0');
  const ids: string[] = sanitizedForIds.match(/\b[A-Za-z][A-Za-z0-9]*\b/g) ?? [];
  if (
    !ids.includes('lwir11') ||
    !ids.every((id) => LANDSAT_VALID_ASSETS.has(id) || ALLOWED_FUNCS.has(id))
  ) {
    return null;
  }
  return foldConstPowers(translated);
}

export function translateFormulaToLandsat(_shortName: string, rawFormula: string): string | null {
  if (!rawFormula) return null;
  const expr = rawFormula.replace(/\s+/g, '');
  if (!/\b(T|T1)\b/.test(expr)) return null;
  if (/\b(VV|VH|HH|HV|Y|RE1|RE2|RE3|WV|N2)\b/.test(expr)) return null;

  const clamped = compileLandsatFormula(expr, false);
  if (!clamped) return null;
  if (clamped.length <= TITILER_MAX_EXPR_LENGTH) {
    return clamped;
  }
  const compact = compileLandsatFormula(expr, true);
  if (compact && compact.length <= TITILER_MAX_EXPR_LENGTH) {
    return compact;
  }
  return null;
}

export function evaluateLandsatAcrossSpectra(
  rawFormula: string
): Record<'water' | 'forest' | 'crop' | 'soil' | 'urban' | 'burn' | 'snow', number | null> {
  const keys = Object.keys(REFERENCE_SPECTRA) as Array<keyof typeof REFERENCE_SPECTRA>;
  const out = {} as Record<keyof typeof REFERENCE_SPECTRA, number | null>;
  const expr = (rawFormula || '').replace(/\s+/g, '');
  const hasDiv10000 = /T1?\/10000/.test(expr);
  for (const k of keys) {
    try {
      const sp = REFERENCE_SPECTRA[k];
      const kelvin = REFERENCE_THERMAL_KELVIN[k];
      const tVal = hasDiv10000 ? kelvin * 10.0 : kelvin * 0.001;
      const jsExpr = expr.replace(/\b[A-Za-z][A-Za-z0-9]*\b/g, (tok) => {
        if (tok === 'T' || tok === 'T1') return String(tVal);
        if (BAND_MAP[tok]) return String(sp[BAND_MAP[tok]] ?? 0.2);
        if (CONST_MAP[tok]) return CONST_MAP[tok];
        if (ALLOWED_FUNCS.has(tok.toLowerCase())) return `Math.${tok.toLowerCase()}`;
        return tok;
      });
      const fn = new Function(`"use strict"; return (${jsExpr});`);
      const v = Number(fn());
      out[k] = Number.isFinite(v) ? v : null;
    } catch {
      out[k] = null;
    }
  }
  return out;
}

export function classifyS2Support(shortName: string, rawFormula: string): S2SupportInfo {
  if (CURATED_FORMULAS[shortName]) {
    const curatedFinal = applyS2BoaOffset(CURATED_FORMULAS[shortName]);
    if (curatedFinal.length <= TITILER_MAX_EXPR_LENGTH) {
      return { computable: true, sensor: 'sentinel-2-l2a' };
    }
  }
  const expr = (rawFormula || '').replace(/\s+/g, '');
  if (!expr) {
    return { computable: false, reason: 'Formule spectrale absente.' };
  }
  if (/\b(HH|HV)\b/.test(expr)) {
    return {
      computable: false,
      reason: 'Requiert polarisation radar HH/HV (ALOS PALSAR L-band, absente sur Sentinel-1 IW)',
    };
  }
  if (/\b(VV|VH)\b/.test(expr)) {
    const s1Expr = translateFormulaToS1(shortName, rawFormula);
    if (!s1Expr) {
      return { computable: false, reason: 'Formule Radar SAR incompatible avec Sentinel-1 RTC' };
    }
    if (s1Expr.length > TITILER_MAX_EXPR_LENGTH) {
      return {
        computable: false,
        reason: `Formule Radar SAR trop longue pour le moteur de tuiles (> ${TITILER_MAX_EXPR_LENGTH} caractères)`,
      };
    }
    const evals = Object.values(evaluateS1AcrossSpectra(s1Expr)).filter(
      (v): v is number => v !== null && Number.isFinite(v)
    );
    if (evals.length < 3 || Math.max(...evals) - Math.min(...evals) < 1e-6) {
      return { computable: false, reason: 'Formule Radar SAR dégénérée' };
    }
    return { computable: true, sensor: 'sentinel-1-rtc' };
  }
  if (/\b(T1?|LST)\b/.test(expr)) {
    const l8Expr = translateFormulaToLandsat(shortName, rawFormula);
    if (!l8Expr) {
      return {
        computable: false,
        reason: `Formule thermique incompatible ou trop longue pour le moteur TiTiler (> ${TITILER_MAX_EXPR_LENGTH} caractères)`,
      };
    }
    const evals = Object.values(evaluateLandsatAcrossSpectra(rawFormula)).filter(
      (v): v is number => v !== null && Number.isFinite(v)
    );
    if (evals.length < 3 || Math.max(...evals) - Math.min(...evals) < 1e-6) {
      return { computable: false, reason: 'Formule thermique dégénérée' };
    }
    return { computable: true, sensor: 'landsat-c2-l2' };
  }
  if (/\bY\b/.test(expr)) {
    return { computable: false, reason: 'Requiert bande Jaune WorldView-2/3 (absente sur Sentinel-2/Landsat)' };
  }
  const translated = translateFormulaToS2(shortName, rawFormula);
  if (!translated) {
    return { computable: false, reason: 'Requiert un paramètre externe absent des images satellites (ex. PAR ou indice n)' };
  }
  const finalS2Expr = applyS2BoaOffset(translated);
  if (finalS2Expr.length > TITILER_MAX_EXPR_LENGTH) {
    return {
      computable: false,
      reason: `Formule Sentinel-2 trop longue pour le moteur TiTiler (${finalS2Expr.length} > ${TITILER_MAX_EXPR_LENGTH} caractères)`,
    };
  }
  // Reject degenerate expressions that collapse to a constant across all land-cover spectra
  const evals = Object.values(evaluateS2AcrossSpectra(translated)).filter(
    (v): v is number => v !== null && Number.isFinite(v)
  );
  if (evals.length < 3 || Math.max(...evals) - Math.min(...evals) < 1e-6) {
    return { computable: false, reason: 'Formule dégénérée ou bandes non différenciées sur Sentinel-2' };
  }
  return { computable: true, sensor: 'sentinel-2-l2a' };
}

// Sentinel-2 Red-Edge (B05, B06, B07) and Water Vapor (B09) do NOT exist on MODIS 43A4.
const MODIS_COMPATIBLE_S2_BANDS = new Set(['B01', 'B02', 'B03', 'B04', 'B08', 'B8A', 'B11', 'B12']);

const S2_TO_MODIS_BAND_MAP: Record<string, string> = {
  B04: 'Nadir_Reflectance_Band1', // Red (620-670 nm)
  B08: 'Nadir_Reflectance_Band2', // NIR (841-876 nm)
  B8A: 'Nadir_Reflectance_Band2', // NIR narrow
  B02: 'Nadir_Reflectance_Band3', // Blue (459-479 nm)
  B01: 'Nadir_Reflectance_Band3', // Coastal/Blue proxy
  B03: 'Nadir_Reflectance_Band4', // Green (545-565 nm)
  B11: 'Nadir_Reflectance_Band6', // SWIR 1 (1628-1652 nm)
  B12: 'Nadir_Reflectance_Band7', // SWIR 2 (2105-2155 nm)
};

export function hasModisCompatibleBands(s2Expression: string): boolean {
  const bands = s2Expression.match(/\bB(?:0[1-9]|1[12]|8A)\b/g) ?? [];
  return bands.length > 0 && bands.every((b) => MODIS_COMPATIBLE_S2_BANDS.has(b));
}

export function translateS2ToModisExpression(s2Expression: string): string | null {
  if (!hasModisCompatibleBands(s2Expression)) {
    return null;
  }
  return s2Expression.replace(
    /\bB(?:0[1-9]|1[12]|8A)\b/g,
    (band) => S2_TO_MODIS_BAND_MAP[band] ?? band
  );
}

const YLGNBU_GRADIENT =
  'linear-gradient(to right, #ffffd9, #edf8b1, #7fcdbb, #41b6c4, #225ea8, #081d58)';
const YLGNBU_REV_GRADIENT =
  'linear-gradient(to right, #081d58, #225ea8, #41b6c4, #7fcdbb, #edf8b1, #ffffd9)';
const RDYLGN_GRADIENT =
  'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)';
const RDYLGN_REV_GRADIENT =
  'linear-gradient(to right, #006837, #66bd63, #ffffbf, #f46d43, #a50026)';
const RDYLBU_GRADIENT =
  'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)';
const RDYLBU_REV_GRADIENT =
  'linear-gradient(to right, #313695, #74add1, #ffffbf, #f46d43, #a50026)';
const PUBU_GRADIENT =
  'linear-gradient(to right, #fff7fb, #d0d1e6, #74a9cf, #0570b0, #023858)';
const PUBU_REV_GRADIENT =
  'linear-gradient(to right, #023858, #0570b0, #74a9cf, #d0d1e6, #fff7fb)';
const YLORRD_GRADIENT =
  'linear-gradient(to right, #ffffcc, #feb24c, #f03b20, #bd0026)';
const YLORBR_GRADIENT =
  'linear-gradient(to right, #ffffe5, #fec44f, #d95f0e, #662506)';

function fmtTick(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 100) return String(Math.round(v));
  if (abs >= 10) return String(Math.round(v * 10) / 10);
  return String(Math.round(v * 100) / 100);
}

function formatRescale(lo: number, hi: number): string {
  return `${fmtTick(lo)},${fmtTick(hi)}`;
}

/**
 * Calibrates rescale bounds and polarity dynamically from real Sentinel-2 reference spectra
 * for any non-curated Awesome Spectral Indices formula so no index is ever clipped solid
 * or painted with inverted colors.
 */
function calibrateDynamicStyle(
  dom: string,
  s2Expression: string,
  base: SpectralStyleSpec
): SpectralStyleSpec {
  if (!s2Expression) return base;
  const vals = evaluateS2AcrossSpectra(s2Expression);
  const finiteEntries = Object.entries(vals).filter(
    (entry): entry is [keyof typeof REFERENCE_SPECTRA, number] =>
      entry[1] !== null && Number.isFinite(entry[1]) && Math.abs(entry[1]) < 1e5
  );
  if (finiteEntries.length < 3) return base;

  // Exclude extreme singularity outliers when computing display range
  const sorted = finiteEntries.map(([, v]) => v).sort((a, b) => a - b);
  let pMin = sorted[0];
  let pMax = sorted[sorted.length - 1];
  // If snow or water creates an order-of-magnitude outlier outside the relevant domain, use trimmed bounds
  if (sorted.length >= 5) {
    const coreMin = sorted[1];
    const coreMax = sorted[sorted.length - 2];
    const coreSpan = Math.max(1e-4, coreMax - coreMin);
    if (pMax - coreMax > coreSpan * 4) pMax = coreMax + coreSpan * 0.35;
    if (coreMin - pMin > coreSpan * 4) pMin = coreMin - coreSpan * 0.35;
  }

  // 1. Verify domain physical polarity so colors NEVER invert meaning
  let out: SpectralStyleSpec = { ...base };
  const w = vals.water;
  const f = vals.forest;
  const s = vals.soil;
  const u = vals.urban;
  const b = vals.burn;
  const sn = vals.snow;

  if (dom === 'water' && w !== null && s !== null && f !== null && w < s && w < f) {
    out = {
      ...out,
      colormap: 'ylgnbu_r',
      gradient: YLGNBU_REV_GRADIENT,
      legend_left: `Eau (${fmtTick(pMin)})`,
      legend_mid: `Humide (${fmtTick((pMin + pMax) / 2)})`,
      legend_right: `Sec (${fmtTick(pMax)})`,
      legend_meaning: 'Bleu foncé = eau libre (valeurs basses) · Turquoise = humide · Jaune = sol sec',
    };
  } else if (dom === 'burn' && b !== null && f !== null && b > f) {
    out = {
      ...out,
      colormap: 'rdylgn_r',
      gradient: RDYLGN_REV_GRADIENT,
      legend_left: `Sain (${fmtTick(pMin)})`,
      legend_mid: `Modéré (${fmtTick((pMin + pMax) / 2)})`,
      legend_right: `Brûlé (${fmtTick(pMax)})`,
      legend_meaning: 'Vert = végétation intacte · Jaune = sec · Rouge = zone brûlée (valeurs élevées)',
    };
  } else if (dom === 'vegetation' && f !== null && s !== null && f < s) {
    out = {
      ...out,
      colormap: 'rdylgn_r',
      gradient: RDYLGN_REV_GRADIENT,
      legend_left: `Dense (${fmtTick(pMin)})`,
      legend_mid: `Épars (${fmtTick((pMin + pMax) / 2)})`,
      legend_right: `Sol nu (${fmtTick(pMax)})`,
      legend_meaning: 'Vert = couvert dense (valeurs basses) · Jaune = épars · Rouge = sol nu',
    };
  } else if (dom === 'urban' && u !== null && f !== null && u < f) {
    out = {
      ...out,
      colormap: 'rdylgn',
      gradient: RDYLGN_GRADIENT,
      legend_left: `Bâti (${fmtTick(pMin)})`,
      legend_mid: `Mixte (${fmtTick((pMin + pMax) / 2)})`,
      legend_right: `Végétal (${fmtTick(pMax)})`,
      legend_meaning: 'Rouge = bâti dense (valeurs basses) · Jaune = mixte · Vert = végétation',
    };
  } else if (dom === 'soil' && s !== null && f !== null && s < f) {
    out = {
      ...out,
      colormap: 'rdylgn',
      gradient: RDYLGN_GRADIENT,
      legend_left: `Sol nu (${fmtTick(pMin)})`,
      legend_mid: `Épars (${fmtTick((pMin + pMax) / 2)})`,
      legend_right: `Couvert (${fmtTick(pMax)})`,
      legend_meaning: 'Rouge = sol nu/aride (valeurs basses) · Jaune = épars · Vert = couvert végétal',
    };
  } else if (dom === 'snow' && sn !== null && s !== null && sn < s) {
    out = {
      ...out,
      colormap: 'pubu_r',
      gradient: PUBU_REV_GRADIENT,
      legend_left: `Neige (${fmtTick(pMin)})`,
      legend_mid: `Fonte (${fmtTick((pMin + pMax) / 2)})`,
      legend_right: `Sans neige (${fmtTick(pMax)})`,
      legend_meaning: 'Bleu foncé = neige/glace (valeurs basses) · Bleu clair = fonte · Blanc = sol nu',
    };
  }

  // 2. Verify rescale range covers actual physical values without solid clipping or flat compression
  const [rMin, rMax] = out.rescale.split(',').map(Number);
  const rSpan = Math.max(1e-4, rMax - rMin);
  const aSpan = Math.max(1e-4, pMax - pMin);
  const allAbove = sorted.every((v) => v >= rMax);
  const allBelow = sorted.every((v) => v <= rMin);
  const outside = pMax < rMin || pMin > rMax || allAbove || allBelow;
  const badlyScaled = aSpan / rSpan < 0.18 || aSpan / rSpan > 3.2;

  if (outside || badlyScaled) {
    const pad = aSpan * 0.08;
    const calMin = pMin - pad;
    const calMax = pMax + pad;
    const calMid = (calMin + calMax) / 2;
    const leftLabel = out.legend_left.replace(/\s*\([^)]*\)\s*$/, '');
    const midLabel = out.legend_mid.replace(/\s*\([^)]*\)\s*$/, '');
    const rightLabel = out.legend_right.replace(/\s*\([^)]*\)\s*$/, '');
    out = {
      ...out,
      rescale: formatRescale(calMin, calMax),
      full_range: `${fmtTick(calMin)} à ${fmtTick(calMax)}`,
      legend_left: `${leftLabel} (${fmtTick(calMin)})`,
      legend_mid: `${midLabel} (${fmtTick(calMid)})`,
      legend_right: `${rightLabel} (${fmtTick(calMax)})`,
    };
  }

  return out;
}

export function styleForDomain(
  domain: string,
  shortName: string,
  s2Expression = ''
): SpectralStyleSpec {
  const rawName = (shortName || '').trim();
  const code = rawName.toUpperCase();
  const dom = (domain || '').toLowerCase();

  // 1. Specific Curated Index Specs (exact textbook ranges & colormaps)
  // Note: `BaI` (Bare Soil Index, soil domain) must NEVER collide with `BAI` (Burned Area Index).
  if (rawName === 'BaI' || (code === 'BAI' && dom === 'soil')) {
    return {
      colormap: 'rdylgn_r',
      rescale: '-0.25,0.40',
      full_range: '-0.5 à +0.6',
      legend_left: 'Couvert (-0.25)',
      legend_mid: 'Épars (0.08)',
      legend_right: 'Sol nu (+0.40)',
      legend_meaning: 'Vert = couvert végétal · Jaune = sol mixte · Rouge = sol nu / minéral',
      gradient: RDYLGN_REV_GRADIENT,
    };
  }

  if (code === 'NDSI') {
    return {
      colormap: 'pubu',
      rescale: '-0.40,0.65',
      full_range: '-1.0 à +1.0',
      legend_left: 'Sans neige (-0.4)',
      legend_mid: 'Fonte (+0.15)',
      legend_right: 'Neige (+0.65)',
      legend_meaning: 'Blanc = roche/sol · Bleu ciel = fonte · Bleu foncé = neige/glace',
      gradient: PUBU_GRADIENT,
    };
  }

  if (code === 'WRI') {
    return {
      colormap: 'ylgnbu',
      rescale: '0.35,1.45',
      full_range: '0.2 à +3.0',
      legend_left: 'Sec (0.35)',
      legend_mid: 'Humide (0.90)',
      legend_right: 'Eau (>1.00)',
      legend_meaning: 'Jaune = sol/végétation · Turquoise = humide · Bleu = eau libre (>1.0)',
      gradient: YLGNBU_GRADIENT,
    };
  }

  if (code === 'SWM') {
    return {
      colormap: 'ylgnbu',
      rescale: '0.15,2.50',
      full_range: '0.1 à +5.0',
      legend_left: 'Terre (0.15)',
      legend_mid: 'Humide (1.30)',
      legend_right: 'Eau (2.50+)',
      legend_meaning: 'Jaune = sol/végétation · Turquoise = humide · Bleu = eau libre Sentinel',
      gradient: YLGNBU_GRADIENT,
    };
  }

  if (code === 'AWEINSH') {
    return {
      colormap: 'ylgnbu',
      rescale: '-1.4,0.3',
      full_range: '-3.0 à +1.2',
      legend_left: 'Aride (-1.4)',
      legend_mid: 'Seuil (0.0)',
      legend_right: 'Eau (+0.3)',
      legend_meaning: 'Jaune = sol sec · Turquoise = berge humide · Bleu = eau nette (>0)',
      gradient: YLGNBU_GRADIENT,
    };
  }

  if (code === 'AWEISH') {
    return {
      colormap: 'ylgnbu',
      rescale: '-0.8,0.6',
      full_range: '-1.5 à +1.2',
      legend_left: 'Aride (-0.8)',
      legend_mid: 'Seuil (0.0)',
      legend_right: 'Eau (+0.6)',
      legend_meaning: 'Jaune = sol sec · Turquoise = berge/ombre · Bleu = eau libre (>0)',
      gradient: YLGNBU_GRADIENT,
    };
  }

  if (code === 'MBWI') {
    return {
      colormap: 'ylgnbu',
      rescale: '-1.00,0.15',
      full_range: '-1.5 à +0.5',
      legend_left: 'Sol sec (-1.0)',
      legend_mid: 'Humide (-0.4)',
      legend_right: 'Eau (+0.15)',
      legend_meaning: 'Jaune = sol sec · Turquoise = berge/végétation · Bleu = eau libre',
      gradient: YLGNBU_GRADIENT,
    };
  }

  if (code === 'WI2015') {
    return {
      colormap: 'ylgnbu',
      rescale: '-35,10',
      full_range: '-40 à +15',
      legend_left: 'Sol sec (-35)',
      legend_mid: 'Transition (-12)',
      legend_right: 'Eau (+10)',
      legend_meaning: 'Jaune = sol sec · Turquoise = humide · Bleu foncé = eau libre (WI2015)',
      gradient: YLGNBU_GRADIENT,
    };
  }

  if (code === 'NDPONI') {
    return {
      colormap: 'ylgnbu_r',
      rescale: '-0.65,0.45',
      full_range: '-1.0 à +1.0',
      legend_left: 'Eau (-0.65)',
      legend_mid: 'Humide (-0.10)',
      legend_right: 'Sec (+0.45)',
      legend_meaning: 'Bleu foncé = étang/eau (S1 < G) · Turquoise = humide · Jaune = sol/végétation',
      gradient: YLGNBU_REV_GRADIENT,
    };
  }

  if (code === 'NDTI') {
    return {
      colormap: 'rdylbu_r',
      rescale: '-0.30,0.25',
      full_range: '-1.0 à +1.0',
      legend_left: 'Eau claire (-0.30)',
      legend_mid: 'Modéré (0.00)',
      legend_right: 'Turbide (+0.25)',
      legend_meaning: 'Bleu = eau claire · Jaune = turbidité modérée · Rouge = eau turbide / sédiments',
      gradient: RDYLBU_REV_GRADIENT,
    };
  }

  if (code === 'NDCI') {
    return {
      colormap: 'rdylgn',
      rescale: '-0.25,0.45',
      full_range: '-1.0 à +1.0',
      legend_left: 'Eau claire (-0.25)',
      legend_mid: 'Algues (0.10)',
      legend_right: 'Chlorophylle (+0.45)',
      legend_meaning: 'Rouge/ocre = eau sans algues · Jaune = modéré · Vert = chlorophylle / bloom',
      gradient: RDYLGN_GRADIENT,
    };
  }

  if (code === 'NDVIMNDWI') {
    return {
      colormap: 'ylgnbu_r',
      rescale: '-1.10,1.20',
      full_range: '-2.0 à +2.0',
      legend_left: 'Eau (-1.10)',
      legend_mid: 'Sol nu (0.05)',
      legend_right: 'Végétation (+1.20)',
      legend_meaning: 'Bleu = eau libre (NDVI − MNDWI < 0) · Turquoise = sol · Jaune = végétation',
      gradient: YLGNBU_REV_GRADIENT,
    };
  }

  if (code === 'OSI') {
    return {
      colormap: 'ylorrd',
      rescale: '1.6,3.8',
      full_range: '1.0 à +5.0',
      legend_left: 'Eau pure (1.6)',
      legend_mid: 'Modéré (2.7)',
      legend_right: 'Nappe/Sol (3.8+)',
      legend_meaning: 'Jaune = eau propre · Orange = film de surface · Rouge = forte réflectance (G+R)/B',
      gradient: YLORRD_GRADIENT,
    };
  }

  if (code === 'PI') {
    return {
      colormap: 'ylorrd',
      rescale: '0.20,0.92',
      full_range: '0.0 à +1.0',
      legend_left: 'Eau (0.20)',
      legend_mid: 'Mixte (0.56)',
      legend_right: 'Plastique/NIR (0.92)',
      legend_meaning: 'Jaune = eau libre · Orange = débris flottants · Rouge = fort signal NIR/(NIR+R)',
      gradient: YLORRD_GRADIENT,
    };
  }

  if (code === 'NDMI' || code === 'LSWI') {
    return {
      colormap: 'rdylbu',
      rescale: '-0.40,0.55',
      full_range: '-1.0 à +1.0',
      legend_left: 'Sec (-0.40)',
      legend_mid: 'Modéré (0.10)',
      legend_right: 'Hydraté (+0.55)',
      legend_meaning: 'Rouge = stress sec · Jaune = déficit · Bleu = végétation hydratée',
      gradient: RDYLBU_GRADIENT,
    };
  }

  if (code === 'NMDI') {
    return {
      colormap: 'rdylbu',
      rescale: '0.45,0.85',
      full_range: '0.0 à +1.2',
      legend_left: 'Sec (0.45)',
      legend_mid: 'Modéré (0.65)',
      legend_right: 'Humide (0.85)',
      legend_meaning: 'Rouge = sécheresse sol/canopée · Jaune = modéré · Bleu = humidité élevée',
      gradient: RDYLBU_GRADIENT,
    };
  }

  if (['NDWI', 'MNDWI', 'ANDWI', 'NDWI2', 'NWI', 'WI1', 'WI2', 'S2WI', 'SRWI'].includes(code)) {
    return {
      colormap: 'ylgnbu',
      rescale: '-0.50,0.50',
      full_range: '-1.0 à +1.0',
      legend_left: 'Sec (-0.50)',
      legend_mid: 'Humide (0.00)',
      legend_right: 'Eau (+0.50)',
      legend_meaning: 'Jaune = sol sec · Turquoise = sol saturé · Bleu foncé = eau libre',
      gradient: YLGNBU_GRADIENT,
    };
  }

  if (code === 'BAI' || code === 'BAIM') {
    return {
      colormap: 'ylorrd',
      rescale: '0,120',
      full_range: '0 à 500+',
      legend_left: 'Intact (0)',
      legend_mid: 'Modéré (60)',
      legend_right: 'Brûlé (120+)',
      legend_meaning: 'Jaune = végétation saine · Orange = stress · Rouge = charbon / zone brûlée',
      gradient: YLORRD_GRADIENT,
    };
  }

  if (code === 'BAIS2') {
    return {
      colormap: 'rdylgn_r',
      rescale: '0.05,1.05',
      full_range: '0.0 à +1.3',
      legend_left: 'Sain (0.05)',
      legend_mid: 'Sec (0.55)',
      legend_right: 'Brûlé (1.05)',
      legend_meaning: 'Vert = végétation intacte · Jaune = sol sec · Rouge = cicatrice brûlée (BAIS2)',
      gradient: RDYLGN_REV_GRADIENT,
    };
  }

  if (code === 'MIRBI') {
    return {
      colormap: 'ylorrd',
      rescale: '1.15,2.30',
      full_range: '0.8 à +2.6',
      legend_left: 'Sain (1.15)',
      legend_mid: 'Sec (1.72)',
      legend_right: 'Brûlé (2.30)',
      legend_meaning: 'Jaune = couvert intact · Orange = sec · Rouge = zone brûlée (MIRBI SWIR)',
      gradient: YLORRD_GRADIENT,
    };
  }

  if (code === 'NBR' || code === 'NBR2') {
    return {
      colormap: 'rdylgn',
      rescale: '-0.35,0.65',
      full_range: '-1.0 à +1.0',
      legend_left: 'Brûlé (-0.35)',
      legend_mid: 'Sec (0.15)',
      legend_right: 'Sain (+0.65)',
      legend_meaning: 'Rouge = brûlé ou sol nu · Jaune = sec · Vert = couvert sain intact',
      gradient: RDYLGN_GRADIENT,
    };
  }

  if (code === 'NBRPLUS' || code === 'NBRSWIR') {
    return {
      colormap: 'rdylgn_r',
      rescale: code === 'NBRPLUS' ? '-0.90,0.05' : '-0.45,0.15',
      full_range: '-1.0 à +1.0',
      legend_left: code === 'NBRPLUS' ? 'Sain (-0.90)' : 'Sain (-0.45)',
      legend_mid: code === 'NBRPLUS' ? 'Modéré (-0.42)' : 'Modéré (-0.15)',
      legend_right: code === 'NBRPLUS' ? 'Brûlé (+0.05)' : 'Brûlé (+0.15)',
      legend_meaning: 'Vert = couvert sain · Jaune = transition · Rouge = zone brûlée',
      gradient: RDYLGN_REV_GRADIENT,
    };
  }

  if (code === 'BITM' || code === 'BIXS' || code === 'BI' || code === 'RI') {
    return {
      colormap: 'ylorbr',
      rescale: code === 'BI' ? '-0.35,0.30' : '0.05,0.45',
      full_range: '-0.5 à +0.8',
      legend_left: code === 'BI' ? 'Sombre (-0.35)' : 'Sombre (0.05)',
      legend_mid: code === 'BI' ? 'Moyen (-0.02)' : 'Moyen (0.25)',
      legend_right: code === 'BI' ? 'Brillant (+0.30)' : 'Brillant (0.45)',
      legend_meaning: 'Clair = eau/ombrage · Ambre = mixte · Brun = sol minéral brillant',
      gradient: YLORBR_GRADIENT,
    };
  }

  if (code === 'NDBI' || code === 'UI') {
    return {
      colormap: 'rdylgn_r',
      rescale: '-0.40,0.35',
      full_range: '-1.0 à +1.0',
      legend_left: 'Végétal (-0.40)',
      legend_mid: 'Mixte (0.00)',
      legend_right: 'Bâti (+0.35)',
      legend_meaning: 'Vert = végétation/eau · Jaune = périurbain · Rouge = bâti dense',
      gradient: RDYLGN_REV_GRADIENT,
    };
  }

  if (code === 'BSI') {
    return {
      colormap: 'rdylgn_r',
      rescale: '-0.35,0.40',
      full_range: '-1.0 à +1.0',
      legend_left: 'Couvert (-0.35)',
      legend_mid: 'Épars (0.05)',
      legend_right: 'Sol nu (+0.40)',
      legend_meaning: 'Vert = couvert végétal · Jaune = transition · Rouge = sol nu / sable',
      gradient: RDYLGN_REV_GRADIENT,
    };
  }

  if (code === 'S2REP') {
    return {
      colormap: 'rdylgn',
      rescale: '695,730',
      full_range: '685 à 740 nm',
      legend_left: 'Stress (695 nm)',
      legend_mid: 'Modéré (712 nm)',
      legend_right: 'Chlorophylle (730 nm)',
      legend_meaning: 'Rouge = sol/stress (<700 nm) · Jaune = épars · Vert = forte chlorophylle (Red-Edge)',
      gradient: RDYLGN_GRADIENT,
    };
  }

  if (code === 'SAVI' || code === 'OSAVI' || code === 'MSAVI' || code === 'TSAVI' || code === 'ATSAVI') {
    return {
      colormap: 'rdylgn',
      rescale: '-0.05,0.55',
      full_range: '-0.5 à +1.0',
      legend_left: 'Sol nu (-0.05)',
      legend_mid: 'Épars (0.25)',
      legend_right: 'Dense (+0.55)',
      legend_meaning: 'Rouge = sol minéral · Jaune = culture éparse · Vert = couvert dense',
      gradient: RDYLGN_GRADIENT,
    };
  }

  if (code === 'EVI' || code === 'EVI2') {
    return {
      colormap: 'rdylgn',
      rescale: '-0.05,0.65',
      full_range: '-0.5 à +1.0',
      legend_left: 'Sol nu (-0.05)',
      legend_mid: 'Modéré (0.30)',
      legend_right: 'Dense (+0.65)',
      legend_meaning: 'Rouge = sol nu · Jaune = prairie/culture · Vert = biomasse forte',
      gradient: RDYLGN_GRADIENT,
    };
  }

  if (code === 'KNDVI') {
    return {
      colormap: 'rdylgn',
      rescale: '0.00,0.45',
      full_range: '0.0 à +0.76',
      legend_left: 'Sol nu (0.00)',
      legend_mid: 'Modéré (0.20)',
      legend_right: 'Dense (+0.45)',
      legend_meaning: 'Rouge = sans chlorophylle · Jaune = modéré · Vert = couvert dense',
      gradient: RDYLGN_GRADIENT,
    };
  }

  if (['RVI', 'SR', 'CIG', 'CIRE', 'CVI', 'MSR', 'MSR705', 'OCVI'].includes(code)) {
    return {
      colormap: 'rdylgn',
      rescale: '0.5,4.5',
      full_range: '0.0 à 8.0+',
      legend_left: 'Faible (0.5)',
      legend_mid: 'Moyen (2.5)',
      legend_right: 'Élevé (4.5+)',
      legend_meaning: 'Rouge = sol nu/faible · Jaune = modéré · Vert = forte biomasse',
      gradient: RDYLGN_GRADIENT,
    };
  }

  if (code === 'NDVI') {
    return {
      colormap: 'rdylgn',
      rescale: '-0.10,0.85',
      full_range: '-1.0 à +1.0',
      legend_left: 'Sol nu (-0.10)',
      legend_mid: 'Épars (0.35)',
      legend_right: 'Dense (+0.85)',
      legend_meaning: 'Rouge = eau/sol nu · Jaune = végétation éparse · Vert = forêt dense',
      gradient: RDYLGN_GRADIENT,
    };
  }

  // 2. Domain Base Specs -> Dynamically calibrated against actual formula reflectance response
  let base: SpectralStyleSpec;
  if (dom === 'snow') {
    base = {
      colormap: 'pubu',
      rescale: '-0.40,0.65',
      full_range: '-1.0 à +1.0',
      legend_left: 'Sans neige (-0.4)',
      legend_mid: 'Fonte (+0.15)',
      legend_right: 'Neige (+0.65)',
      legend_meaning: 'Blanc = roche/sol · Bleu ciel = fonte · Bleu foncé = neige/glace',
      gradient: PUBU_GRADIENT,
    };
  } else if (dom === 'water') {
    base = {
      colormap: 'ylgnbu',
      rescale: '-0.50,0.50',
      full_range: '-1.0 à +1.0',
      legend_left: 'Sec (-0.50)',
      legend_mid: 'Humide (0.00)',
      legend_right: 'Eau (+0.50)',
      legend_meaning: 'Jaune = sol sec · Turquoise = sol saturé · Bleu foncé = eau libre',
      gradient: YLGNBU_GRADIENT,
    };
  } else if (dom === 'burn') {
    base = {
      colormap: 'rdylgn',
      rescale: '-0.35,0.65',
      full_range: '-1.0 à +1.0',
      legend_left: 'Brûlé (-0.35)',
      legend_mid: 'Sec (0.15)',
      legend_right: 'Sain (+0.65)',
      legend_meaning: 'Rouge = brûlé ou sol nu · Jaune = sec · Vert = couvert sain intact',
      gradient: RDYLGN_GRADIENT,
    };
  } else if (dom === 'urban') {
    base = {
      colormap: 'rdylgn_r',
      rescale: '-0.40,0.35',
      full_range: '-1.0 à +1.0',
      legend_left: 'Végétal (-0.40)',
      legend_mid: 'Mixte (0.00)',
      legend_right: 'Bâti (+0.35)',
      legend_meaning: 'Vert = végétation/eau · Jaune = périurbain · Rouge = bâti dense',
      gradient: RDYLGN_REV_GRADIENT,
    };
  } else if (dom === 'soil') {
    base = {
      colormap: 'rdylgn_r',
      rescale: '-0.35,0.40',
      full_range: '-1.0 à +1.0',
      legend_left: 'Couvert (-0.35)',
      legend_mid: 'Épars (0.05)',
      legend_right: 'Sol nu (+0.40)',
      legend_meaning: 'Vert = couvert végétal · Jaune = transition · Rouge = sol nu / sable',
      gradient: RDYLGN_REV_GRADIENT,
    };
  } else if (dom === 'vegetation') {
    base = {
      colormap: 'rdylgn',
      rescale: '-0.10,0.85',
      full_range: '-1.0 à +1.0',
      legend_left: 'Sol nu (-0.10)',
      legend_mid: 'Épars (0.35)',
      legend_right: 'Dense (+0.85)',
      legend_meaning: 'Rouge = eau/sol nu · Jaune = végétation éparse · Vert = forêt dense',
      gradient: RDYLGN_GRADIENT,
    };
  } else {
    base = {
      colormap: 'ylgnbu',
      rescale: '-0.50,0.60',
      full_range: '-1.0 à +1.0',
      legend_left: 'Bas (-0.50)',
      legend_mid: 'Neutre (0.05)',
      legend_right: 'Élevé (+0.60)',
      legend_meaning: 'Jaune = faible réponse · Turquoise = modéré · Bleu = forte réponse',
      gradient: YLGNBU_GRADIENT,
    };
  }

  return calibrateDynamicStyle(dom, s2Expression, base);
}

const VIRIDIS_GRADIENT =
  'linear-gradient(to right, #440154, #3b528b, #21918c, #5ec962, #fde725)';

export function styleForS1(
  _domain: string,
  _shortName: string,
  s1Expr: string
): SpectralStyleSpec {
  const vals = evaluateS1AcrossSpectra(s1Expr);
  const valid = Object.values(vals).filter((v): v is number => v !== null && Number.isFinite(v));
  const sorted = [...valid].sort((a, b) => a - b);
  const pMin = sorted.length > 0 ? sorted[0] : -0.5;
  const pMax = sorted.length > 0 ? sorted[sorted.length - 1] : 0.8;
  const span = Math.max(1e-4, pMax - pMin);
  const lo = pMin - span * 0.08;
  const hi = pMax + span * 0.08;
  const mid = (lo + hi) / 2;
  return {
    colormap: 'viridis',
    rescale: formatRescale(lo, hi),
    full_range: `${fmtTick(lo)} à ${fmtTick(hi)}`,
    legend_left: `Faible SAR (${fmtTick(lo)})`,
    legend_mid: `Modéré (${fmtTick(mid)})`,
    legend_right: `Fort SAR (${fmtTick(hi)})`,
    legend_meaning: 'Violet = eau lisse / faible rétrodiffusion · Vert = végétation · Jaune = forte rugosité/bâti (Sentinel-1 RTC)',
    gradient: VIRIDIS_GRADIENT,
  };
}

export function styleForLandsat(
  domain: string,
  _shortName: string,
  rawFormula: string
): SpectralStyleSpec {
  const dom = (domain || '').toLowerCase();
  const vals = evaluateLandsatAcrossSpectra(rawFormula);
  const valid = Object.values(vals).filter((v): v is number => v !== null && Number.isFinite(v));
  const sorted = [...valid].sort((a, b) => a - b);
  const pMin = sorted.length > 0 ? sorted[0] : -0.5;
  const pMax = sorted.length > 0 ? sorted[sorted.length - 1] : 0.5;
  const span = Math.max(1e-4, pMax - pMin);
  const lo = pMin - span * 0.08;
  const hi = pMax + span * 0.08;
  const mid = (lo + hi) / 2;

  const b = vals.burn;
  const f = vals.forest;
  const u = vals.urban;
  const s = vals.soil;

  if (dom === 'burn') {
    const highIsBurn = b !== null && f !== null && b > f;
    return {
      colormap: highIsBurn ? 'rdylgn_r' : 'rdylgn',
      rescale: formatRescale(lo, hi),
      full_range: `${fmtTick(lo)} à ${fmtTick(hi)}`,
      legend_left: highIsBurn ? `Sain (${fmtTick(lo)})` : `Brûlé (${fmtTick(lo)})`,
      legend_mid: `Modéré (${fmtTick(mid)})`,
      legend_right: highIsBurn ? `Brûlé (${fmtTick(hi)})` : `Sain (${fmtTick(hi)})`,
      legend_meaning: highIsBurn
        ? 'Vert = couvert sain · Jaune = sec · Rouge = zone chaude/brûlée (Landsat TIR)'
        : 'Rouge = zone chaude/brûlée · Jaune = sec · Vert = couvert sain (Landsat TIR)',
      gradient: highIsBurn ? RDYLGN_REV_GRADIENT : RDYLGN_GRADIENT,
    };
  }
  if (dom === 'urban') {
    const highIsUrban = u !== null && f !== null && u > f;
    return {
      colormap: highIsUrban ? 'rdylgn_r' : 'rdylgn',
      rescale: formatRescale(lo, hi),
      full_range: `${fmtTick(lo)} à ${fmtTick(hi)}`,
      legend_left: highIsUrban ? `Végétal (${fmtTick(lo)})` : `Bâti (${fmtTick(lo)})`,
      legend_mid: `Mixte (${fmtTick(mid)})`,
      legend_right: highIsUrban ? `Bâti (${fmtTick(hi)})` : `Végétal (${fmtTick(hi)})`,
      legend_meaning: highIsUrban
        ? 'Vert = végétation/frais · Jaune = périurbain · Rouge = îlot de chaleur urbain (Landsat TIR)'
        : 'Rouge = îlot de chaleur urbain · Jaune = mixte · Vert = végétation/frais (Landsat TIR)',
      gradient: highIsUrban ? RDYLGN_REV_GRADIENT : RDYLGN_GRADIENT,
    };
  }
  const highIsSoil = s !== null && f !== null && s > f;
  return {
    colormap: highIsSoil ? 'rdylgn_r' : 'rdylgn',
    rescale: formatRescale(lo, hi),
    full_range: `${fmtTick(lo)} à ${fmtTick(hi)}`,
    legend_left: highIsSoil ? `Couvert (${fmtTick(lo)})` : `Sol nu (${fmtTick(lo)})`,
    legend_mid: `Transition (${fmtTick(mid)})`,
    legend_right: highIsSoil ? `Sol nu (${fmtTick(hi)})` : `Couvert (${fmtTick(hi)})`,
    legend_meaning: highIsSoil
      ? 'Vert = couvert frais · Jaune = transition · Rouge = sol nu chaud (Landsat TIR)'
      : 'Rouge = sol nu chaud · Jaune = transition · Vert = couvert frais (Landsat TIR)',
    gradient: highIsSoil ? RDYLGN_REV_GRADIENT : RDYLGN_GRADIENT,
  };
}
