export type GeeInferredMode =
  | 's2_rgb'
  | 'landsat_rgb'
  | 'modis_rgb'
  | 'modis_ndvi'
  | 'modis_evi'
  | 'modis_snow'
  | 'imerg_precip'
  | 'nasadem'
  | 'spectral'
  | 'smap'
  | 'lst'
  | 'dem'
  | 'jrc_water'
  | 'worldcover'
  | 'dynamic_world'
  | 'sar'
  | 'unsupported';

export interface GeeDatasetSupport {
  executable: boolean;
  mode: GeeInferredMode;
  engineLabel?: string;
  reason?: string;
}

/**
 * Strictly classifies whether a Google Earth Engine asset ID has a genuine 1-to-1
 * live raster engine (Microsoft Planetary Computer STAC or NASA GIBS WMTS).
 * NEVER maps unrelated datasets to Sentinel-2 NDVI/NDWI/NDBI/NDMI or other sensors.
 */
export function classifyGeeDatasetSupport(
  datasetId: string,
  type = ''
): GeeDatasetSupport {
  const id = (datasetId || '').trim();
  const dsUpper = id.toUpperCase();
  const typeUpper = (type || '').trim().toUpperCase();

  if (typeUpper === 'TABLE' || typeUpper === 'FEATURE_COLLECTION') {
    return {
      executable: false,
      mode: 'unsupported',
      reason:
        "Table vectorielle GEE (FeatureCollection) : requiert Google Earth Engine Cloud. Aucun raster de substitution n'est appliqué.",
    };
  }

  if (
    dsUpper === 'COPERNICUS/S2_SR_HARMONIZED' ||
    dsUpper === 'COPERNICUS/S2_SR' ||
    dsUpper === 'COPERNICUS/S2' ||
    dsUpper === 'COPERNICUS/S2_HARMONIZED'
  ) {
    return {
      executable: true,
      mode: 's2_rgb',
      engineLabel: 'Sentinel-2 L2A RGB 10m',
    };
  }

  if (
    /^LANDSAT\/LC0[89]\/C02\/T[12]_L2$/.test(dsUpper) ||
    /^LANDSAT\/LC0[89]\/C02\/T1_TOA$/.test(dsUpper)
  ) {
    return {
      executable: true,
      mode: 'landsat_rgb',
      engineLabel: 'Landsat 8/9 C2 L2 RGB 30m',
    };
  }

  if (dsUpper === 'COPERNICUS/S1_GRD' || dsUpper.startsWith('COPERNICUS/S1_GRD/')) {
    return {
      executable: true,
      mode: 'sar',
      engineLabel: 'Sentinel-1 SAR RTC 10m',
    };
  }

  if (dsUpper === 'COPERNICUS/DEM/GLO30' || dsUpper === 'COPERNICUS/DEM/GLO30_DGED') {
    return {
      executable: true,
      mode: 'dem',
      engineLabel: 'Copernicus DEM GLO-30 30m',
    };
  }

  if (
    dsUpper === 'NASA/NASADEM_HGT/001' ||
    dsUpper === 'USGS/SRTMGL1_003' ||
    dsUpper === 'CGIAR/SRTM90_V4'
  ) {
    return {
      executable: true,
      mode: 'nasadem',
      engineLabel: 'NASA NASADEM / SRTM 30m',
    };
  }

  if (dsUpper.startsWith('ESA/WORLDCOVER/')) {
    return {
      executable: true,
      mode: 'worldcover',
      engineLabel: 'ESA WorldCover 10m',
    };
  }

  if (dsUpper.startsWith('JRC/GSW1_') || dsUpper === 'JRC/GSW') {
    return {
      executable: true,
      mode: 'jrc_water',
      engineLabel: 'JRC Surface Water 30m',
    };
  }

  if (
    dsUpper === 'GOOGLE/DYNAMICWORLD/V1' ||
    dsUpper === 'IO/LULC/ANNUAL_V02' ||
    dsUpper === 'PROJECTS/SAT-IO/OPEN-DATASETS/LANDCOVER/ESRI_GLOBAL-LULC_10M' ||
    dsUpper === 'PROJECTS/SAT-IO/OPEN-DATASETS/LANDCOVER/ESRI_GLOBAL-LULC_10M_TS'
  ) {
    return {
      executable: true,
      mode: 'dynamic_world',
      engineLabel: 'LULC Sentinel-2 10m',
    };
  }

  if (/^MODIS\/0(?:61|06)\/M[OY]D13Q1$/.test(dsUpper)) {
    return {
      executable: true,
      mode: 'modis_ndvi',
      engineLabel: 'MODIS 13Q1 NDVI/EVI 250m',
    };
  }

  if (/^MODIS\/0(?:61|06)\/M[OY]D11A[12]$/.test(dsUpper)) {
    return {
      executable: true,
      mode: 'lst',
      engineLabel: 'MODIS Terra LST 1km',
    };
  }

  if (/^MODIS\/0(?:61|06)\/M[OY]D10A1$/.test(dsUpper)) {
    return {
      executable: true,
      mode: 'modis_snow',
      engineLabel: 'MODIS Neige NDSI 500m',
    };
  }

  if (/^MODIS\/0(?:61|06)\/(?:MCD43A4|M[OY]D09A1|M[OY]D09GA)$/.test(dsUpper)) {
    return {
      executable: true,
      mode: 'modis_rgb',
      engineLabel: 'MODIS Réflectance 500m RGB',
    };
  }

  if (dsUpper.startsWith('NASA/SMAP/') || dsUpper.startsWith('NASA_USDA/HSL/SMAP')) {
    return {
      executable: true,
      mode: 'smap',
      engineLabel: 'NASA SMAP L4 9km',
    };
  }

  if (dsUpper.startsWith('NASA/GPM_L3/IMERG')) {
    return {
      executable: true,
      mode: 'imerg_precip',
      engineLabel: 'NASA GPM IMERG Pluie',
    };
  }

  return {
    executable: false,
    mode: 'unsupported',
    reason:
      "Dataset GEE externe (requiert Google Earth Engine Cloud). Aucun indice ni capteur de substitution n'est appliqué.",
  };
}
