export interface AlphaEarthData {
  mode: 'live_gee' | 'live_nasa_gibs';
  project_id: string;
  dataset_id: string;
  years: number[];
  radius_m: number;
  mean_cosine_drift: number | null;
  p90_cosine_drift: number | null;
  tile_url: string | null;
  ndwi_tile_url: string | null;
  smap_soil_tile_url: string;
  ndvi_tile_url: string;
  ndvi_mid_tile_url?: string | null;
  lst_tile_url: string;
  status_message: string;
  gee_editor_script: string;
}

function getDefaultGeeProject(): string {
  return process.env.GEE_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'perceptive-robot-tdpgw';
}

function formatUtcDateDaysAgo(daysAgo: number): string {
  const dt = new Date(Date.now() - daysAgo * 86400 * 1000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildNasaGibsLayers() {
  const d5 = formatUtcDateDaysAgo(5);
  const d16 = formatUtcDateDaysAgo(16);
  return {
    smap_soil_tile_url:
      `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/` +
      `SMAP_L4_Analyzed_Root_Zone_Soil_Moisture/default/${d5}/` +
      `GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`,
    ndvi_tile_url:
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' +
      'MODIS_Aqua_L3_NDVI_Monthly/default/default/' +
      'GoogleMapsCompatible_Level7/{z}/{y}/{x}.png',
    ndvi_mid_tile_url: null as string | null,
    lst_tile_url:
      `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/` +
      `MODIS_Terra_L3_Land_Surface_Temp_8Day_Day/default/${d16}/` +
      `GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`,
  };
}

export function buildGeeEditorScript(
  lat: number,
  lon: number,
  yearStart = 2023,
  yearEnd = 2024,
  radiusM = 2000
): string {
  return `// AQUA-PULSE Background Engine — AlphaEarth 64D + Sentinel-2 NDWI
var point = ee.Geometry.Point([${lon.toFixed(5)}, ${lat.toFixed(5)}]);
var roi = point.buffer(${radiusM});
var embeddings = ee.ImageCollection('GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL');
var embY1 = embeddings.filterDate('${yearStart}-01-01', '${yearStart + 1}-01-01').filterBounds(roi).mosaic().clip(roi);
var embY2 = embeddings.filterDate('${yearEnd}-01-01', '${yearEnd + 1}-01-01').filterBounds(roi).mosaic().clip(roi);
var cosineDrift = ee.Image.constant(1).subtract(embY1.multiply(embY2).reduce(ee.Reducer.sum()));
Map.centerObject(point, 13);
Map.addLayer(cosineDrift, {min: 0.0, max: 0.35, palette: ['#0f172a', '#0284c7', '#10b981', '#f59e0b', '#ef4444']}, 'AlphaEarth 64D Drift');
`;
}

export function analyzeAlphaEarthGee(
  lat: number,
  lon: number,
  yearStart = 2023,
  yearEnd = 2024,
  radiusM = 2000
): AlphaEarthData {
  const script = buildGeeEditorScript(lat, lon, yearStart, yearEnd, radiusM);
  return {
    mode: 'live_nasa_gibs',
    project_id: getDefaultGeeProject(),
    dataset_id: 'NASA GIBS (SMAP L4 + MODIS Aqua NDVI Mensuel + MODIS LST 8-Day) & Planetary MODIS 13Q1',
    years: [yearStart, yearEnd],
    radius_m: radiusM,
    mean_cosine_drift: null,
    p90_cosine_drift: null,
    tile_url: null,
    ndwi_tile_url: null,
    ...buildNasaGibsLayers(),
    status_message: 'Couches satellitaires NASA GIBS actives en direct (aucune connexion requise).',
    gee_editor_script: script,
  };
}
