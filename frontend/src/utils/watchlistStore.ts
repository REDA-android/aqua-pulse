import type {
  WatchedZoneDoc,
  WatchMetric,
  WatchOperator,
  WatchSeverity,
  WatchZoneEvaluationResult,
} from '../types';

const STORAGE_KEY = 'aqua_pulse_watched_zones_v1';

export function loadLocalWatchedZones(): WatchedZoneDoc[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((z) => z && typeof z === 'object' && typeof z.id === 'string' && typeof z.name === 'string')
      .slice(0, 40)
      .map((z) => ({
        ...z,
        storageSource: 'local' as const,
      }));
  } catch {
    return [];
  }
}

export function saveLocalWatchedZones(zones: WatchedZoneDoc[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const localOnly = zones.filter((z) => z.storageSource !== 'cloud').slice(0, 40);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localOnly));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Merges cloud-synced Firestore watched zones with local offline zones, preferring cloud records when IDs collide.
 */
export function mergeWatchedZones(
  cloudZones: WatchedZoneDoc[],
  localZones: WatchedZoneDoc[]
): WatchedZoneDoc[] {
  const byId = new Map<string, WatchedZoneDoc>();
  for (const z of localZones) {
    byId.set(z.id, { ...z, storageSource: 'local' });
  }
  for (const z of cloudZones) {
    byId.set(z.id, { ...z, storageSource: 'cloud' });
  }
  return Array.from(byId.values()).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
}

export function applyEvaluationResultsToZones(
  zones: WatchedZoneDoc[],
  results: WatchZoneEvaluationResult[]
): WatchedZoneDoc[] {
  const byId = new Map(results.map((r) => [r.id, r]));
  return zones.map((zone) => {
    const evalRes = byId.get(zone.id);
    if (!evalRes) return zone;
    const checkedMs = Date.parse(evalRes.evaluated_at) || Date.now();
    return {
      ...zone,
      lastValue: evalRes.measured_value !== null ? evalRes.measured_value : zone.lastValue,
      lastTriggered: evalRes.triggered,
      lastCheckedAtMs: checkedMs,
      lastSummary: evalRes.summary,
      updatedAtMs: Math.max(zone.updatedAtMs, checkedMs),
    };
  });
}

export function countActiveTriggeredAlerts(zones: WatchedZoneDoc[]): number {
  return zones.filter((z) => z.enabled && z.lastTriggered === true).length;
}

export function formatWatchMetricLabel(metric: WatchMetric, spectralIndex?: string): string {
  switch (metric) {
    case 'spectral_index':
      return `Indice ${spectralIndex || 'NDWI'}`;
    case 'spectral_zscore':
      return `Z-score ${spectralIndex || 'NDWI'}`;
    case 'hydric_risk':
      return 'Indice terrain & aléas';
    case 'temp_max_c':
      return 'Température max 7j';
    case 'precip_7d_mm':
      return 'Pluie cumulée 7j';
    case 'soil_wetness':
      return 'Humidité sol';
    default:
      return metric;
  }
}

export function formatWatchOperator(op: WatchOperator): string {
  switch (op) {
    case 'lt':
      return '<';
    case 'lte':
      return '≤';
    case 'gt':
      return '>';
    case 'gte':
      return '≥';
    default:
      return op;
  }
}

export function defaultThresholdForMetric(metric: WatchMetric): {
  operator: WatchOperator;
  threshold: number;
  unit: string;
  severity: WatchSeverity;
} {
  switch (metric) {
    case 'spectral_index':
      return { operator: 'lt', threshold: 0.15, unit: '', severity: 'warning' };
    case 'spectral_zscore':
      return { operator: 'lt', threshold: -1.5, unit: 'σ', severity: 'critical' };
    case 'hydric_risk':
      return { operator: 'gte', threshold: 65, unit: '/100', severity: 'critical' };
    case 'temp_max_c':
      return { operator: 'gte', threshold: 38, unit: '°C', severity: 'warning' };
    case 'precip_7d_mm':
      return { operator: 'gte', threshold: 45, unit: 'mm', severity: 'warning' };
    case 'soil_wetness':
      return { operator: 'lt', threshold: 25, unit: '%', severity: 'warning' };
    default:
      return { operator: 'gt', threshold: 50, unit: '', severity: 'warning' };
  }
}
