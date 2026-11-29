export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export interface RiskFactor {
  name: string;
  value: string;
  contribution: number;
  max: number;
}

export interface HydricRisk {
  score: number;
  level: RiskLevel;
  label: string;
  factors: RiskFactor[];
}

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

export interface WeatherDay {
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
  precip_mm: number;
  et0_mm: number;
  water_balance_mm: number;
  wind_max_kmh: number | null;
}

export interface WeatherNextData {
  source: string;
  timezone: string;
  elevation_m: number | null;
  summary: {
    total_precip_7d_mm: number;
    total_et0_7d_mm: number;
    net_water_balance_7d_mm: number;
    max_temp_7d_c: number | null;
    max_wind_7d_kmh: number | null;
    mean_soil_moisture_top_m3: number | null;
    mean_relative_humidity_pct: number | null;
  };
  series: WeatherDay[];
}

export interface AlphaEarthData {
  mode: 'live_gee' | 'live_nasa_gibs';
  project_id?: string;
  dataset_id: string;
  years: number[];
  radius_m: number;
  mean_cosine_drift: number | null;
  p90_cosine_drift: number | null;
  tile_url: string | null;
  ndwi_tile_url: string | null;
  smap_soil_tile_url: string;
  ndvi_tile_url: string;
  lst_tile_url: string;
  status_message: string;
  gee_editor_script: string;
}

export interface GemmaAdvisorData {
  engine: string;
  mode: 'cloud_gemma' | 'deterministic_ready' | 'deterministic_fallback';
  error?: string;
  brief: string;
}

export interface AnalysisResponse {
  location: {
    name: string;
    latitude: number;
    longitude: number;
    radius_m: number;
    spectral_index?: string;
    threshold?: number;
  };
  risk: HydricRisk;
  nasa_power: NasaPowerData;
  weathernext: WeatherNextData;
  alphaearth_gee: AlphaEarthData;
  gemma_advisor: GemmaAdvisorData;
}

export interface GeocodeResult {
  name: string;
  latitude: number;
  longitude: number;
}

export interface SpectralIndexItem {
  short_name: string;
  long_name: string;
  formula: string;
  bands: string[];
  application_domain: string;
  platforms: string[];
  reference: string;
}

export interface LiveSpectralTile {
  index: string;
  long_name: string;
  domain: string;
  formula: string;
  s2_expression: string;
  used_s2_fallback: boolean;
  scene_id: string;
  scene_date: string;
  cloud_cover_pct: number;
  bbox?: [number, number, number, number] | null;
  tile_url: string;
  legend: {
    left: string;
    right: string;
    gradient: string;
  };
  source: string;
}

export interface GeeDatasetItem {
  id: string;
  title: string;
  type: string;
  provider: string;
  tags: string[];
  docs: string;
  sample_code: string;
  start_date: string;
  end_date: string;
}

export interface CatalogStats {
  spectral_indices_total: number;
  water_indices_total: number;
  gee_datasets_total: number;
}

export type AssistantMode = 'standard' | 'fast' | 'search' | 'maps';

export interface GroundingSource {
  type: 'web' | 'maps';
  title: string;
  uri: string;
  snippet?: string;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  text: string;
  mode: AssistantMode;
  model?: string;
  sources?: GroundingSource[];
  searchQueries?: string[];
  createdAt: number;
}

export interface SavedAnalysisDoc {
  id: string;
  ownerId: string;
  placeName: string;
  latitude: number;
  longitude: number;
  riskScore: number;
  riskLevel: RiskLevel;
  riskLabel: string;
  spectralIndex: string;
  notes?: string;
  updatedAtMs: number;
}

export type StudioTab = 'telemetry' | 'satellite' | 'catalog' | 'assistant';
export type BasemapId = 'sentinel2' | 'esri' | 'dark' | 'osm' | 'google';
export type MapOverlayMode = 'spectral' | 'smap' | 'ndvi' | 'lst' | 'none';
