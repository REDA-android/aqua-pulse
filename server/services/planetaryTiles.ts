import { TtlCache } from './cache.ts';
import { loadSpectralIndices } from './catalogService.ts';
import {
  CURATED_DOMAINS,
  CURATED_FORMULAS,
  TITILER_MAX_EXPR_LENGTH,
  type SpectralSensor,
  applyS2BoaOffset,
  classifyS2Support,
  hasModisCompatibleBands,
  styleForDomain,
  styleForLandsat,
  styleForS1,
  translateFormulaToLandsat,
  translateFormulaToS1,
  translateFormulaToS2,
  translateS2ToModisExpression,
} from './spectralFormula.ts';

export {
  CURATED_FORMULAS,
  applyS2BoaOffset,
  classifyS2Support,
  hasModisCompatibleBands,
  styleForDomain,
  styleForLandsat,
  styleForS1,
  translateFormulaToLandsat,
  translateFormulaToS1,
  translateFormulaToS2,
  translateS2ToModisExpression,
};

const STAC_SEARCH_URL = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
const MOSAIC_REGISTER_URL = 'https://planetarycomputer.microsoft.com/api/data/v1/mosaic/register';
const TILE_BASE_URL =
  'https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.webp';

export interface LiveSpectralTileResult {
  index: string;
  long_name: string;
  domain: string;
  sensor: SpectralSensor;
  min_zoom: number;
  formula: string;
  s2_expression: string;
  used_s2_fallback: boolean;
  modis_approximated: boolean;
  scene_id: string;
  scene_date: string;
  cloud_cover_pct: number;
  bbox: [number, number, number, number] | null;
  tile_url: string;
  mosaic_tile_url: string | null;
  global_mid_tile_url: string | null;
  global_world_tile_url: string | null;
  legend: {
    left: string;
    mid: string;
    right: string;
    meaning: string;
    rescale: string;
    full_range: string;
    gradient: string;
  };
  source: string;
}

const stacItemCache = new TtlCache<StacFeature | null>(30 * 60 * 1000, 150);
const spectralTileCache = new TtlCache<LiveSpectralTileResult>(30 * 60 * 1000, 250);
const mosaicIdCache = new TtlCache<string>(2 * 60 * 60 * 1000, 16);
const mosaicInflight = new Map<string, Promise<string | null>>();

/**
 * Returns a NASA GIBS global WMTS layer (z=2..4) ONLY when an EXACT 1-to-1 physical
 * match exists (MODIS Aqua NDVI strictly for NDVI, MODIS Terra NDSI strictly for NDSI).
 * NEVER substitutes another index (e.g. never paints NDVI when the user asked for SAVI, GNDVI, kNDVI, NDWI, etc.).
 */
export function globalWorldUrlForDomain(_domain: string, shortName: string): string | null {
  const code = (shortName || '').trim().toUpperCase();
  const d5 = new Date(Date.now() - 5 * 86400 * 1000).toISOString().slice(0, 10);

  if (code === 'NDVI') {
    return (
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' +
      'MODIS_Aqua_L3_NDVI_Monthly/default/default/' +
      'GoogleMapsCompatible_Level7/{z}/{y}/{x}.png'
    );
  }
  if (code === 'NDSI') {
    return (
      `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/` +
      `MODIS_Terra_NDSI_Snow_Cover/default/${d5}/` +
      `GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`
    );
  }
  return null;
}

export interface StacFeature {
  id: string;
  bbox?: [number, number, number, number];
  properties?: {
    datetime?: string;
    'eo:cloud_cover'?: number;
  };
}

export function bboxContainsPoint(
  bbox: [number, number, number, number] | undefined | null,
  lat: number,
  lon: number
): boolean {
  if (!bbox || bbox.length !== 4) return false;
  const [west, south, east, north] = bbox;
  return lon >= west && lon <= east && lat >= south && lat <= north;
}

async function registerPcMosaic(
  cacheKey: string,
  body: Record<string, unknown>,
  timeoutMs = 5000
): Promise<string | null> {
  const cached = mosaicIdCache.get(cacheKey);
  if (cached) return cached;

  const existing = mosaicInflight.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const resp = await fetch(MOSAIC_REGISTER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { searchid?: string };
      const id = typeof data.searchid === 'string' && data.searchid ? data.searchid : null;
      if (id) {
        mosaicIdCache.set(cacheKey, id);
      }
      return id;
    } catch {
      return null;
    } finally {
      mosaicInflight.delete(cacheKey);
    }
  })();

  mosaicInflight.set(cacheKey, promise);
  return promise;
}

async function getOrCreateGlobalModisMosaicId(): Promise<string | null> {
  const now = new Date();
  const startDt = new Date(now.getTime() - 60 * 86400 * 1000);
  const datetime = `${startDt.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`;
  return registerPcMosaic('global_modis_43a4', {
    collections: ['modis-43A4-061'],
    datetime,
  });
}

async function getOrCreateModis13Q1MosaicId(): Promise<string | null> {
  const now = new Date();
  const startDt = new Date(now.getTime() - 90 * 86400 * 1000);
  const datetime = `${startDt.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`;
  return registerPcMosaic('global_modis_13q1', {
    collections: ['modis-13Q1-061'],
    datetime,
  });
}

function buildModis13Q1TileUrl(
  mosaicId: string,
  asset: '250m_16_days_NDVI' | '250m_16_days_EVI' = '250m_16_days_NDVI'
): string {
  const params = new URLSearchParams({
    collection: 'modis-13Q1-061',
    assets: asset,
    rescale: asset === '250m_16_days_EVI' ? '-500,6500' : '-1000,8500',
    colormap_name: 'rdylgn',
  });
  return `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${mosaicId}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.webp?${params.toString()}`;
}

export async function getModisNdviGlobalMidUrl(timeoutMs = 1500): Promise<string | null> {
  const mosaicId = await withTimeout(getOrCreateModis13Q1MosaicId(), timeoutMs, null);
  return mosaicId ? buildModis13Q1TileUrl(mosaicId, '250m_16_days_NDVI') : null;
}

async function getOrCreateGlobalS2MosaicId(): Promise<string | null> {
  const now = new Date();
  const startDt = new Date(now.getTime() - 365 * 86400 * 1000);
  const datetime = `${startDt.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`;
  return registerPcMosaic('global_s2_l2a', {
    collections: ['sentinel-2-l2a'],
    datetime,
    filter: { op: 'lt', args: [{ property: 'eo:cloud_cover' }, 25] },
    'filter-lang': 'cql2-json',
  });
}

async function getOrCreateGlobalS1MosaicId(): Promise<string | null> {
  const now = new Date();
  const startDt = new Date(now.getTime() - 365 * 86400 * 1000);
  const datetime = `${startDt.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`;
  return registerPcMosaic('global_s1_rtc', {
    collections: ['sentinel-1-rtc'],
    datetime,
    'filter-lang': 'cql2-json',
    sortby: [{ field: 'datetime', direction: 'desc' }],
  });
}

async function getOrCreateGlobalLandsatMosaicId(): Promise<string | null> {
  const now = new Date();
  const startDt = new Date(now.getTime() - 540 * 86400 * 1000);
  const datetime = `${startDt.toISOString().slice(0, 10)}T00:00:00Z/${now.toISOString().slice(0, 10)}T23:59:59Z`;
  return registerPcMosaic('global_landsat_c2_l2', {
    collections: ['landsat-c2-l2'],
    datetime,
    'filter-lang': 'cql2-json',
    filter: {
      op: 'and',
      args: [
        { op: '<', args: [{ property: 'eo:cloud_cover' }, 25] },
        { op: 'in', args: [{ property: 'platform' }, ['landsat-8', 'landsat-9']] },
      ],
    },
    sortby: [{ field: 'datetime', direction: 'desc' }],
  });
}

async function getOrCreateCollectionMosaicId(collection: string): Promise<string | null> {
  if (collection === 'sentinel-2-l2a') return getOrCreateGlobalS2MosaicId();
  if (collection === 'landsat-c2-l2') return getOrCreateGlobalLandsatMosaicId();
  if (collection === 'sentinel-1-rtc') return getOrCreateGlobalS1MosaicId();
  if (collection === 'modis-13Q1-061') return getOrCreateModis13Q1MosaicId();
  if (collection === 'modis-43A4-061') return getOrCreateGlobalModisMosaicId();
  return registerPcMosaic(`global_${collection}`, {
    collections: [collection],
  });
}

export function warmPlanetaryMosaics(): void {
  void getOrCreateGlobalS2MosaicId().catch(() => {});
  void getOrCreateGlobalModisMosaicId().catch(() => {});
  void getOrCreateModis13Q1MosaicId().catch(() => {});
  void getOrCreateGlobalS1MosaicId().catch(() => {});
  void getOrCreateGlobalLandsatMosaicId().catch(() => {});
  void getOrCreateCollectionMosaicId('cop-dem-glo-30').catch(() => {});
  void getOrCreateCollectionMosaicId('nasadem').catch(() => {});
  void getOrCreateCollectionMosaicId('jrc-gsw').catch(() => {});
  void getOrCreateCollectionMosaicId('esa-worldcover').catch(() => {});
  void getOrCreateCollectionMosaicId('io-lulc-annual-v02').catch(() => {});
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function findBestS2Item(lat: number, lon: number): Promise<StacFeature | null> {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  return stacItemCache.getOrCompute(cacheKey, () => findBestS2ItemUncached(lat, lon));
}

async function findBestS2ItemUncached(lat: number, lon: number): Promise<StacFeature | null> {
  const now = new Date();

  // First two windows query a tight point-centered box so returned tiles contain (lat, lon).
  const windows: [number, number, number][] = [
    [120, 25, 0.002],
    [365, 50, 0.005],
    [540, 85, 0.22],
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
      limit: 16,
    };

    const resp = await fetch(STAC_SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(9000),
    });
    if (!resp.ok) {
      throw new Error(`Planetary Computer STAC HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as { features?: StacFeature[] };
    const features = data.features ?? [];
    if (features.length > 0) {
      features.sort((a, b) => {
        const covA = bboxContainsPoint(a.bbox, lat, lon) ? 0 : 1;
        const covB = bboxContainsPoint(b.bbox, lat, lon) ? 0 : 1;
        if (covA !== covB) return covA - covB;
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

export async function findBestCollectionItem(
  collection: string,
  lat: number,
  lon: number
): Promise<StacFeature | null> {
  if (collection === 'sentinel-2-l2a') {
    return findBestS2Item(lat, lon);
  }
  const cacheKey = `col:${collection}:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const isLandsat = collection === 'landsat-c2-l2';
  return stacItemCache.getOrCompute(cacheKey, async () => {
    for (const delta of [0.005, 0.25]) {
      const bbox = [
        Math.max(-180, lon - delta),
        Math.max(-90, lat - delta),
        Math.min(180, lon + delta),
        Math.min(90, lat + delta),
      ];
      try {
        const searchBody: Record<string, unknown> = {
          collections: [collection],
          bbox,
          limit: isLandsat ? 16 : 8,
        };
        if (isLandsat) {
          searchBody.query = {
            'eo:cloud_cover': { lt: 35 },
            platform: { in: ['landsat-8', 'landsat-9'] },
          };
        }
        const resp = await fetch(STAC_SEARCH_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(searchBody),
          signal: AbortSignal.timeout(7000),
        });
        if (!resp.ok) continue;
        const data = (await resp.json()) as { features?: StacFeature[] };
        const features = data.features ?? [];
        if (features.length > 0) {
          features.sort((a, b) => {
            const covA = bboxContainsPoint(a.bbox, lat, lon) ? 0 : 1;
            const covB = bboxContainsPoint(b.bbox, lat, lon) ? 0 : 1;
            if (covA !== covB) return covA - covB;
            if (isLandsat) {
              const cloudA = Number(a.properties?.['eo:cloud_cover'] ?? 100);
              const cloudB = Number(b.properties?.['eo:cloud_cover'] ?? 100);
              if (Math.abs(cloudA - cloudB) > 5) return cloudA - cloudB;
            }
            const timeA = Date.parse(a.properties?.datetime ?? '') || 0;
            const timeB = Date.parse(b.properties?.datetime ?? '') || 0;
            return timeB - timeA;
          });
          return features[0];
        }
      } catch {
        // Continue to next bbox radius
      }
    }
    return null;
  });
}

export interface PcCollectionTileResult {
  item: StacFeature | null;
  tile_url: string | null;
  mosaic_tile_url: string | null;
  scene_date: string;
  cloud_cover_pct: number | null;
  bbox: [number, number, number, number] | null;
}

export async function getPcCollectionTile(params: {
  collection: string;
  lat: number;
  lon: number;
  assets: string | string[];
  assetBidx?: string;
  colorFormula?: string;
  colormapName?: string;
  rescale?: string;
  nodata?: string;
  includeMosaic?: boolean;
}): Promise<PcCollectionTileResult> {
  const {
    collection,
    lat,
    lon,
    assets,
    assetBidx,
    colorFormula,
    colormapName,
    rescale,
    nodata,
    includeMosaic = true,
  } = params;
  const [item, mosaicId] = await Promise.all([
    findBestCollectionItem(collection, lat, lon),
    includeMosaic ? withTimeout(getOrCreateCollectionMosaicId(collection), 4000, null) : Promise.resolve(null),
  ]);

  const assetList = Array.isArray(assets) ? assets : [assets];
  const buildParams = (itemId?: string) => {
    const p = new URLSearchParams();
    p.set('collection', collection);
    if (itemId) p.set('item', itemId);
    for (const a of assetList) {
      p.append('assets', a);
    }
    if (assetBidx) p.set('asset_bidx', assetBidx);
    if (colorFormula) p.set('color_formula', colorFormula);
    if (colormapName) p.set('colormap_name', colormapName);
    if (rescale) p.set('rescale', rescale);
    if (nodata !== undefined) p.set('nodata', nodata);
    return p.toString();
  };

  const mosaicTileUrl = mosaicId
    ? `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${mosaicId}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.webp?${buildParams()}`
    : null;

  const tileUrl = item
    ? `${TILE_BASE_URL}?${buildParams(item.id)}`
    : mosaicTileUrl;

  const rawCloud = item?.properties?.['eo:cloud_cover'];
  const cloudCoverPct =
    rawCloud !== undefined && Number.isFinite(Number(rawCloud))
      ? Math.round(Number(rawCloud) * 10) / 10
      : null;

  return {
    item,
    tile_url: tileUrl,
    mosaic_tile_url: mosaicTileUrl,
    scene_date: (item?.properties?.datetime ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10),
    cloud_cover_pct: cloudCoverPct,
    bbox: item?.bbox ?? null,
  };
}

export async function getLiveSpectralTile(
  lat: number,
  lon: number,
  indexName: string,
  scope: 'map' | 'zone' = 'map'
): Promise<LiveSpectralTileResult> {
  const upperIdx = indexName.trim().toUpperCase();
  const tileKey =
    scope === 'map'
      ? `map:${upperIdx}`
      : `zone:${lat.toFixed(2)},${lon.toFixed(2)},${upperIdx}`;

  const cached = spectralTileCache.get(tileKey);
  if (cached) return cached;

  const computed = await computeLiveSpectralTile(lat, lon, indexName, scope);
  // Persist full-quality results in cache (Red-Edge indices legitimately have global_mid_tile_url = null)
  if (computed.mosaic_tile_url) {
    spectralTileCache.set(tileKey, computed);
  }
  return computed;
}

async function computeLiveSpectralTile(
  lat: number,
  lon: number,
  indexName: string,
  scope: 'map' | 'zone' = 'map'
): Promise<LiveSpectralTileResult> {
  const indices = await loadSpectralIndices();
  const normalized = indexName.trim().toLowerCase();
  const target = indices.find((i) => i.short_name.toLowerCase() === normalized);

  const curatedKey = Object.keys(CURATED_FORMULAS).find(
    (k) => k.toLowerCase() === normalized
  );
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
      `Indice ${shortName} indisponible (${support.reason || 'bandes incompatibles'}). Aucun autre indice n'a été substitué.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  // ── Path A: Sentinel-1 RTC SAR Radar (VV / VH, z >= 8) ──────────────────────────────────────
  if (support.sensor === 'sentinel-1-rtc') {
    const s1Expr = translateFormulaToS1(shortName, rawFormula);
    if (!s1Expr) {
      const err = new Error(`Formule Radar SAR invalide pour ${shortName}.`) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    const style = styleForS1(domain, shortName, s1Expr);
    const [mosaicId, item] = await Promise.all([
      withTimeout(getOrCreateGlobalS1MosaicId(), 4000, null),
      scope === 'zone' ? withTimeout(findBestCollectionItem('sentinel-1-rtc', lat, lon), 5000, null) : Promise.resolve(null),
    ]);
    if (!mosaicId && !item) {
      const err = new Error(`Aucune scène Sentinel-1 SAR disponible pour ${shortName} sur cette zone.`) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    const mosaicParams = new URLSearchParams({
      collection: 'sentinel-1-rtc',
      expression: s1Expr,
      asset_as_band: 'true',
      rescale: style.rescale,
      colormap_name: style.colormap,
    });
    const mosaicTileUrl = mosaicId
      ? `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${mosaicId}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.webp?${mosaicParams.toString()}`
      : null;
    const itemUrl = item
      ? `${TILE_BASE_URL}?${new URLSearchParams({
          collection: 'sentinel-1-rtc',
          item: item.id,
          expression: s1Expr,
          asset_as_band: 'true',
          rescale: style.rescale,
          colormap_name: style.colormap,
        }).toString()}`
      : null;
    return {
      index: shortName,
      long_name: longName,
      domain,
      sensor: 'sentinel-1-rtc',
      min_zoom: 8,
      formula: rawFormula,
      s2_expression: s1Expr,
      used_s2_fallback: false,
      modis_approximated: false,
      scene_id: item?.id || 'S1-RTC-MOSAIC',
      scene_date: (item?.properties?.datetime ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10),
      cloud_cover_pct: 0,
      bbox: scope === 'zone' ? (item?.bbox ?? null) : null,
      tile_url: (scope === 'zone' && itemUrl) || mosaicTileUrl || itemUrl!,
      mosaic_tile_url: mosaicTileUrl,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      legend: {
        left: style.legend_left,
        mid: style.legend_mid,
        right: style.legend_right,
        meaning: style.legend_meaning,
        rescale: style.rescale,
        full_range: style.full_range,
        gradient: style.gradient,
      },
      source: 'Microsoft Planetary Computer · Sentinel-1 RTC SAR (VV/VH 10m)',
    };
  }

  // ── Path B: Landsat 8/9 Collection 2 L2 Thermal TIR + Optical (lwir11, z >= 8) ──────────────
  if (support.sensor === 'landsat-c2-l2') {
    const l8Expr = translateFormulaToLandsat(shortName, rawFormula);
    if (!l8Expr) {
      const err = new Error(`Formule thermique Landsat invalide pour ${shortName}.`) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    const style = styleForLandsat(domain, shortName, rawFormula);
    const [mosaicId, item] = await Promise.all([
      withTimeout(getOrCreateGlobalLandsatMosaicId(), 4000, null),
      scope === 'zone' ? withTimeout(findBestCollectionItem('landsat-c2-l2', lat, lon), 5000, null) : Promise.resolve(null),
    ]);
    if (!mosaicId && !item) {
      const err = new Error(`Aucune scène Landsat 8/9 thermique disponible pour ${shortName} sur cette zone.`) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    const mosaicParams = new URLSearchParams({
      collection: 'landsat-c2-l2',
      expression: l8Expr,
      asset_as_band: 'true',
      rescale: style.rescale,
      colormap_name: style.colormap,
    });
    const mosaicTileUrl = mosaicId
      ? `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${mosaicId}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.webp?${mosaicParams.toString()}`
      : null;
    const itemUrl = item
      ? `${TILE_BASE_URL}?${new URLSearchParams({
          collection: 'landsat-c2-l2',
          item: item.id,
          expression: l8Expr,
          asset_as_band: 'true',
          rescale: style.rescale,
          colormap_name: style.colormap,
        }).toString()}`
      : null;
    return {
      index: shortName,
      long_name: longName,
      domain,
      sensor: 'landsat-c2-l2',
      min_zoom: 8,
      formula: rawFormula,
      s2_expression: l8Expr,
      used_s2_fallback: false,
      modis_approximated: false,
      scene_id: item?.id || 'LANDSAT-C2L2-MOSAIC',
      scene_date: (item?.properties?.datetime ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10),
      cloud_cover_pct: item ? Math.round(Number(item.properties?.['eo:cloud_cover'] ?? 0) * 10) / 10 : 0,
      bbox: scope === 'zone' ? (item?.bbox ?? null) : null,
      tile_url: (scope === 'zone' && itemUrl) || mosaicTileUrl || itemUrl!,
      mosaic_tile_url: mosaicTileUrl,
      global_mid_tile_url: null,
      global_world_tile_url: null,
      legend: {
        left: style.legend_left,
        mid: style.legend_mid,
        right: style.legend_right,
        meaning: style.legend_meaning,
        rescale: style.rescale,
        full_range: style.full_range,
        gradient: style.gradient,
      },
      source: 'Microsoft Planetary Computer · Landsat 8/9 C2 L2 Thermique (30m)',
    };
  }

  // ── Path C: Sentinel-2 L2A Optical + RBF Kernels + Exact MODIS Tier ─────────────────────────
  const expression = translateFormulaToS2(shortName, rawFormula);
  if (!expression) {
    const err = new Error(
      `Indice ${shortName} non calculable sur Sentinel-2 L2A (${support.reason || 'bandes incompatibles'}). Aucun autre indice n'a été substitué.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const s2BoaExpression = applyS2BoaOffset(expression);
  const upperCode = shortName.toUpperCase();
  const isExactModis13Q1 = upperCode === 'NDVI' || upperCode === 'EVI';
  const directModisExpr =
    !isExactModis13Q1 && hasModisCompatibleBands(expression)
      ? translateS2ToModisExpression(expression)
      : null;
  const canUseDirectModis43A4 = Boolean(
    directModisExpr && directModisExpr.length <= TITILER_MAX_EXPR_LENGTH
  );

  // Register/fetch global mosaics first (0ms once warmed at boot); skip slow single-scene STAC search in 'map' mode
  const [mosaicId, modisMosaicId, modis13Q1Id] = await Promise.all([
    withTimeout(getOrCreateGlobalS2MosaicId(), 3500, null),
    canUseDirectModis43A4 ? withTimeout(getOrCreateGlobalModisMosaicId(), 3500, null) : Promise.resolve(null),
    isExactModis13Q1 ? withTimeout(getOrCreateModis13Q1MosaicId(), 3500, null) : Promise.resolve(null),
  ]);

  const item =
    scope === 'zone' || !mosaicId
      ? await withTimeout(findBestS2Item(lat, lon), scope === 'zone' ? 7500 : 2500, null)
      : null;

  const style = styleForDomain(domain, shortName, expression);

  if (!item && !mosaicId) {
    const err = new Error(
      `Impossible de calculer ${shortName} sur cette zone — aucune scène Sentinel-2 disponible (aucun autre indice substitué).`
    ) as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  const itemId = item ? item.id : null;
  const props = item?.properties ?? {};
  const sceneDt = (props.datetime ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10);
  const cloudCover = item ? Math.round(Number(props['eo:cloud_cover'] ?? 0.0) * 10) / 10 : 0;

  let mosaicTileUrl: string | null = null;
  if (mosaicId) {
    const mosaicParams = new URLSearchParams({
      collection: 'sentinel-2-l2a',
      expression: s2BoaExpression,
      asset_as_band: 'true',
      rescale: style.rescale,
      colormap_name: style.colormap,
    });
    mosaicTileUrl = `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${mosaicId}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.webp?${mosaicParams.toString()}`;
  }

  // Strictly authentic mid-zoom tier (z=5..8):
  // - NDVI -> MODIS 13Q1 250m NDVI
  // - EVI -> MODIS 13Q1 250m EVI
  // - Any other MODIS-band-compatible index -> its OWN EXACT formula on MODIS 43A4
  // - Red-Edge / Sentinel-2-exclusive indices -> null (NEVER substitute NDWI/NDVI/BSI/NBR!)
  let globalMidTileUrl: string | null = null;
  const modisApproximated = false;
  if (isExactModis13Q1 && modis13Q1Id) {
    globalMidTileUrl = buildModis13Q1TileUrl(
      modis13Q1Id,
      upperCode === 'EVI' ? '250m_16_days_EVI' : '250m_16_days_NDVI'
    );
  } else if (canUseDirectModis43A4 && directModisExpr && modisMosaicId) {
    const modisParams = new URLSearchParams({
      collection: 'modis-43A4-061',
      expression: directModisExpr,
      asset_as_band: 'true',
      rescale: style.rescale,
      colormap_name: style.colormap,
    });
    globalMidTileUrl = `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${modisMosaicId}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.webp?${modisParams.toString()}`;
  }

  const globalWorldTileUrl = globalWorldUrlForDomain(domain, shortName);

  let primaryTileUrl: string;
  if (scope === 'zone' && itemId) {
    const itemParams = new URLSearchParams({
      collection: 'sentinel-2-l2a',
      item: itemId,
      expression: s2BoaExpression,
      asset_as_band: 'true',
      rescale: style.rescale,
      colormap_name: style.colormap,
    });
    primaryTileUrl = `${TILE_BASE_URL}?${itemParams.toString()}`;
  } else if (mosaicTileUrl) {
    primaryTileUrl = mosaicTileUrl;
  } else if (itemId) {
    const itemParams = new URLSearchParams({
      collection: 'sentinel-2-l2a',
      item: itemId,
      expression: s2BoaExpression,
      asset_as_band: 'true',
      rescale: style.rescale,
      colormap_name: style.colormap,
    });
    primaryTileUrl = `${TILE_BASE_URL}?${itemParams.toString()}`;
  } else {
    const err = new Error(
      `Tuiles Sentinel-2 indisponibles pour ${shortName} sur cette zone.`
    ) as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  const minZoom = globalWorldTileUrl ? 2 : globalMidTileUrl ? 5 : 9;

  return {
    index: shortName,
    long_name: longName,
    domain,
    sensor: 'sentinel-2-l2a',
    min_zoom: minZoom,
    formula: rawFormula,
    s2_expression: expression,
    used_s2_fallback: false,
    modis_approximated: modisApproximated,
    scene_id: itemId || 'GLOBAL-MOSAIC',
    scene_date: sceneDt,
    cloud_cover_pct: cloudCover,
    bbox: scope === 'zone' ? (item?.bbox ?? null) : null,
    tile_url: primaryTileUrl,
    mosaic_tile_url: mosaicTileUrl,
    global_mid_tile_url: globalMidTileUrl,
    global_world_tile_url: globalWorldTileUrl,
    legend: {
      left: style.legend_left,
      mid: style.legend_mid,
      right: style.legend_right,
      meaning: style.legend_meaning,
      rescale: style.rescale,
      full_range: style.full_range,
      gradient: style.gradient,
    },
    source: 'Microsoft Planetary Computer · Sentinel-2 L2A (PB04) & MODIS Global',
  };
}

/**
 * Strictly validates a Planetary Computer TiTiler tile URL before server-side proxying.
 * Blocks non-HTTPS schemes, non-allowlisted hosts, embedded credentials, custom ports,
 * and path traversal outside `/api/data/v1/`.
 */
export function validatePcTileProxyUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.hostname.toLowerCase() !== 'planetarycomputer.microsoft.com') return null;
  if (parsed.port !== '' || parsed.username !== '' || parsed.password !== '') return null;
  if (!parsed.pathname.startsWith('/api/data/v1/')) return null;
  if (parsed.pathname.includes('..') || parsed.pathname.includes('\\')) return null;

  return parsed.toString();
}

