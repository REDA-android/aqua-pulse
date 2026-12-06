import { classifyGeeDatasetSupport } from './geeSupport.ts';
import { classifyS2Support, type SpectralSensor } from './spectralFormula.ts';

const SPECTRAL_INDICES_URL =
  'https://raw.githubusercontent.com/awesome-spectral-indices/awesome-spectral-indices/main/output/spectral-indices-dict.json';
const GEE_DATASETS_URL =
  'https://raw.githubusercontent.com/samapriya/awesome-gee-community-datasets/master/community_datasets.json';

export interface SpectralIndexItem {
  short_name: string;
  long_name: string;
  formula: string;
  bands: string[];
  application_domain: string;
  platforms: string[];
  reference: string;
  s2_computable: boolean;
  sensor?: SpectralSensor;
  s2_reason?: string;
}

export type GeeDatasetCategory =
  | 'optical-sar'
  | 'water-soil'
  | 'climate-relief'
  | 'landcover';

export interface GeeDatasetItem {
  id: string;
  title: string;
  type: string;
  provider: string;
  tags: string[];
  categories?: GeeDatasetCategory[];
  docs: string;
  sample_code: string;
  start_date: string;
  end_date: string;
  executable: boolean;
  execution_engine?: string;
  unavailable_reason?: string;
}

const CATEGORY_PATTERNS: Record<GeeDatasetCategory, RegExp> = {
  'optical-sar':
    /\b(?:optical-sar|optical|sentinel-?[12]|landsat|sar|radar|backscatter|modis|reflectance|rgb|imagery|lidar|hyperspectral|alos|palsar|viirs|aster|naip|planet)\b/i,
  'water-soil':
    /\b(?:water-soil|water|hydro(?:logy|graphy|logic)?|river|rivers|lake|lakes|wetland|wetlands|flood|floods|soil|moisture|smap|gpm|imerg|precip(?:itation)?|rain|drought|aquifer|groundwater|watershed|basin|ocean|sea|bathymetry|surface_water|nhd|glacier)\b/i,
  'climate-relief':
    /\b(?:climate-relief|climate|temp(?:erature)?|lst|thermal|weather|wind|solar|radiation|precipitation|snow|ndsi|dem|elevation|terrain|slope|aspect|relief|topograph(?:y|ic)|srtm|nasadem|dsm|dtm|chm|canopy|height|carbon|emission|air\s?quality|aerosol|ozone|methane|fire|burn(?:ed)?)\b/i,
  landcover:
    /\b(?:landcover|land\s?cover|land\s?use|lulc|worldcover|dynamicworld|forest|tree|trees|vegetation|ndvi|crop|crops|agricult(?:ure|ural)|urban|built|settlement|building|buildings|impervious|grassland|mangrove|ecoregion|biome|mapbiomas)\b/i,
};

export function classifyGeeDatasetCategories(input: {
  id: string;
  title: string;
  provider: string;
  tags: string[];
}): GeeDatasetCategory[] {
  const haystack = `${input.id} ${input.title} ${input.provider} ${input.tags.join(' ')}`;
  const categories: GeeDatasetCategory[] = [];
  for (const [cat, re] of Object.entries(CATEGORY_PATTERNS) as Array<
    [GeeDatasetCategory, RegExp]
  >) {
    if (re.test(haystack)) {
      categories.push(cat);
    }
  }
  return categories;
}

let indicesCache: SpectralIndexItem[] | null = null;
let indicesPromise: Promise<SpectralIndexItem[]> | null = null;
let datasetsCache: GeeDatasetItem[] | null = null;
let datasetsPromise: Promise<GeeDatasetItem[]> | null = null;

export async function loadSpectralIndices(): Promise<SpectralIndexItem[]> {
  if (indicesCache !== null) return indicesCache;
  if (indicesPromise !== null) return indicesPromise;

  indicesPromise = (async () => {
    const resp = await fetch(SPECTRAL_INDICES_URL, { signal: AbortSignal.timeout(20000) });
    if (!resp.ok) {
      throw new Error(`Spectral indices fetch HTTP ${resp.status}`);
    }
    const raw = (await resp.json()) as Record<string, unknown>;
    const indicesMap = (raw.SpectralIndices ?? raw) as Record<string, Record<string, unknown>>;

    const items: SpectralIndexItem[] = [];
    for (const [shortName, meta] of Object.entries(indicesMap)) {
      if (!meta || typeof meta !== 'object') continue;
      const formula = String(meta.formula ?? '');
      const support = classifyS2Support(shortName, formula);
      items.push({
        short_name: shortName,
        long_name: String(meta.long_name ?? shortName),
        formula,
        bands: Array.isArray(meta.bands) ? meta.bands.map(String) : [],
        application_domain: String(meta.application_domain ?? 'other'),
        platforms: Array.isArray(meta.platforms) ? meta.platforms.map(String) : [],
        reference: String(meta.reference ?? ''),
        s2_computable: support.computable,
        ...(support.sensor ? { sensor: support.sensor } : {}),
        ...(support.reason ? { s2_reason: support.reason } : {}),
      });
    }

    items.sort((a, b) => a.short_name.localeCompare(b.short_name));
    indicesCache = items;
    return items;
  })().finally(() => {
    indicesPromise = null;
  });

  return indicesPromise;
}

/**
 * Authentic 1-to-1 live executable GEE catalog datasets backed directly by
 * Microsoft Planetary Computer STAC/TiTiler or NASA GIBS WMTS.
 * Every entry references its OWN exact GEE asset ID and renders its exact native product
 * (zero fake portals, zero NDVI/NDWI substitution).
 */
export const FLAGSHIP_GEE_DATASETS: GeeDatasetItem[] = [
  {
    id: 'COPERNICUS/S2_SR_HARMONIZED',
    title: 'Copernicus Sentinel-2 L2A Surface Reflectance (10m RGB)',
    type: 'image_collection',
    provider: 'Copernicus / ESA · Planetary Computer',
    tags: ['executable', 'optical-sar', 'sentinel-2', 'copernicus', 'rgb', '10m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED',
    sample_code: `var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 20));\nMap.addLayer(s2.median().select(['B4', 'B3', 'B2']), {min: 0, max: 3000}, 'Sentinel-2 L2A RGB 10m');`,
    start_date: '2017-03-28',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'Sentinel-2 L2A RGB 10m',
  },
  {
    id: 'LANDSAT/LC09/C02/T1_L2',
    title: 'USGS Landsat 9 Collection 2 Level-2 Surface Reflectance (30m RGB)',
    type: 'image_collection',
    provider: 'USGS / NASA · Planetary Computer',
    tags: ['executable', 'optical-sar', 'landsat', 'usgs', 'rgb', '30m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/LANDSAT_LC09_C02_T1_L2',
    sample_code: `var l9 = ee.ImageCollection('LANDSAT/LC09/C02/T1_L2').filter(ee.Filter.lt('CLOUD_COVER', 25));\nMap.addLayer(l9.median().select(['SR_B4', 'SR_B3', 'SR_B2']), {min: 0, max: 0.3}, 'Landsat 9 C2 L2 RGB 30m');`,
    start_date: '2021-10-31',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'Landsat 8/9 C2 L2 RGB 30m',
  },
  {
    id: 'COPERNICUS/S1_GRD',
    title: 'Copernicus Sentinel-1 SAR GRD Radar (VV/VH 10m)',
    type: 'image_collection',
    provider: 'Copernicus / ESA · Planetary Computer',
    tags: ['executable', 'optical-sar', 'sentinel-1', 'sar', 'radar', '10m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S1_GRD',
    sample_code: `var s1 = ee.ImageCollection('COPERNICUS/S1_GRD').select('VV');\nMap.addLayer(s1.mean(), {min: 0, max: 0.35}, 'Sentinel-1 SAR VV 10m');`,
    start_date: '2014-10-03',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'Sentinel-1 SAR RTC 10m',
  },
  {
    id: 'MODIS/061/MOD13Q1',
    title: 'MODIS Terra Vegetation Indices 16-Day Global (250m NDVI)',
    type: 'image_collection',
    provider: 'NASA LP DAAC · Planetary Computer',
    tags: ['executable', 'optical-sar', 'modis', 'ndvi', 'vegetation', '250m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/MODIS_061_MOD13Q1',
    sample_code: `var modis = ee.ImageCollection('MODIS/061/MOD13Q1').select('NDVI');\nMap.addLayer(modis.mean(), {min: -0.1, max: 0.85}, 'MODIS Terra NDVI 250m');`,
    start_date: '2000-02-18',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'MODIS 13Q1 NDVI 250m',
  },
  {
    id: 'MODIS/061/MCD43A4',
    title: 'MODIS Nadir BRDF Surface Reflectance (500m RGB)',
    type: 'image_collection',
    provider: 'NASA LP DAAC · Planetary Computer',
    tags: ['executable', 'optical-sar', 'modis', 'rgb', 'reflectance', '500m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/MODIS_061_MCD43A4',
    sample_code: `var mcd = ee.ImageCollection('MODIS/061/MCD43A4').select(['Nadir_Reflectance_Band1', 'Nadir_Reflectance_Band4', 'Nadir_Reflectance_Band3']);\nMap.addLayer(mcd.median(), {min: 0, max: 3500}, 'MODIS MCD43A4 RGB 500m');`,
    start_date: '2000-02-24',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'MODIS 43A4 RGB 500m',
  },
  {
    id: 'JRC/GSW1_4/GlobalSurfaceWater',
    title: 'JRC Global Surface Water Occurrence (30m, 1984–2021)',
    type: 'image',
    provider: 'European Commission JRC · Planetary Computer',
    tags: ['executable', 'water-soil', 'jrc', 'surface_water', 'dams', '30m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/JRC_GSW1_4_GlobalSurfaceWater',
    sample_code: `var gsw = ee.Image('JRC/GSW1_4/GlobalSurfaceWater');\nMap.addLayer(gsw.select('occurrence'), {min: 0, max: 100}, 'JRC Surface Water 30m');`,
    start_date: '1984-03-16',
    end_date: '2021-12-31',
    executable: true,
    execution_engine: 'JRC Surface Water 30m',
  },
  {
    id: 'NASA/SMAP/SPL4SMGP/007',
    title: 'NASA SMAP L4 Root-Zone & Surface Soil Moisture (9km)',
    type: 'image_collection',
    provider: 'NASA NSIDC · GIBS',
    tags: ['executable', 'water-soil', 'smap', 'soil_moisture', 'nasa', '9km'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/NASA_SMAP_SPL4SMGP_007',
    sample_code: `var smap = ee.ImageCollection('NASA/SMAP/SPL4SMGP/007');\nMap.addLayer(smap.mean(), {min: 0, max: 100}, 'NASA SMAP L4 Humidité Sol');`,
    start_date: '2015-03-31',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'NASA SMAP L4 9km',
  },
  {
    id: 'NASA/GPM_L3/IMERG_V07',
    title: 'NASA GPM IMERG V07 Global Precipitation Rate',
    type: 'image_collection',
    provider: 'NASA GES DISC · GIBS',
    tags: ['executable', 'water-soil', 'climate-relief', 'gpm', 'imerg', 'precipitation'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/NASA_GPM_L3_IMERG_V07',
    sample_code: `var imerg = ee.ImageCollection('NASA/GPM_L3/IMERG_V07');\nMap.addLayer(imerg.mean(), {min: 0, max: 50}, 'NASA GPM IMERG Précipitations');`,
    start_date: '2000-06-01',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'NASA GPM IMERG Pluie',
  },
  {
    id: 'MODIS/061/MOD11A2',
    title: 'MODIS Terra Land Surface Temperature 8-Day (1km LST)',
    type: 'image_collection',
    provider: 'NASA LP DAAC · GIBS',
    tags: ['executable', 'climate-relief', 'lst', 'thermal', 'modis', '1km'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/MODIS_061_MOD11A2',
    sample_code: `var lst = ee.ImageCollection('MODIS/061/MOD11A2').select('LST_Day_1km');\nMap.addLayer(lst.mean(), {min: 0, max: 45}, 'MODIS Terra LST 1km');`,
    start_date: '2000-02-18',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'MODIS Terra LST 1km',
  },
  {
    id: 'MODIS/061/MOD10A1',
    title: 'MODIS Terra Snow Cover Daily Global (500m NDSI)',
    type: 'image_collection',
    provider: 'NASA NSIDC · GIBS',
    tags: ['executable', 'climate-relief', 'snow', 'ndsi', 'modis', '500m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/MODIS_061_MOD10A1',
    sample_code: `var snow = ee.ImageCollection('MODIS/061/MOD10A1').select('NDSI_Snow_Cover');\nMap.addLayer(snow.mean(), {min: 0, max: 100}, 'MODIS Terra Neige NDSI 500m');`,
    start_date: '2000-02-24',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'MODIS Neige NDSI 500m',
  },
  {
    id: 'COPERNICUS/DEM/GLO30',
    title: 'Copernicus DEM GLO-30 Global Elevation (30m · Relief 3D)',
    type: 'image_collection',
    provider: 'Copernicus / ESA · Planetary Computer',
    tags: ['executable', 'climate-relief', 'dem', 'elevation', '3d-globe', '30m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_DEM_GLO30',
    sample_code: `var dem = ee.ImageCollection('COPERNICUS/DEM/GLO30').select('DEM');\nMap.addLayer(dem.mosaic(), {min: -50, max: 2500}, 'Copernicus DEM GLO-30 30m');`,
    start_date: '2021-01-01',
    end_date: '2024-01-01',
    executable: true,
    execution_engine: 'Copernicus DEM GLO-30 30m',
  },
  {
    id: 'NASA/NASADEM_HGT/001',
    title: 'NASA NASADEM / SRTM Global Elevation (30m · Relief 3D)',
    type: 'image',
    provider: 'NASA / USGS · Planetary Computer',
    tags: ['executable', 'climate-relief', 'nasadem', 'srtm', '3d-globe', '30m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/NASA_NASADEM_HGT_001',
    sample_code: `var nasadem = ee.Image('NASA/NASADEM_HGT/001').select('elevation');\nMap.addLayer(nasadem, {min: -50, max: 2500}, 'NASA NASADEM / SRTM 30m');`,
    start_date: '2000-02-11',
    end_date: '2000-02-22',
    executable: true,
    execution_engine: 'NASA NASADEM / SRTM 30m',
  },
  {
    id: 'ESA/WorldCover/v200',
    title: 'ESA WorldCover 10m Global Land Cover (11 Classes)',
    type: 'image_collection',
    provider: 'ESA / Copernicus · Planetary Computer',
    tags: ['executable', 'landcover', 'worldcover', 'esa', '10m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/ESA_WorldCover_v200',
    sample_code: `var wc = ee.ImageCollection('ESA/WorldCover/v200').first();\nMap.addLayer(wc, {min: 10, max: 100}, 'ESA WorldCover 10m');`,
    start_date: '2021-01-01',
    end_date: '2022-01-01',
    executable: true,
    execution_engine: 'ESA WorldCover 10m',
  },
  {
    id: 'GOOGLE/DYNAMICWORLD/V1',
    title: 'Dynamic World / Sentinel-2 Global Land Use (10m LULC)',
    type: 'image_collection',
    provider: 'Google / WRI · Impact Observatory LULC',
    tags: ['executable', 'landcover', 'dynamicworld', 'lulc', '10m'],
    docs: 'https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_DYNAMICWORLD_V1',
    sample_code: `var dw = ee.ImageCollection('GOOGLE/DYNAMICWORLD/V1');\nMap.addLayer(dw.mode(), {min: 1, max: 9}, 'Dynamic World LULC 10m');`,
    start_date: '2015-06-27',
    end_date: '2026-12-01',
    executable: true,
    execution_engine: 'LULC Sentinel-2 10m',
  },
];

export async function loadGeeDatasets(): Promise<GeeDatasetItem[]> {
  if (datasetsCache !== null) return datasetsCache;
  if (datasetsPromise !== null) return datasetsPromise;

  datasetsPromise = (async () => {
    const resp = await fetch(GEE_DATASETS_URL, { signal: AbortSignal.timeout(25000) });
    if (!resp.ok) {
      throw new Error(`GEE datasets fetch HTTP ${resp.status}`);
    }
    const rawList = (await resp.json()) as Record<string, unknown>[];

    const seenIds = new Set(FLAGSHIP_GEE_DATASETS.map((d) => d.id.toLowerCase()));
    const items: GeeDatasetItem[] = FLAGSHIP_GEE_DATASETS.map((item) => ({
      ...item,
      categories: classifyGeeDatasetCategories(item),
    }));
    for (const d of rawList) {
      if (!d || typeof d !== 'object') continue;
      const id = String(d.id ?? '');
      if (seenIds.has(id.toLowerCase())) continue;
      seenIds.add(id.toLowerCase());
      const type = String(d.type ?? 'image_collection');
      const tagsRaw = d.tags;
      let tags: string[] = [];
      if (typeof tagsRaw === 'string') {
        tags = tagsRaw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
      } else if (Array.isArray(tagsRaw)) {
        tags = tagsRaw.map((t) => String(t).trim()).filter(Boolean);
      }

      const support = classifyGeeDatasetSupport(id, type);
      const title = String(d.title ?? (id || 'Dataset'));
      const provider = String(d.provider ?? '');
      const categories = classifyGeeDatasetCategories({ id, title, provider, tags });
      items.push({
        id,
        title,
        type,
        provider,
        tags: tags.slice(0, 6),
        categories,
        docs: String(d.docs ?? ''),
        sample_code: String(d.sample_code ?? ''),
        start_date: String(d.start_date ?? ''),
        end_date: String(d.end_date ?? ''),
        executable: support.executable,
        ...(support.engineLabel ? { execution_engine: support.engineLabel } : {}),
        ...(support.reason ? { unavailable_reason: support.reason } : {}),
      });
    }

    datasetsCache = items;
    return items;
  })().finally(() => {
    datasetsPromise = null;
  });

  return datasetsPromise;
}

export function warmCatalogCache(): void {
  void loadSpectralIndices().catch(() => {});
  void loadGeeDatasets().catch(() => {});
}

export async function querySpectralIndices(
  q = '',
  domain = 'all',
  limit = 30,
  offset = 0,
  computableOnly = false
) {
  const allItems = await loadSpectralIndices();
  const ql = q.trim().toLowerCase();
  const dom = domain.trim().toLowerCase();

  const filtered = allItems.filter((item) => {
    if (computableOnly && !item.s2_computable) {
      return false;
    }
    if (dom && dom !== 'all' && item.application_domain.toLowerCase() !== dom) {
      return false;
    }
    if (ql) {
      const hay = `${item.short_name} ${item.long_name} ${item.formula} ${item.application_domain}`.toLowerCase();
      if (!hay.includes(ql)) return false;
    }
    return true;
  });

  const domainPool = computableOnly ? allItems.filter((i) => i.s2_computable) : allItems;
  const domains = Array.from(new Set(domainPool.map((i) => i.application_domain))).sort();
  return {
    total_catalog: allItems.length,
    total_computable: allItems.filter((i) => i.s2_computable).length,
    total_matched: filtered.length,
    domains,
    items: filtered.slice(offset, offset + limit),
  };
}

export async function queryGeeDatasets(
  q = '',
  limit = 24,
  offset = 0,
  category = 'all'
) {
  const allItems = await loadGeeDatasets();
  const ql = q.trim().toLowerCase();
  const cat = category.trim().toLowerCase();

  const filtered = allItems.filter((item) => {
    if (cat === 'executable') {
      if (!item.executable) return false;
    } else if (cat && cat !== 'all') {
      const hasSemanticCategory = item.categories?.some((c) => c === cat) ?? false;
      const hasExactTag = item.tags.some((t) => t.toLowerCase() === cat);
      if (!hasSemanticCategory && !hasExactTag) return false;
    }
    if (ql) {
      const hay = `${item.title} ${item.id} ${item.provider} ${item.tags.join(' ')} ${item.execution_engine ?? ''}`.toLowerCase();
      if (!hay.includes(ql)) return false;
    }
    return true;
  });

  // Keep live Open-Cloud executable datasets first within every category & search result
  filtered.sort((a, b) => Number(Boolean(b.executable)) - Number(Boolean(a.executable)));

  return {
    total_catalog: allItems.length,
    total_executable: allItems.filter((i) => i.executable).length,
    total_matched: filtered.length,
    items: filtered.slice(offset, offset + limit),
  };
}

export async function getCatalogStats() {
  const [indices, datasets] = await Promise.all([loadSpectralIndices(), loadGeeDatasets()]);
  const waterCount = indices.filter((i) => i.application_domain.toLowerCase() === 'water').length;
  const computableCount = indices.filter((i) => i.s2_computable).length;
  const executableCount = datasets.filter((d) => d.executable).length;
  return {
    spectral_indices_total: indices.length,
    spectral_indices_computable: computableCount,
    water_indices_total: waterCount,
    gee_datasets_total: datasets.length,
    gee_datasets_executable: executableCount,
  };
}
