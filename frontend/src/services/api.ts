import {
  AdductSummaryResponse,
  AgentAppStateSnapshot,
  AgentChatResponse,
  AgentUiAction,
  AlphaEarthAnalysisMode,
  AlphaEarthLiveResult,
  AnalysisResponse,
  AppleMapsTokenResponse,
  CatalogStats,
  ChemicalSearchResult,
  CheminformaticsWorkflowOutput,
  CheminformaticsWorkflowType,
  DecisionEvaluationResponse,
  DocumentAnalysisResponse,
  EarthScienceProfile,
  GeocodeResult,
  GeeCloudStatusResponse,
  GeeCloudVerifyResponse,
  GeeDatasetItem,
  GeeExecutionResult,
  GemmaAdvisorData,
  LiteratureSource,
  LiveSpectralTile,
  MultiDateTimeSeriesResult,
  ScientificWorkItem,
  SemanticRankedCandidate,
  SiteResearchResponse,
  SoilMoistureHeatmapData,
  SoilMoistureParam,
  SpectralIndexItem,
  SpectralMatchItem,
  VectorDiagramDocument,
  WatchedZoneDoc,
  WatchZoneEvaluationResult,
  ZonalStatsResult,
} from '../types';
import { ClientTtlCache } from './clientCache';

const analysisCache = new ClientTtlCache<AnalysisResponse>({
  namespace: 'analysis',
  ttlMs: 15 * 60 * 1000, // 15 min fresh, 7d offline stale fallback
  maxEntries: 10,
  persistLocal: true,
});

const spectralTileCache = new ClientTtlCache<LiveSpectralTile>({
  namespace: 'spectral_tile',
  ttlMs: 30 * 60 * 1000, // 30 min
  maxEntries: 24,
  persistLocal: true,
});

const geocodeCache = new ClientTtlCache<GeocodeResult[]>({
  namespace: 'geocode',
  ttlMs: 30 * 60 * 1000, // 30 min
  maxEntries: 25,
  persistLocal: true,
});

const catalogStatsCache = new ClientTtlCache<CatalogStats>({
  namespace: 'catalog_stats',
  ttlMs: 60 * 60 * 1000, // 60 min
  maxEntries: 1,
  persistLocal: true,
});

const earthScienceCache = new ClientTtlCache<EarthScienceProfile>({
  namespace: 'earth_science',
  ttlMs: 30 * 60 * 1000, // 30 min
  maxEntries: 10,
  persistLocal: true,
});

const soilHeatmapCache = new ClientTtlCache<SoilMoistureHeatmapData>({
  namespace: 'soil_heatmap',
  ttlMs: 30 * 60 * 1000, // 30 min
  maxEntries: 8,
  persistSession: false,
});

const spectralIndicesQueryCache = new ClientTtlCache<{
  total_catalog: number;
  total_matched: number;
  domains: string[];
  items: SpectralIndexItem[];
}>({
  namespace: 'catalog_indices',
  ttlMs: 15 * 60 * 1000, // 15 min
  maxEntries: 40,
  persistSession: false,
});

const geeDatasetsQueryCache = new ClientTtlCache<{
  total_catalog: number;
  total_matched: number;
  items: GeeDatasetItem[];
}>({
  namespace: 'catalog_datasets',
  ttlMs: 15 * 60 * 1000, // 15 min
  maxEntries: 40,
  persistSession: false,
});

function analysisCacheKey(params: {
  latitude: number;
  longitude: number;
  radius_m?: number;
  spectral_index?: string;
}): string {
  return `${params.latitude.toFixed(3)},${params.longitude.toFixed(3)},${params.radius_m ?? 2000},${(params.spectral_index ?? 'NDWI').toUpperCase()}`;
}

function spectralTileCacheKey(params: {
  lat: number;
  lon: number;
  index: string;
  scope?: 'map' | 'zone';
}): string {
  const scope = params.scope === 'zone' ? 'zone' : 'map';
  if (scope === 'map') {
    return `map:${params.index.trim().toUpperCase()}`;
  }
  return `zone:${params.lat.toFixed(2)},${params.lon.toFixed(2)},${params.index.trim().toUpperCase()}`;
}

export function updateCachedAnalysisBrief(
  params: { latitude: number; longitude: number; radius_m?: number; spectral_index?: string },
  gemma: GemmaAdvisorData
): void {
  const key = analysisCacheKey(params);
  analysisCache.update(key, (prev) => ({ ...prev, gemma_advisor: gemma }));
}

export function updateCachedAnalysisEarthScience(
  params: { latitude: number; longitude: number; radius_m?: number; spectral_index?: string },
  earthScience: EarthScienceProfile
): void {
  const key = analysisCacheKey(params);
  analysisCache.update(key, (prev) => ({ ...prev, earth_science: earthScience }));
}

async function parseJsonResponse<T>(res: Response, fallbackMessage: string): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  let parsed: any = null;
  if (rawText && (contentType.includes('application/json') || rawText.trim().startsWith('{') || rawText.trim().startsWith('['))) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const detail =
      parsed && typeof parsed.detail === 'string'
        ? parsed.detail
        : parsed && typeof parsed.error === 'string'
        ? parsed.error
        : null;
    throw new Error(detail || `${fallbackMessage} (${res.status})`);
  }

  if (parsed === null) {
    if (rawText.includes('Starting Server')) {
      throw new Error(
        'Le serveur backend redémarre. Patientez 2 secondes puis réessayez.'
      );
    }
    throw new Error(
      "Le serveur API n'a pas renvoyé de réponse JSON valide. Vérifiez que le serveur backend est actif et réessayez."
    );
  }

  return parsed as T;
}

export async function geocodePlace(query: string): Promise<GeocodeResult[]> {
  const normalized = query.trim().toLowerCase();
  return geocodeCache.getOrFetch(normalized, async () => {
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
    const data = await parseJsonResponse<{ results?: GeocodeResult[] }>(
      res,
      'Impossible de rechercher ce lieu pour le moment'
    );
    return data.results || [];
  });
}

export async function runHydricAnalysis(
  params: {
    latitude: number;
    longitude: number;
    place_name?: string;
    radius_m?: number;
    spectral_index?: string;
    threshold?: number;
    skip_gemma?: boolean;
    projectId?: string | null;
    accessToken?: string | null;
  },
  forceRefresh = false
): Promise<AnalysisResponse> {
  const { accessToken, projectId, ...bodyParams } = params;
  const key = `${analysisCacheKey(bodyParams)}${accessToken ? ':gee' : ''}`;
  if (forceRefresh) {
    analysisCache.delete(key);
  }
  const data = await analysisCache.getOrFetch(key, async () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    if (projectId) {
      headers['X-GEE-Project'] = projectId;
    }
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyParams),
    });
    return parseJsonResponse<AnalysisResponse>(res, 'Erreur serveur lors de l’analyse');
  });
  if (data.weathernext?.degraded) {
    // Do not lock degraded Open-Meteo responses in client cache so Retry always hits live API
    analysisCache.delete(key);
  }
  return data;
}

export async function fetchGemmaBrief(params: {
  latitude: number;
  longitude: number;
  place_name?: string;
  radius_m?: number;
  force_refresh?: boolean;
}): Promise<GemmaAdvisorData> {
  const res = await fetch('/api/brief', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<GemmaAdvisorData>(res, 'Briefing indisponible');
}

export async function fetchEarthScience(params: {
  lat: number;
  lon: number;
}): Promise<EarthScienceProfile> {
  const key = `${params.lat.toFixed(2)},${params.lon.toFixed(2)}`;
  return earthScienceCache.getOrFetch(key, async () => {
    const qs = new URLSearchParams({
      lat: String(params.lat),
      lon: String(params.lon),
    });
    const res = await fetch(`/api/earth-science?${qs.toString()}`);
    return parseJsonResponse<EarthScienceProfile>(
      res,
      'Données SoilGrids / USGS / GBIF / Copernicus indisponibles'
    );
  });
}

export async function fetchLiveSpectralTile(params: {
  lat: number;
  lon: number;
  index: string;
  scope?: 'map' | 'zone';
}): Promise<LiveSpectralTile> {
  const scope = params.scope === 'zone' ? 'zone' : 'map';
  const key = spectralTileCacheKey({ ...params, scope });
  return spectralTileCache.getOrFetch(key, async () => {
    const qs = new URLSearchParams({
      lat: String(params.lat),
      lon: String(params.lon),
      index: params.index,
      scope,
    });
    const res = await fetch(`/api/spectral/tile?${qs.toString()}`);
    return parseJsonResponse<LiveSpectralTile>(res, 'Tuile spectrale indisponible');
  });
}

export async function fetchNasaSoilHeatmap(params: {
  lat: number;
  lon: number;
  param?: SoilMoistureParam;
}): Promise<SoilMoistureHeatmapData> {
  const param: SoilMoistureParam = params.param === 'GWETROOT' ? 'GWETROOT' : 'GWETTOP';
  const qLat = Math.round(params.lat * 2) / 2;
  const qLon = Math.round(params.lon * 2) / 2;
  const key = `${param}:${qLat.toFixed(1)},${qLon.toFixed(1)}`;
  return soilHeatmapCache.getOrFetch(key, async () => {
    const qs = new URLSearchParams({
      lat: String(params.lat),
      lon: String(params.lon),
      param,
    });
    const res = await fetch(`/api/nasa/soil-heatmap?${qs.toString()}`);
    return parseJsonResponse<SoilMoistureHeatmapData>(
      res,
      'Carte thermique NASA POWER indisponible'
    );
  });
}

export async function fetchCatalogStats(): Promise<CatalogStats> {
  return catalogStatsCache.getOrFetch('stats', async () => {
    const res = await fetch('/api/catalog/stats');
    return parseJsonResponse<CatalogStats>(res, 'Erreur chargement stats catalogue');
  });
}

export async function fetchSpectralIndices(params: {
  q?: string;
  domain?: string;
  limit?: number;
  offset?: number;
  computable?: boolean;
}): Promise<{
  total_catalog: number;
  total_computable?: number;
  total_matched: number;
  domains: string[];
  items: SpectralIndexItem[];
}> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.domain) qs.set('domain', params.domain);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.offset) qs.set('offset', String(params.offset));
  if (params.computable) qs.set('computable', 'true');
  const key = qs.toString();

  return spectralIndicesQueryCache.getOrFetch(key, async () => {
    const res = await fetch(`/api/catalog/indices?${key}`);
    return parseJsonResponse(res, 'Erreur chargement indices spectraux');
  });
}

export async function fetchGeeDatasets(params: {
  q?: string;
  category?: string;
  limit?: number;
  offset?: number;
}): Promise<{
  total_catalog: number;
  total_matched: number;
  items: GeeDatasetItem[];
}> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.offset) qs.set('offset', String(params.offset));
  const key = qs.toString();

  return geeDatasetsQueryCache.getOrFetch(key, async () => {
    const res = await fetch(`/api/catalog/datasets?${key}`);
    return parseJsonResponse(res, 'Erreur chargement datasets GEE');
  });
}

export async function fetchGeeCloudStatus(): Promise<GeeCloudStatusResponse> {
  try {
    const res = await fetch('/api/gee/status');
    if (!res.ok) {
      return { serverConfigured: false, mode: 'none', defaultProjectId: null };
    }
    return (await res.json()) as GeeCloudStatusResponse;
  } catch {
    return { serverConfigured: false, mode: 'none', defaultProjectId: null };
  }
}

export async function verifyGeeCloudConnection(params: {
  projectId: string;
  accessToken?: string | null;
}): Promise<GeeCloudVerifyResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.accessToken) {
    headers.Authorization = `Bearer ${params.accessToken}`;
  }
  const res = await fetch('/api/gee/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({ projectId: params.projectId }),
  });
  return parseJsonResponse<GeeCloudVerifyResponse>(
    res,
    'Impossible de vérifier la connexion Google Earth Engine Cloud'
  );
}

export async function fetchAlphaEarthLive(params: {
  mode: AlphaEarthAnalysisMode;
  latitude: number;
  longitude: number;
  yearStart?: number;
  yearEnd?: number;
  radiusM?: number;
  bands?: [string, string, string];
  projectId?: string | null;
  accessToken?: string | null;
}): Promise<AlphaEarthLiveResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.accessToken) {
    headers.Authorization = `Bearer ${params.accessToken}`;
  }
  if (params.projectId) {
    headers['X-GEE-Project'] = params.projectId;
  }
  const res = await fetch('/api/alphaearth/analyze', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      mode: params.mode,
      latitude: params.latitude,
      longitude: params.longitude,
      yearStart: params.yearStart,
      yearEnd: params.yearEnd,
      radiusM: params.radiusM,
      bands: params.bands,
      projectId: params.projectId,
    }),
  });
  return parseJsonResponse<AlphaEarthLiveResult>(
    res,
    'Erreur lors du calcul AlphaEarth Foundations 64D'
  );
}

export async function executeGeeScript(params: {
  script: string;
  latitude: number;
  longitude: number;
  projectId?: string | null;
  accessToken?: string | null;
  datasetId?: string;
  datasetType?: string;
  datasetTitle?: string;
}): Promise<GeeExecutionResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.accessToken) {
    headers.Authorization = `Bearer ${params.accessToken}`;
  }
  const res = await fetch('/api/gee/execute', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      script: params.script,
      latitude: params.latitude,
      longitude: params.longitude,
      projectId: params.projectId || undefined,
      datasetId: params.datasetId || undefined,
      datasetType: params.datasetType || undefined,
      datasetTitle: params.datasetTitle || undefined,
    }),
  });
  return parseJsonResponse<GeeExecutionResult>(res, 'Erreur exécution du script GEE');
}

export async function sendAssistantChat(params: {
  message: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  mode: 'standard' | 'fast' | 'search' | 'maps';
  locationContext?: {
    placeName?: string;
    latitude?: number;
    longitude?: number;
    riskScore?: number;
    riskLevel?: string;
    riskLabel?: string;
    soilWetnessRootPct?: number | null;
    precip30dMm?: number | null;
    waterBalance7dMm?: number | null;
    spectralIndex?: string;
    soilPh?: number | null;
    soilTexture?: string;
    soilClayPct?: number | null;
    soilSandPct?: number | null;
    seismicCount?: number | null;
    maxQuakeMag?: number | null;
    biodiversityOccurrences?: number | null;
    topSpecies?: string[];
  };
}): Promise<{
  reply: string;
  model: string;
  mode: 'standard' | 'fast' | 'search' | 'maps';
  sources: Array<{ type: 'web' | 'maps'; title: string; uri: string; snippet?: string }>;
  searchQueries: string[];
}> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res, 'Assistant IA indisponible');
}

export async function searchLiterature(params: {
  query: string;
  source?: LiteratureSource | 'all';
  limit?: number;
}): Promise<{
  query: string;
  source: string;
  items: ScientificWorkItem[];
  warnings: string[];
}> {
  const qs = new URLSearchParams({
    q: params.query,
    source: params.source ?? 'all',
    limit: String(params.limit ?? 6),
  });
  const res = await fetch(`/api/literature/search?${qs.toString()}`);
  return parseJsonResponse(res, 'Recherche bibliographique indisponible');
}

export async function searchChemicals(query: string): Promise<{
  query: string;
  items: ChemicalSearchResult[];
}> {
  const res = await fetch(`/api/chem/search?q=${encodeURIComponent(query)}`);
  return parseJsonResponse(res, 'Recherche ChEMBL / PubChem indisponible');
}

export async function calculateAdducts(params: {
  formula?: string;
  exactMass?: number;
  searchLibrary?: boolean;
  toleranceDa?: number;
}): Promise<AdductSummaryResponse> {
  const res = await fetch('/api/chem/adducts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res, 'Calcul des adduits impossible');
}

export async function searchMassSpectralLibrary(params: {
  query?: string;
  exactMass?: number;
  toleranceDa?: number;
}): Promise<{ matches: SpectralMatchItem[] }> {
  const res = await fetch('/api/chem/spectral-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res, 'Recherche spectrale MassBank / GNPS indisponible');
}

export async function runChemWorkflow(params: {
  workflow: CheminformaticsWorkflowType;
  query: string;
  smiles?: string;
  targetProtein?: string;
  fragments?: string;
  notes?: string;
}): Promise<CheminformaticsWorkflowOutput> {
  const res = await fetch('/api/chem/workflow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res, 'Module chémoinformatique indisponible');
}

export async function evaluateDecision(params: {
  preset: 'hydric_triage' | 'scientific_relevance' | 'custom';
  inputText: string;
  customQuestion?: string;
  customType?: 'noul' | 'choice' | 'score';
  choiceOptions?: Record<string, string>;
  scoreRubric?: string[];
}): Promise<DecisionEvaluationResponse> {
  const res = await fetch('/api/decisions/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res, 'Évaluation Decisions indisponible');
}

export async function rankSemanticMatches(params: {
  query: string;
  candidates: Array<{ id: string; title: string; text: string; meta?: string }>;
}): Promise<{ query: string; model: string; ranked: SemanticRankedCandidate[] }> {
  const res = await fetch('/api/embeddings/match', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res, 'Classement sémantique indisponible');
}

export async function analyzeDocumentFile(params: {
  filename: string;
  mimeType: string;
  base64Data: string;
  question?: string;
  extractMolecules?: boolean;
}): Promise<DocumentAnalysisResponse> {
  const res = await fetch('/api/docs/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse(res, 'Analyse documentaire impossible');
}

const timeSeriesCache = new ClientTtlCache<MultiDateTimeSeriesResult>({
  namespace: 'stac_timeseries',
  ttlMs: 15 * 60 * 1000,
  maxEntries: 15,
  persistSession: false,
});

export async function fetchMultiDateTimeSeries(params: {
  lat: number;
  lon: number;
  index: string;
  months?: number;
  maxCloudPct?: number;
}): Promise<MultiDateTimeSeriesResult> {
  const months = params.months ?? 12;
  const maxCloud = params.maxCloudPct ?? 35;
  const key = `${params.lat.toFixed(3)},${params.lon.toFixed(3)},${params.index.toUpperCase()},${months},${maxCloud}`;
  return timeSeriesCache.getOrFetch(key, async () => {
    const qs = new URLSearchParams({
      lat: String(params.lat),
      lon: String(params.lon),
      index: params.index,
      months: String(months),
      max_cloud: String(maxCloud),
    });
    const res = await fetch(`/api/spectral/timeseries?${qs.toString()}`);
    return parseJsonResponse<MultiDateTimeSeriesResult>(
      res,
      'Impossible de charger la série temporelle STAC'
    );
  });
}

export async function fetchZonalStats(params: {
  polygon: { type: 'Polygon'; coordinates: [number, number][][] };
  index: string;
}): Promise<ZonalStatsResult> {
  const res = await fetch('/api/spectral/zonal-stats', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<ZonalStatsResult>(res, 'Statistiques zonales indisponibles');
}

export async function evaluateWatchZonesApi(
  zones: Array<
    Pick<
      WatchedZoneDoc,
      'id' | 'name' | 'latitude' | 'longitude' | 'metric' | 'spectralIndex' | 'operator' | 'threshold' | 'severity'
    >
  >
): Promise<{ evaluated_at: string; results: WatchZoneEvaluationResult[] }> {
  const res = await fetch('/api/monitoring/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ zones }),
  });
  return parseJsonResponse<{ evaluated_at: string; results: WatchZoneEvaluationResult[] }>(
    res,
    'Évaluation des alertes impossible'
  );
}

const appleMapsTokenCache = new ClientTtlCache<AppleMapsTokenResponse>({
  namespace: 'apple_maps_token',
  ttlMs: 8 * 60 * 1000, // 8 min
  maxEntries: 2,
  persistSession: false,
});

export async function fetchAppleMapsToken(
  forceRefresh = false
): Promise<AppleMapsTokenResponse> {
  const fetcher = async (): Promise<AppleMapsTokenResponse> => {
    try {
      const qs = forceRefresh ? '?refresh=1' : '';
      const res = await fetch(`/api/maps/apple-token${qs}`);
      if (!res.ok) {
        return { active: false, satelliteUrl: null, hybridUrl: null };
      }
      const data = (await res.json()) as AppleMapsTokenResponse;
      return {
        active: Boolean(data?.active && data?.satelliteUrl),
        satelliteUrl: data?.satelliteUrl ?? null,
        hybridUrl: data?.hybridUrl ?? null,
        fetchedAt: data?.fetchedAt,
      };
    } catch {
      return { active: false, satelliteUrl: null, hybridUrl: null };
    }
  };

  if (forceRefresh) {
    const fresh = await fetcher();
    if (fresh.active) {
      appleMapsTokenCache.set('default', fresh);
    }
    return fresh;
  }

  return appleMapsTokenCache.getOrFetch('default', fetcher);
}

export async function sendOrbisAgentChat(params: {
  message: string;
  sessionId: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  locationContext?: {
    placeName?: string;
    latitude?: number;
    longitude?: number;
    riskScore?: number;
    riskLevel?: string;
    riskLabel?: string;
    spectralIndex?: string;
  };
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<AgentChatResponse> {
  const { signal: externalSignal, timeoutMs = 50_000, ...body } = params;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1000, timeoutMs));

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      const abortErr = new Error('Requête annulée');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch('/api/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return await parseJsonResponse<AgentChatResponse>(res, 'Agent Orbis indisponible');
  } catch (err: unknown) {
    if (timedOut) {
      throw new Error(
        `L'agent a dépassé le délai de réponse (${Math.round(timeoutMs / 1000)} s). Réessayez avec une demande plus ciblée.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function syncAgentState(snapshot: AgentAppStateSnapshot): Promise<void> {
  try {
    await fetch('/api/agent/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    });
  } catch {
    // Non-blocking best-effort telemetry sync
  }
}

export async function pollAgentActions(sessionId: string): Promise<AgentUiAction[]> {
  try {
    const res = await fetch(`/api/agent/actions?sessionId=${encodeURIComponent(sessionId)}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { actions?: AgentUiAction[] };
    return Array.isArray(data?.actions) ? data.actions : [];
  } catch {
    return [];
  }
}

export async function researchSite(params: {
  latitude: number;
  longitude: number;
  placeName?: string;
  focusTopic?: string;
  language?: 'fr' | 'en';
  telemetrySummary?: string;
}): Promise<SiteResearchResponse> {
  const res = await fetch('/api/research/site', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<SiteResearchResponse>(
    res,
    'Recherche web géoscientifique indisponible'
  );
}

export async function generateVectorDiagram(params: {
  latitude: number;
  longitude: number;
  placeName?: string;
  language?: 'fr' | 'en';
  elevationM?: number | null;
  soilPh?: number | null;
  soilTexture?: string | null;
  clayPct?: number | null;
  sandPct?: number | null;
  siltPct?: number | null;
  seismicCount?: number | null;
  maxQuakeMag?: number | null;
  wetnessPct?: number | null;
  spectralIndex?: string | null;
}): Promise<VectorDiagramDocument> {
  const res = await fetch('/api/vector-diagram/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<VectorDiagramDocument>(
    res,
    'Génération du diagramme vectoriel indisponible'
  );
}

export interface OsintQuakePoint {
  id: string;
  lat: number;
  lon: number;
  magnitude: number;
  depthKm: number;
  place: string;
  timeMs: number;
}

export interface OsintSatellitePoint {
  id: string;
  name: string;
  category: 'station' | 'earth-obs' | 'weather';
  lat: number;
  lon: number;
  altitudeKm: number;
  velocityKmh: number;
  inclinationDeg: number;
  orbitTrack: Array<[number, number, number]>;
}

export interface OsintAircraftPoint {
  icao24: string;
  callsign: string;
  lat: number;
  lon: number;
  altitudeM: number;
  velocityMs: number;
  headingDeg: number;
}

export interface OsintFeedData {
  timestamp: string;
  center: { lat: number; lon: number };
  quakes: OsintQuakePoint[];
  satellites: OsintSatellitePoint[];
  aircraft: OsintAircraftPoint[];
  sources: {
    usgs: 'live' | 'unavailable';
    satellites: 'live' | 'unavailable';
    opensky: 'live' | 'unavailable';
  };
}

export async function fetchOsintFeed(lat: number, lon: number): Promise<OsintFeedData> {
  const res = await fetch(
    `/api/osint/feed?lat=${encodeURIComponent(lat.toFixed(3))}&lon=${encodeURIComponent(lon.toFixed(3))}`
  );
  return parseJsonResponse<OsintFeedData>(res, 'Flux OSINT GodsEye indisponible');
}

export interface OsmUrbanSceneData {
  origin: { lat: number; lon: number };
  radiusM: number;
  source: 'overpass-live' | 'overpass-empty' | 'overpass-unavailable';
  buildings: Array<{
    id: string;
    name?: string;
    buildingType: string;
    heightM: number;
    levels: number;
    roofShape: 'flat' | 'gabled' | 'pyramidal' | 'dome';
    color?: string;
    footprint: Array<[number, number]>;
    centroid: [number, number];
  }>;
  roads: Array<{
    id: string;
    highway: string;
    widthM: number;
    points: Array<[number, number]>;
  }>;
  areas: Array<{
    id: string;
    kind: 'park' | 'water';
    ring: Array<[number, number]>;
  }>;
  trees: Array<{
    id: string;
    x: number;
    z: number;
    heightM: number;
  }>;
  fetchedAt: string;
}

export async function fetchOsmUrbanScene(
  lat: number,
  lon: number,
  radiusM = 280
): Promise<OsmUrbanSceneData> {
  const res = await fetch(
    `/api/urban/osm?lat=${encodeURIComponent(lat.toFixed(5))}&lon=${encodeURIComponent(
      lon.toFixed(5)
    )}&radius=${encodeURIComponent(String(Math.round(radiusM)))}`
  );
  return parseJsonResponse<OsmUrbanSceneData>(res, 'Données urbaines OSM 3D indisponibles');
}

export interface RealTerrainPatchData {
  lat: number;
  lon: number;
  zoom: number;
  gridSize: number;
  spanMeters: number;
  minElevM: number;
  maxElevM: number;
  meanElevM: number;
  elevationsM: number[];
  imageryDataUrl: string;
  source: 'terrarium-esri-live';
}

export async function fetchRealTerrainPatch(
  lat: number,
  lon: number,
  zoom = 11
): Promise<RealTerrainPatchData> {
  const res = await fetch(
    `/api/3d/terrain-patch?lat=${encodeURIComponent(lat.toFixed(4))}&lon=${encodeURIComponent(
      lon.toFixed(4)
    )}&zoom=${encodeURIComponent(String(zoom))}`
  );
  return parseJsonResponse<RealTerrainPatchData>(res, 'Relief DEM satellite indisponible');
}

