import {
  AnalysisResponse,
  CatalogStats,
  GeocodeResult,
  GeeDatasetItem,
  LiveSpectralTile,
  SpectralIndexItem,
} from '../types';

export async function geocodePlace(query: string): Promise<GeocodeResult[]> {
  const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
  if (!res.ok) {
    throw new Error('Impossible de rechercher ce lieu pour le moment.');
  }
  const data = await res.json();
  return data.results || [];
}

export async function runHydricAnalysis(params: {
  latitude: number;
  longitude: number;
  place_name?: string;
  radius_m?: number;
  spectral_index?: string;
  threshold?: number;
  gemma_api_key?: string;
}): Promise<AnalysisResponse> {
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
}

export async function fetchLiveSpectralTile(params: {
  lat: number;
  lon: number;
  index: string;
}): Promise<LiveSpectralTile> {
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
}

export async function fetchCatalogStats(): Promise<CatalogStats> {
  const res = await fetch('/api/catalog/stats');
  if (!res.ok) throw new Error('Erreur chargement stats catalogue');
  return res.json();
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
