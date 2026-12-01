import { TtlCache } from './cache.ts';
import { loadSpectralIndices } from './catalogService.ts';

const STAC_SEARCH_URL = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
const MOSAIC_REGISTER_URL = 'https://planetarycomputer.microsoft.com/api/data/v1/mosaic/register';
const TILE_BASE_URL =
  'https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.png';
export interface LiveSpectralTileResult {
  index: string;
  long_name: string;
  domain: string;
  formula: string;
  s2_expression: string;
  used_s2_fallback: boolean;
  scene_id: string;
  scene_date: string;
  cloud_cover_pct: number;
  bbox: [number, number, number, number] | null;
  tile_url: string;
  mosaic_tile_url: string | null;
  global_mid_tile_url: string | null;
  global_world_tile_url: string;
  legend: {
    left: string;
    right: string;
    gradient: string;
  };
  source: string;
}

const stacItemCache = new TtlCache<StacFeature | null>(30 * 60 * 1000, 150);
const spectralTileCache = new TtlCache<LiveSpectralTileResult>(30 * 60 * 1000, 250);
const mosaicIdCache = new TtlCache<string | null>(2 * 60 * 60 * 1000, 8);

const BAND_MAP: Record<string, string> = {
  A: 'B01',
  B: 'B02',
  G: 'B03',
  G1: 'B03',
  Y: 'B03',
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

const CURATED_FORMULAS: Record<string, string> = {
  NDWI: '(B03-B08)/(B03+B08)',
  MNDWI: '(B03-B11)/(B03+B11)',
  NDVI: '(B08-B04)/(B08+B04)',
  NDMI: '(B08-B11)/(B08+B11)',
  NBR: '(B08-B12)/(B08+B12)',
  NDBI: '(B11-B08)/(B11+B08)',
  NDSI: '(B03-B11)/(B03+B11)',
  AWEInsh: '4.0*(B03-B11)-(0.25*B08+2.75*B12)',
  AWEIsh: 'B02+2.5*B03-1.5*(B08+B11)-0.25*B12',
  WRI: '(B03+B04)/(B08+B11)',
  LSWI: '(B08-B11)/(B08+B11)',
  ANDWI: '(B02+B03+B04-B08-B11-B12)/(B02+B03+B04+B08+B11+B12)',
  SAVI: '1.5*(B08-B04)/(B08+B04+0.5)',
  EVI: '2.5*(B08-B04)/(B08+6.0*B04-7.5*B02+1.0)',
  BSI: '((B11+B04)-(B08+B02))/((B11+B04)+(B08+B02))',
};

const VALID_BANDS = new Set(Object.values(BAND_MAP));

export function translateFormulaToS2(shortName: string, rawFormula: string): string | null {
  if (CURATED_FORMULAS[shortName]) {
    return CURATED_FORMULAS[shortName];
  }
  if (!rawFormula) {
    return null;
  }

  const expr = rawFormula.replace(/\s+/g, '');
  const unsupported = ['T', 'VV', 'VH', 'HH', 'HV', 'kNN', 'kNR', 'kNB', 'kNL'];
  if (unsupported.some((tok) => expr.includes(tok))) {
    return null;
  }

  const translated = expr.replace(/\b[A-Za-z][A-Za-z0-9]*\b/g, (tok) => {
    if (BAND_MAP[tok]) return BAND_MAP[tok];
    if (CONST_MAP[tok]) return CONST_MAP[tok];
    return tok;
  });

  const remainingIds = translated.match(/\b[A-Za-z][A-Za-z0-9]*\b/g) ?? [];
  if (remainingIds.length === 0 || !remainingIds.every((id) => VALID_BANDS.has(id))) {
    return null;
  }

  return translated;
}

const S2_TO_MODIS_BAND_MAP: Record<string, string> = {
  B04: 'Nadir_Reflectance_Band1', // Red (620-670 nm)
  B08: 'Nadir_Reflectance_Band2', // NIR (841-876 nm)
  B8A: 'Nadir_Reflectance_Band2', // NIR narrow
  B02: 'Nadir_Reflectance_Band3', // Blue (459-479 nm)
  B01: 'Nadir_Reflectance_Band3', // Coastal/Blue proxy
  B03: 'Nadir_Reflectance_Band4', // Green (545-565 nm)
  B05: 'Nadir_Reflectance_Band5', // 1.24 um proxy
  B06: 'Nadir_Reflectance_Band5',
  B07: 'Nadir_Reflectance_Band5',
  B09: 'Nadir_Reflectance_Band5',
  B11: 'Nadir_Reflectance_Band6', // SWIR 1 (1628-1652 nm)
  B12: 'Nadir_Reflectance_Band7', // SWIR 2 (2105-2155 nm)
};

export function translateS2ToModisExpression(s2Expression: string): string {
  return s2Expression.replace(/\bB(?:0[1-9]|1[12]|8A)\b/g, (band) => S2_TO_MODIS_BAND_MAP[band] ?? band);
}

export function globalWorldUrlForDomain(domain: string, shortName: string): string {
  const dom = (domain || '').toLowerCase();
  const d5 = new Date(Date.now() - 5 * 86400 * 1000).toISOString().slice(0, 10);
  const d16 = new Date(Date.now() - 16 * 86400 * 1000).toISOString().slice(0, 10);

  if (
    dom === 'vegetation' ||
    ['NDVI', 'EVI', 'SAVI', 'CCI', 'GARI', 'GRARI'].includes(shortName)
  ) {
    return (
      `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/` +
      `MODIS_Terra_NDVI_8Day/default/${d16}/` +
      `GoogleMapsCompatible_Level9/{z}/{y}/{x}.png`
    );
  }
  if (
    dom === 'burn' ||
    dom === 'soil' ||
    dom === 'urban' ||
    dom === 'snow' ||
    ['NBR', 'BSI', 'NDBI', 'NDSI', 'CRSWIR'].includes(shortName)
  ) {
    return (
      `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/` +
      `MODIS_Terra_L3_Land_Surface_Temp_8Day_Day/default/${d16}/` +
      `GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`
    );
  }
  return (
    `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/` +
    `SMAP_L4_Analyzed_Root_Zone_Soil_Moisture/default/${d5}/` +
    `GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`
  );
}

export function styleForDomain(domain: string, shortName: string) {
  const dom = (domain || '').toLowerCase();
  if (dom === 'snow' || shortName === 'NDSI') {
    return {
      colormap: 'viridis',
      rescale: '-0.5,0.6',
      legend_left: 'Sans neige (-0.5)',
      legend_right: 'Neige / Glace (+0.6)',
      gradient: 'linear-gradient(to right, #440154, #3b528b, #21918c, #5ec962, #fde725)',
    };
  }
  if (dom === 'water' || ['NDWI', 'MNDWI', 'AWEInsh', 'AWEIsh', 'WRI', 'ANDWI', 'LSWI', 'NDMI'].includes(shortName)) {
    return {
      colormap: 'rdylbu',
      rescale: '-0.6,0.6',
      legend_left: 'Sol sec / Aride (-0.6)',
      legend_right: 'Eau libre / Humide (+0.6)',
      gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #74add1, #313695)',
    };
  }
  if (dom === 'vegetation' || ['NDVI', 'EVI', 'SAVI'].includes(shortName)) {
    return {
      colormap: 'rdylgn',
      rescale: '-0.2,0.85',
      legend_left: 'Sol nu (-0.2)',
      legend_right: 'Végétation dense (+0.85)',
      gradient: 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)',
    };
  }
  if (dom === 'burn') {
    return {
      colormap: 'inferno',
      rescale: '-0.5,0.6',
      legend_left: 'Zone brûlée (-0.5)',
      legend_right: 'Couvert sain (+0.6)',
      gradient: 'linear-gradient(to right, #000004, #57106e, #bc3754, #f98e09, #fcffa4)',
    };
  }
  return {
    colormap: 'viridis',
    rescale: '-0.5,0.6',
    legend_left: 'Valeur basse (-0.5)',
    legend_right: 'Valeur élevée (+0.6)',
    gradient: 'linear-gradient(to right, #440154, #3b528b, #21918c, #5ec962, #fde725)',
  };
}

interface StacFeature {
  id: string;
  bbox?: [number, number, number, number];
  properties?: {
    datetime?: string;
    'eo:cloud_cover'?: number;
  };
}

async function getOrCreateGlobalModisMosaicId(): Promise<string | null> {
  return mosaicIdCache.getOrCompute('global_modis_43a4', async () => {
    try {
      const now = new Date();
      const startDt = new Date(now.getTime() - 24 * 86400 * 1000);
      const datetime = `${startDt.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`;
      const resp = await fetch(MOSAIC_REGISTER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collections: ['modis-43A4-061'],
          datetime,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { searchid?: string };
      return typeof data.searchid === 'string' && data.searchid ? data.searchid : null;
    } catch {
      return null;
    }
  });
}

async function getOrCreateGlobalS2MosaicId(): Promise<string | null> {
  return mosaicIdCache.getOrCompute('global_s2_l2a', async () => {
    try {
      const now = new Date();
      const startDt = new Date(now.getTime() - 180 * 86400 * 1000);
      const datetime = `${startDt.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`;
      const resp = await fetch(MOSAIC_REGISTER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collections: ['sentinel-2-l2a'],
          datetime,
          filter: { op: 'lt', args: [{ property: 'eo:cloud_cover' }, 20] },
          'filter-lang': 'cql2-json',
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { searchid?: string };
      return typeof data.searchid === 'string' && data.searchid ? data.searchid : null;
    } catch {
      return null;
    }
  });
}

async function findBestS2Item(lat: number, lon: number): Promise<StacFeature | null> {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  return stacItemCache.getOrCompute(cacheKey, () => findBestS2ItemUncached(lat, lon));
}

async function findBestS2ItemUncached(lat: number, lon: number): Promise<StacFeature | null> {
  const now = new Date();

  const windows: [number, number, number][] = [
    [120, 25, 0.05],
    [365, 45, 0.08],
    [540, 80, 0.28],
  ];

  for (const [daysBack, maxCloud, delta] of windows) {
    const startDt = new Date(now.getTime() - daysBack * 86400 * 1000);
    const start = `${startDt.toISOString().slice(0, 10)}T00:00:00Z`;
    const end = `${now.toISOString().slice(0, 10)}T23:59:59Z`;
    const bbox = [
      Math.max(-180, lon - delta),
      Math.max(-90, lat - delta),
      Math.min(180, lon + delta),
      Math.min(90, lat + delta),
    ];

    const payload = {
      collections: ['sentinel-2-l2a'],
      bbox,
      datetime: `${start}/${end}`,
      query: { 'eo:cloud_cover': { lt: maxCloud } },
      limit: 12,
    };

    const resp = await fetch(STAC_SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) {
      throw new Error(`Planetary Computer STAC HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as { features?: StacFeature[] };
    const features = data.features ?? [];
    if (features.length > 0) {
      features.sort((a, b) => {
        const cloudA = Number(a.properties?.['eo:cloud_cover'] ?? 100.0);
        const cloudB = Number(b.properties?.['eo:cloud_cover'] ?? 100.0);
        if (cloudA !== cloudB) return cloudA - cloudB;
        const timeA = Date.parse(a.properties?.datetime ?? '') || 0;
        const timeB = Date.parse(b.properties?.datetime ?? '') || 0;
        return timeB - timeA;
      });
      return features[0];
    }
  }
  return null;
}

export async function getLiveSpectralTile(
  lat: number,
  lon: number,
  indexName: string
): Promise<LiveSpectralTileResult> {
  const tileKey = `${lat.toFixed(2)},${lon.toFixed(2)},${indexName.trim().toUpperCase()}`;
  return spectralTileCache.getOrCompute(tileKey, () =>
    computeLiveSpectralTile(lat, lon, indexName)
  );
}

async function computeLiveSpectralTile(
  lat: number,
  lon: number,
  indexName: string
): Promise<LiveSpectralTileResult> {
  const indices = await loadSpectralIndices();
  const normalized = indexName.trim().toLowerCase();
  const target = indices.find((i) => i.short_name.toLowerCase() === normalized);

  const shortName = target ? target.short_name : indexName.trim().toUpperCase();
  const longName = target ? target.long_name : shortName;
  const rawFormula = target ? target.formula : '(G - N) / (G + N)';
  const domain = target ? target.application_domain : 'water';

  let expression = translateFormulaToS2(shortName, rawFormula);
  let usedFallbackFormula = false;
  if (!expression) {
    expression = domain === 'vegetation' ? CURATED_FORMULAS.NDVI : CURATED_FORMULAS.NDWI;
    usedFallbackFormula = true;
  }

  const [item, mosaicId, modisMosaicId] = await Promise.all([
    findBestS2Item(lat, lon),
    getOrCreateGlobalS2MosaicId(),
    getOrCreateGlobalModisMosaicId(),
  ]);

  if (!item) {
    const err = new Error(
      'Aucune scène Sentinel-2 sans nuages trouvée pour cette coordonnée (zone océanique ou polaire).'
    ) as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  const itemId = item.id;
  const props = item.properties ?? {};
  const sceneDt = (props.datetime ?? '').slice(0, 10);
  const cloudCover = Math.round(Number(props['eo:cloud_cover'] ?? 0.0) * 10) / 10;

  const style = styleForDomain(domain, shortName);
  const itemParams = new URLSearchParams({
    collection: 'sentinel-2-l2a',
    item: itemId,
    expression,
    asset_as_band: 'true',
    rescale: style.rescale,
    colormap_name: style.colormap,
  });

  let mosaicTileUrl: string | null = null;
  if (mosaicId) {
    const mosaicParams = new URLSearchParams({
      collection: 'sentinel-2-l2a',
      expression,
      asset_as_band: 'true',
      rescale: style.rescale,
      colormap_name: style.colormap,
    });
    mosaicTileUrl = `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${mosaicId}/tiles/WebMercatorQuad/{z}/{x}/{y}?${mosaicParams.toString()}`;
  }

  let globalMidTileUrl: string | null = null;
  if (modisMosaicId) {
    const modisExpr = translateS2ToModisExpression(expression);
    const modisParams = new URLSearchParams({
      collection: 'modis-43A4-061',
      expression: modisExpr,
      asset_as_band: 'true',
      rescale: style.rescale,
      colormap_name: style.colormap,
    });
    globalMidTileUrl = `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${modisMosaicId}/tiles/WebMercatorQuad/{z}/{x}/{y}?${modisParams.toString()}`;
  }

  const globalWorldTileUrl = globalWorldUrlForDomain(domain, shortName);

  return {
    index: shortName,
    long_name: longName,
    domain,
    formula: rawFormula,
    s2_expression: expression,
    used_s2_fallback: usedFallbackFormula,
    scene_id: itemId,
    scene_date: sceneDt,
    cloud_cover_pct: cloudCover,
    bbox: item.bbox ?? null,
    tile_url: `${TILE_BASE_URL}?${itemParams.toString()}`,
    mosaic_tile_url: mosaicTileUrl,
    global_mid_tile_url: globalMidTileUrl,
    global_world_tile_url: globalWorldTileUrl,
    legend: {
      left: style.legend_left,
      right: style.legend_right,
      gradient: style.gradient,
    },
    source: 'Microsoft Planetary Computer · Sentinel-2 L2A & MODIS Global',
  };
}
