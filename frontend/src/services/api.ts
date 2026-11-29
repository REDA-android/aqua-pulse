import {
  AnalysisResponse,
  CatalogStats,
  GeocodeResult,
  GeeDatasetItem,
  GemmaAdvisorData,
  LiveSpectralTile,
  SpectralIndexItem,
} from '../types';
import { ClientTtlCache } from './clientCache';

const analysisCache = new ClientTtlCache<AnalysisResponse>({
  namespace: 'analysis',
  ttlMs: 10 * 60 * 1000, // 10 min
  maxEntries: 40,
});

const spectralTileCache = new ClientTtlCache<LiveSpectralTile>({
  namespace: 'spectral_tile',
  ttlMs: 30 * 60 * 1000, // 30 min
  maxEntries: 80,
});

const geocodeCache = new ClientTtlCache<GeocodeResult[]>({
  namespace: 'geocode',
  ttlMs: 15 * 60 * 1000, // 15 min
  maxEntries: 50,
});

const catalogStatsCache = new ClientTtlCache<CatalogStats>({
  namespace: 'catalog_stats',
  ttlMs: 60 * 60 * 1000, // 60 min
  maxEntries: 1,
});

function analysisCacheKey(params: {
  latitude: number;
  longitude: number;
  radius_m?: number;
  spectral_index?: string;
}): string {
  return `${params.latitude.toFixed(3)},${params.longitude.toFixed(3)},${params.radius_m ?? 2000},${(params.spectral_index ?? 'NDWI').toUpperCase()}`;
}

function spectralTileCacheKey(params: { lat: number; lon: number; index: string }): string {
  return `${params.lat.toFixed(2)},${params.lon.toFixed(2)},${params.index.trim().toUpperCase()}`;
}

export function updateCachedAnalysisBrief(
  params: { latitude: number; longitude: number; radius_m?: number; spectral_index?: string },
  gemma: GemmaAdvisorData
): void {
  const key = analysisCacheKey(params);
  analysisCache.update(key, (prev) => ({ ...prev, gemma_advisor: gemma }));
}

export async function geocodePlace(query: string): Promise<GeocodeResult[]> {
  const normalized = query.trim().toLowerCase();
  return geocodeCache.getOrFetch(normalized, async () => {
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
    if (!res.ok) {
      throw new Error('Impossible de rechercher ce lieu pour le moment.');
    }
    const data = await res.json();
    return data.results || [];
  });
}

export async function runHydricAnalysis(params: {
  latitude: number;
  longitude: number;
  place_name?: string;
  radius_m?: number;
  spectral_index?: string;
  threshold?: number;
  skip_gemma?: boolean;
}): Promise<AnalysisResponse> {
  const key = analysisCacheKey(params);
  return analysisCache.getOrFetch(key, async () => {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.detail || `Erreur serveur (${res.status})`);
    }

    return res.json();
  });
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

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.detail || `Briefing indisponible (${res.status})`);
  }

  return res.json();
}

export async function fetchLiveSpectralTile(params: {
  lat: number;
  lon: number;
  index: string;
}): Promise<LiveSpectralTile> {
  const key = spectralTileCacheKey(params);
  return spectralTileCache.getOrFetch(key, async () => {
    const qs = new URLSearchParams({
      lat: String(params.lat),
      lon: String(params.lon),
      index: params.index,
    });
    const res = await fetch(`/api/spectral/tile?${qs.toString()}`);
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.detail || `Tuile spectrale indisponible (${res.status})`);
    }
    return res.json();
  });
}

export async function fetchCatalogStats(): Promise<CatalogStats> {
  return catalogStatsCache.getOrFetch('stats', async () => {
    const res = await fetch('/api/catalog/stats');
    if (!res.ok) throw new Error('Erreur chargement stats catalogue');
    return res.json();
  });
}

export async function fetchSpectralIndices(params: {
  q?: string;
  domain?: string;
  limit?: number;
  offset?: number;
}): Promise<{
  total_catalog: number;
  total_matched: number;
  domains: string[];
  items: SpectralIndexItem[];
}> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.domain) qs.set('domain', params.domain);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.offset) qs.set('offset', String(params.offset));

  const res = await fetch(`/api/catalog/indices?${qs.toString()}`);
  if (!res.ok) throw new Error('Erreur chargement indices spectraux');
  return res.json();
}

export async function fetchGeeDatasets(params: {
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<{
  total_catalog: number;
  total_matched: number;
  items: GeeDatasetItem[];
}> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.offset) qs.set('offset', String(params.offset));

  const res = await fetch(`/api/catalog/datasets?${qs.toString()}`);
  if (!res.ok) throw new Error('Erreur chargement datasets GEE');
  return res.json();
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

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.detail || `Assistant IA indisponible (${res.status})`);
  }

  return res.json();
}
