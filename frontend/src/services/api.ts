import { AnalysisResponse, GeocodeResult } from '../types';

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
