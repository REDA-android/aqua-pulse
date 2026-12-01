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

export type WeatherAlertSeverity = 'critical' | 'high' | 'moderate' | 'info';

export interface WeatherAlert {
  id: string;
  severity: WeatherAlertSeverity;
  category: 'storm' | 'flood' | 'wind' | 'heat' | 'frost' | 'drought' | 'uv';
  title: string;
  description: string;
  metric: string;
  date?: string;
}

export interface WeatherCurrent {
  observed_at: string;
  temperature_c: number | null;
  apparent_temp_c: number | null;
  relative_humidity_pct: number | null;
  precipitation_mm: number | null;
  wind_speed_kmh: number | null;
  wind_gusts_kmh: number | null;
  weather_code: number | null;
  weather_label: string;
}

export interface WeatherDay {
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
  precip_mm: number;
  et0_mm: number;
  water_balance_mm: number;
  wind_max_kmh: number | null;
  wind_gusts_max_kmh?: number | null;
  uv_index_max?: number | null;
  weather_code?: number | null;
}

export interface WeatherNextData {
  source: string;
  timezone: string;
  elevation_m: number | null;
  current?: WeatherCurrent;
  alerts?: WeatherAlert[];
  summary: {
    total_precip_7d_mm: number;
    total_et0_7d_mm: number;
    net_water_balance_7d_mm: number;
    max_temp_7d_c: number | null;
    max_wind_7d_kmh: number | null;
    max_gust_7d_kmh?: number | null;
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

export interface SoilGridsSummary {
  status: 'live' | 'unavailable';
  source: string;
  depth_label: string;
  ph_h2o: number | null;
  clay_pct: number | null;
  sand_pct: number | null;
  silt_pct: number | null;
  organic_carbon_g_kg: number | null;
  nitrogen_g_kg: number | null;
  subsoil_ph_h2o: number | null;
  texture_class: string | null;
  note?: string;
}

export interface SeismicEventItem {
  id: string;
  magnitude: number;
  place: string;
  date: string;
  depth_km: number | null;
  distance_km: number;
  url: string | null;
}

export interface UsgsSeismicSummary {
  status: 'live' | 'unavailable';
  source: string;
  radius_km: number;
  window_days: number;
  event_count: number;
  max_magnitude: number | null;
  events: SeismicEventItem[];
  note?: string;
}

export interface GbifSpeciesItem {
  scientific_name: string;
  kingdom: string;
  family: string | null;
  year: number | null;
  occurrence_url: string;
}

export interface GbifBiodiversitySummary {
  status: 'live' | 'unavailable';
  source: string;
  total_occurrences: number;
  distinct_species_sampled: number;
  kingdom_counts: {
    plantae: number;
    animalia: number;
    fungi: number;
    other: number;
  };
  top_species: GbifSpeciesItem[];
  note?: string;
}

export interface CopernicusSceneItem {
  mission: 'Sentinel-2' | 'Sentinel-1';
  mode: 'Optique' | 'Radar SAR';
  id: string;
  date: string;
  cloud_cover_pct: number | null;
  platform: string | null;
}

export interface CopernicusEsaSummary {
  status: 'live' | 'unavailable';
  source: string;
  latest_optical: CopernicusSceneItem | null;
  latest_radar: CopernicusSceneItem | null;
  recent_count: number;
  note?: string;
}

export interface OpenMeteoSoilDepths {
  status: 'live' | 'unavailable';
  source: string;
  temp_0cm_c: number | null;
  temp_18cm_c: number | null;
  moisture_0_1cm: number | null;
  moisture_9_27cm: number | null;
  moisture_27_81cm: number | null;
}

export interface EarthScienceProfile {
  coordinates: {
    latitude: number;
    longitude: number;
  };
  fetched_at: string;
  soilgrids: SoilGridsSummary;
  soil_depths?: OpenMeteoSoilDepths;
  usgs_seismic: UsgsSeismicSummary;
  gbif_biodiversity: GbifBiodiversitySummary;
  copernicus_esa: CopernicusEsaSummary;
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
  earth_science?: EarthScienceProfile | null;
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
  mosaic_tile_url?: string | null;
  global_mid_tile_url?: string | null;
  global_world_tile_url?: string | null;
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
export type MapOverlayMode = 'spectral' | 'soil_heatmap' | 'gee' | 'smap' | 'ndvi' | 'lst' | 'none';
export type SoilMoistureParam = 'GWETTOP' | 'GWETROOT';

export interface GeeExecutionResult {
  ok: boolean;
  layer_name: string;
  dataset_id: string;
  center: { lat: number; lon: number };
  zoom: number;
  tile_url: string;
  mosaic_tile_url: string | null;
  global_mid_tile_url?: string | null;
  global_world_tile_url?: string | null;
  max_native_zoom: number;
  bbox: [number, number, number, number] | null;
  min: number;
  max: number;
  palette: string[];
  gradient: string;
  expression: string;
  scene_date: string;
  cloud_cover_pct: number | null;
  metrics: Array<{ label: string; value: string }>;
  logs: string[];
  source: string;
}

export interface SoilMoistureHeatmapData {
  param: SoilMoistureParam;
  param_label: string;
  date: string;
  bbox: [number, number, number, number];
  lats: number[];
  lons: number[];
  values: (number | null)[][];
  point_count: number;
  stats: {
    min: number | null;
    max: number | null;
    mean: number | null;
  };
  source: string;
}

