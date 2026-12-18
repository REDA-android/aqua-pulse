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
  degraded?: boolean;
  warning?: string;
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
  ndvi_mid_tile_url?: string | null;
  lst_tile_url: string;
  status_message: string;
  gee_editor_script: string;
}

export type AlphaEarthAnalysisMode = 'rgb' | 'drift' | 'similarity';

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

export interface AlphaEarthDriftClassification {
  level: 'stable' | 'moderate' | 'high' | 'critical' | 'unavailable';
  label: string;
  summary: string;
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

export type SpectralSensor = 'sentinel-2-l2a' | 'sentinel-1-rtc' | 'landsat-c2-l2';

export interface SpectralIndexItem {
  short_name: string;
  long_name: string;
  formula: string;
  bands: string[];
  application_domain: string;
  platforms: string[];
  reference: string;
  s2_computable?: boolean;
  s2_reason?: string;
  sensor?: SpectralSensor;
}

export interface LiveSpectralTile {
  index: string;
  long_name: string;
  domain: string;
  sensor?: SpectralSensor;
  min_zoom?: number;
  formula: string;
  s2_expression: string;
  used_s2_fallback: boolean;
  modis_approximated?: boolean;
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
    mid?: string;
    right: string;
    meaning?: string;
    rescale?: string;
    full_range?: string;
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
  executable?: boolean;
  execution_engine?: string;
  unavailable_reason?: string;
}

export interface CatalogStats {
  spectral_indices_total: number;
  spectral_indices_computable?: number;
  water_indices_total: number;
  gee_datasets_total: number;
  gee_datasets_executable?: number;
}

export type AssistantMode = 'standard' | 'fast' | 'search' | 'maps' | 'agent';

export interface GroundingSource {
  type: 'web' | 'maps';
  title: string;
  uri: string;
  snippet?: string;
}

export interface AgentToolStep {
  id: string;
  tool: string;
  status: 'completed' | 'error';
  summary: string;
  durationMs: number;
}

export type AgentUiAction =
  | {
      id: string;
      createdAt: number;
      type: 'fly_to';
      latitude: number;
      longitude: number;
      placeName?: string;
      analyze?: boolean;
    }
  | {
      id: string;
      createdAt: number;
      type: 'apply_spectral_index';
      index: string;
      scope?: 'map' | 'zone';
    }
  | {
      id: string;
      createdAt: number;
      type: 'set_basemap';
      basemap: BasemapId;
    }
  | {
      id: string;
      createdAt: number;
      type: 'set_view_mode';
      viewMode: '2d' | '3d';
    }
  | {
      id: string;
      createdAt: number;
      type: 'open_tab';
      tab: StudioTab;
    }
  | {
      id: string;
      createdAt: number;
      type: 'reset_zone';
    };

export interface AgentChatResponse {
  reply: string;
  model: string;
  interactionId: string | null;
  steps: AgentToolStep[];
  actions: AgentUiAction[];
}

export interface AgentAppStateSnapshot {
  sessionId: string;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  mapCenter: { lat: number; lon: number } | null;
  basemap: BasemapId;
  viewMode: '2d' | '3d';
  activeSpectralIndex: string;
  overlayMode: MapOverlayMode;
  activeTab: StudioTab;
  placeName?: string;
  riskScore?: number | null;
  riskLevel?: string | null;
  riskLabel?: string | null;
  aoiName?: string | null;
  aoiAreaKm2?: number | null;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  text: string;
  mode: AssistantMode;
  model?: string;
  sources?: GroundingSource[];
  searchQueries?: string[];
  steps?: AgentToolStep[];
  actions?: AgentUiAction[];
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

export type StudioTab = 'telemetry' | 'satellite' | 'monitoring' | 'catalog' | 'lab' | 'assistant';
export type BasemapId = 'apple4k' | 'sentinel2' | 'esri' | 'dark' | 'osm' | 'google';
export type MapOverlayMode = 'spectral' | 'soil_heatmap' | 'gee' | 'smap' | 'ndvi' | 'lst' | 'none';

export interface AppleMapsTokenResponse {
  active: boolean;
  satelliteUrl: string | null;
  hybridUrl: string | null;
  fetchedAt?: string;
}
export type SoilMoistureParam = 'GWETTOP' | 'GWETROOT';

export interface GeeCloudStatusResponse {
  serverConfigured: boolean;
  mode: 'service_account' | 'none';
  defaultProjectId: string | null;
}

export interface GeeCloudVerifyResponse {
  ok: boolean;
  mode: 'service_account' | 'oauth';
  projectId: string;
  latencyMs: number;
}

export interface GeeCloudState {
  connected: boolean;
  mode: 'service_account' | 'oauth' | 'open_cloud';
  projectId: string;
  verifying: boolean;
  error: string | null;
  email?: string | null;
  latencyMs?: number | null;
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
  global_mid_tile_url?: string | null;
  global_world_tile_url?: string | null;
  max_native_zoom: number;
  bbox: [number, number, number, number] | null;
  min: number;
  max: number;
  palette: string[];
  gradient: string;
  legend_left?: string;
  legend_mid?: string;
  legend_right?: string;
  legend_meaning?: string;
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

export type LiteratureSource =
  | 'openalex'
  | 'arxiv'
  | 'europepmc'
  | 'biorxiv'
  | 'trials'
  | 'github';

export interface ScientificWorkItem {
  id: string;
  source: LiteratureSource;
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  citationCount: number | null;
  abstract: string;
  url: string;
  doi: string | null;
  tags: string[];
  statusLabel?: string;
}

export interface ChemicalSearchResult {
  id: string;
  source: 'chembl' | 'pubchem';
  name: string;
  formula: string | null;
  molecularWeight: number | null;
  exactMass: number | null;
  smiles: string | null;
  inchikey: string | null;
  alogp: number | null;
  tpsa: number | null;
  hba: number | null;
  hbd: number | null;
  rotatableBonds: number | null;
  ro5Violations: number | null;
  maxPhase: number | null;
  moleculeType: string | null;
  url: string;
}

export interface AdductEntry {
  ion: string;
  polarity: 'positive' | 'negative';
  mz: number;
  charge: number;
  multimer: number;
  formulaNote: string;
}

export interface SpectralMatchItem {
  id: string;
  source: 'massbank' | 'pubchem_isobar';
  title: string;
  formula: string | null;
  exactMass: number | null;
  precursorMz: number | null;
  adductType: string | null;
  instrumentType: string | null;
  massErrorPpm: number | null;
  url: string;
}

export interface AdductSummaryResponse {
  formula: string;
  normalizedFormula: string;
  elementCounts: Record<string, number>;
  exactMassDa: number;
  nominalMass: number;
  dbe: number | null;
  adducts: AdductEntry[];
  spectralMatches?: SpectralMatchItem[];
  libraryWarning?: string;
}

export type CheminformaticsWorkflowType =
  | 'cofolding'
  | 'core'
  | 'doc2mol'
  | 'ml'
  | 'physics'
  | 'reactions'
  | 'magma';

export interface CheminformaticsWorkflowOutput {
  workflow: CheminformaticsWorkflowType;
  title: string;
  summary: string;
  descriptors: Array<{ label: string; value: string }>;
  stepsOrHypotheses: string[];
  cautions: string[];
  model: string;
}

export interface DocumentAnalysisResponse {
  filename: string;
  mimeType: string;
  model: string;
  summary: string;
  keyMetrics: Array<{ label: string; value: string }>;
  extractedMolecules: Array<{
    name: string;
    formula?: string;
    smilesOrIdentifier?: string;
    context?: string;
  }>;
  answer: string;
}

export interface DecisionEvaluationResponse {
  model: string;
  preset: string;
  answers: Record<string, any>;
}

export interface SemanticRankedCandidate {
  id: string;
  title: string;
  text: string;
  meta?: string;
  similarity: number;
}

export type CuratedKind = 'literature' | 'molecule' | 'trial' | 'github' | 'dataset' | 'document';

export interface CuratedItemDoc {
  id: string;
  ownerId: string;
  kind: CuratedKind;
  title: string;
  source: string;
  summary?: string;
  referenceUrl?: string;
  identifier?: string;
  updatedAtMs: number;
}

export type AnomalyStatus = 'normal' | 'watch_low' | 'watch_high' | 'anomaly_low' | 'anomaly_high';

export interface SpectralTimePoint {
  date: string;
  scene_id: string;
  cloud_cover_pct: number;
  value: number;
  z_score: number;
  anomaly: AnomalyStatus;
  tile_url: string;
}

export interface ClimateBaselinePoint {
  date: string;
  soil_wetness_top: number | null;
  soil_wetness_root: number | null;
  precip_mm: number | null;
  temp_max_c: number | null;
  soil_z_score: number | null;
}

export interface MultiDateTimeSeriesResult {
  index: string;
  long_name: string;
  domain: string;
  sensor: SpectralSensor;
  expression: string;
  months: number;
  max_cloud_pct: number;
  coordinates: { lat: number; lon: number };
  legend: {
    left: string;
    mid: string;
    right: string;
    meaning: string;
    rescale: string;
    gradient: string;
  };
  stats: {
    count: number;
    mean: number | null;
    std: number | null;
    min: number | null;
    max: number | null;
    latest_value: number | null;
    latest_date: string | null;
    latest_z_score: number | null;
    latest_anomaly: AnomalyStatus;
    delta_first_last: number | null;
    trend_per_year: number | null;
    anomaly_count: number;
  };
  points: SpectralTimePoint[];
  nasa_baseline: {
    days: number;
    mean_soil_wetness_root: number | null;
    total_precip_mm: number;
    mean_temp_max_c: number | null;
    series: ClimateBaselinePoint[];
  };
  source: string;
}

export interface BiDateCompareState {
  index: string;
  sensor: SpectralSensor;
  beforeDate: string;
  afterDate: string;
  beforeTileUrl: string;
  afterTileUrl: string;
  beforeValue: number;
  afterValue: number;
  legend: {
    left: string;
    mid?: string;
    right: string;
    meaning?: string;
    gradient: string;
  };
}

export type AoiDrawMode = 'none' | 'polygon' | 'rectangle';

export interface AoiPolygon {
  id: string;
  name: string;
  /** Closed [lon, lat] WGS84 ring */
  ring: [number, number][];
  areaHa: number;
  areaKm2: number;
  perimeterKm: number;
  centroid: { lat: number; lon: number };
  bbox: [number, number, number, number];
  source: 'drawn_polygon' | 'drawn_rectangle' | 'imported_geojson' | 'quick_buffer';
}

export interface ZonalHistogramBin {
  label: string;
  start: number;
  end: number;
  count: number;
}

export interface ZonalStatsResult {
  index: string;
  long_name: string;
  domain: string;
  sensor: SpectralSensor;
  expression: string;
  scene_id: string;
  scene_date: string;
  cloud_cover_pct: number;
  tile_url: string;
  legend: {
    left: string;
    mid: string;
    right: string;
    meaning: string;
    rescale: string;
    gradient: string;
  };
  geometry: {
    area_m2: number;
    area_ha: number;
    area_km2: number;
    perimeter_km: number;
    centroid: { lat: number; lon: number };
    bbox: [number, number, number, number];
    vertex_count: number;
  };
  stats: {
    min: number | null;
    p10: number | null;
    median: number | null;
    mean: number | null;
    p90: number | null;
    max: number | null;
    std: number | null;
    valid_pixels: number;
    valid_percent: number;
  };
  histogram: ZonalHistogramBin[];
  source: string;
}

export type WatchMetric =
  | 'spectral_index'
  | 'spectral_zscore'
  | 'hydric_risk'
  | 'temp_max_c'
  | 'precip_7d_mm'
  | 'soil_wetness';

export type WatchOperator = 'lt' | 'lte' | 'gt' | 'gte';
export type WatchSeverity = 'info' | 'warning' | 'critical';

export interface WatchedZoneDoc {
  id: string;
  ownerId: string;
  name: string;
  latitude: number;
  longitude: number;
  metric: WatchMetric;
  spectralIndex?: string;
  operator: WatchOperator;
  threshold: number;
  severity: WatchSeverity;
  enabled: boolean;
  aoiAreaKm2?: number;
  aoiBbox?: [number, number, number, number];
  lastValue?: number;
  lastTriggered?: boolean;
  lastCheckedAtMs?: number;
  lastSummary?: string;
  updatedAtMs: number;
  storageSource?: 'cloud' | 'local';
}

export interface WatchZoneEvaluationResult {
  id: string;
  ok: boolean;
  triggered: boolean;
  measured_value: number | null;
  unit: string;
  evaluated_at: string;
  scene_date?: string | null;
  summary: string;
  error?: string;
}

export interface ChatSessionDoc {
  id: string;
  ownerId: string;
  title: string;
  lastMode: AssistantMode;
  placeName?: string;
  messageCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SiteCitation {
  title: string;
  url: string;
  snippet?: string;
}

export interface SiteResearchResponse {
  placeName: string;
  latitude: number;
  longitude: number;
  language: 'fr' | 'en';
  model: string;
  summary: string;
  geologicalSetting: string;
  hazardsAndMonitoring: string;
  keyFindings: string[];
  markdownReport: string;
  citations: SiteCitation[];
  searchQueries: string[];
  generatedAt: string;
}

export interface VectorDiagramLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  fontSize?: number;
  color?: string;
}

export interface VectorDiagramLayer {
  id: string;
  name: string;
  visible: boolean;
  color: string;
  opacity: number;
  elementsSvg: string;
  labels: VectorDiagramLabel[];
}

export interface VectorDiagramDocument {
  title: string;
  subtitle: string;
  width: number;
  height: number;
  model: string;
  layers: VectorDiagramLayer[];
  svg: string;
  generatedAt: string;
}
