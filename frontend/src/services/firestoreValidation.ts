import type { AnalysisResponse, RiskLevel } from '../types';

export const BLUEPRINT_LIMITS = {
  ID_MAX: 128,
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  DISPLAY_NAME_MAX: 120,
  EMAIL_MAX: 254,
  PHOTO_URL_MAX: 500,
  PLACE_NAME_MAX: 120,
  RISK_LABEL_MAX: 120,
  SPECTRAL_INDEX_MAX: 32,
  NOTES_MAX: 500,
  CHAT_TITLE_MAX: 120,
  CHAT_TEXT_MAX: 8000,
} as const;

const VALID_RISK_LEVELS: ReadonlySet<string> = new Set(['LOW', 'MODERATE', 'HIGH', 'CRITICAL']);
const VALID_CHAT_MODES: ReadonlySet<string> = new Set(['standard', 'fast', 'search', 'maps', 'agent']);

export function sanitizeId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, BLUEPRINT_LIMITS.ID_MAX);
  if (cleaned.length > 0 && BLUEPRINT_LIMITS.ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}_${Date.now()}`;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function truncateNonEmpty(raw: string | undefined | null, maxLen: number, fallback: string): string {
  const trimmed = (raw ?? '').trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : fallback.slice(0, maxLen);
}

export interface SanitizedSavedAnalysisInput {
  ownerId: string;
  placeName: string;
  latitude: number;
  longitude: number;
  riskScore: number;
  riskLevel: RiskLevel;
  riskLabel: string;
  spectralIndex: string;
  notes?: string;
}

export function sanitizeSavedAnalysisPayload(
  ownerId: string,
  analysis: Pick<AnalysisResponse, 'location' | 'risk'>,
  spectralIndex: string,
  notes?: string
): SanitizedSavedAnalysisInput {
  const safeOwner = sanitizeId(ownerId, 'user');
  const lat = clampNumber(analysis.location.latitude, -90, 90);
  const lon = clampNumber(analysis.location.longitude, -180, 180);
  const score = Math.round(clampNumber(analysis.risk.score, 0, 100));
  const level: RiskLevel = VALID_RISK_LEVELS.has(analysis.risk.level)
    ? analysis.risk.level
    : 'MODERATE';

  const payload: SanitizedSavedAnalysisInput = {
    ownerId: safeOwner,
    placeName: truncateNonEmpty(
      analysis.location.name,
      BLUEPRINT_LIMITS.PLACE_NAME_MAX,
      `${lat.toFixed(4)}, ${lon.toFixed(4)}`
    ),
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lon.toFixed(6)),
    riskScore: score,
    riskLevel: level,
    riskLabel: truncateNonEmpty(analysis.risk.label, BLUEPRINT_LIMITS.RISK_LABEL_MAX, level),
    spectralIndex: truncateNonEmpty(spectralIndex, BLUEPRINT_LIMITS.SPECTRAL_INDEX_MAX, 'NDWI'),
  };

  if (typeof notes === 'string' && notes.trim().length > 0) {
    payload.notes = notes.trim().slice(0, BLUEPRINT_LIMITS.NOTES_MAX);
  }

  return payload;
}

export function sanitizeChatMode(raw: string): 'standard' | 'fast' | 'search' | 'maps' | 'agent' {
  if (VALID_CHAT_MODES.has(raw)) {
    return raw as 'standard' | 'fast' | 'search' | 'maps' | 'agent';
  }
  return 'standard';
}

export function sanitizeChatText(raw: string): string {
  return raw.trim().slice(0, BLUEPRINT_LIMITS.CHAT_TEXT_MAX);
}

export type CuratedKind = 'literature' | 'molecule' | 'trial' | 'github' | 'dataset' | 'document';

const VALID_CURATED_KINDS: ReadonlySet<string> = new Set([
  'literature',
  'molecule',
  'trial',
  'github',
  'dataset',
  'document',
]);

export interface SanitizedCuratedItemInput {
  ownerId: string;
  kind: CuratedKind;
  title: string;
  source: string;
  summary?: string;
  referenceUrl?: string;
  identifier?: string;
}

export function sanitizeCuratedItemPayload(
  ownerId: string,
  input: {
    kind: CuratedKind;
    title: string;
    source: string;
    summary?: string;
    referenceUrl?: string;
    identifier?: string;
  }
): SanitizedCuratedItemInput {
  const payload: SanitizedCuratedItemInput = {
    ownerId: sanitizeId(ownerId, 'user'),
    kind: VALID_CURATED_KINDS.has(input.kind) ? input.kind : 'dataset',
    title: truncateNonEmpty(input.title, 220, 'Élément scientifique'),
    source: truncateNonEmpty(input.source, 60, 'Orbis'),
  };
  if (typeof input.summary === 'string' && input.summary.trim().length > 0) {
    payload.summary = input.summary.trim().slice(0, 1000);
  }
  if (typeof input.referenceUrl === 'string' && input.referenceUrl.trim().length > 0) {
    payload.referenceUrl = input.referenceUrl.trim().slice(0, 500);
  }
  if (typeof input.identifier === 'string' && input.identifier.trim().length > 0) {
    payload.identifier = input.identifier.trim().slice(0, 160);
  }
  return payload;
}

const VALID_WATCH_METRICS = new Set([
  'spectral_index',
  'spectral_zscore',
  'hydric_risk',
  'temp_max_c',
  'precip_7d_mm',
  'soil_wetness',
]);
const VALID_WATCH_OPERATORS = new Set(['lt', 'lte', 'gt', 'gte']);
const VALID_WATCH_SEVERITIES = new Set(['info', 'warning', 'critical']);

export interface SanitizedWatchedZoneInput {
  ownerId: string;
  name: string;
  latitude: number;
  longitude: number;
  metric: 'spectral_index' | 'spectral_zscore' | 'hydric_risk' | 'temp_max_c' | 'precip_7d_mm' | 'soil_wetness';
  spectralIndex?: string;
  operator: 'lt' | 'lte' | 'gt' | 'gte';
  threshold: number;
  severity: 'info' | 'warning' | 'critical';
  enabled: boolean;
  aoiAreaKm2?: number;
  aoiBbox?: [number, number, number, number];
}

export function sanitizeWatchedZonePayload(
  ownerId: string,
  input: {
    name: string;
    latitude: number;
    longitude: number;
    metric: string;
    spectralIndex?: string;
    operator: string;
    threshold: number;
    severity: string;
    enabled?: boolean;
    aoiAreaKm2?: number;
    aoiBbox?: [number, number, number, number];
  }
): SanitizedWatchedZoneInput {
  const lat = Number(clampNumber(input.latitude, -90, 90).toFixed(6));
  const lon = Number(clampNumber(input.longitude, -180, 180).toFixed(6));
  const metric = (VALID_WATCH_METRICS.has(input.metric) ? input.metric : 'hydric_risk') as SanitizedWatchedZoneInput['metric'];
  const operator = (VALID_WATCH_OPERATORS.has(input.operator) ? input.operator : 'gt') as SanitizedWatchedZoneInput['operator'];
  const severity = (VALID_WATCH_SEVERITIES.has(input.severity) ? input.severity : 'warning') as SanitizedWatchedZoneInput['severity'];

  const payload: SanitizedWatchedZoneInput = {
    ownerId: sanitizeId(ownerId, 'user'),
    name: truncateNonEmpty(input.name, 120, `Zone ${lat.toFixed(2)}, ${lon.toFixed(2)}`),
    latitude: lat,
    longitude: lon,
    metric,
    operator,
    threshold: Number(clampNumber(input.threshold, -1000, 10000).toFixed(4)),
    severity,
    enabled: input.enabled !== false,
  };

  if (typeof input.spectralIndex === 'string' && input.spectralIndex.trim().length > 0) {
    payload.spectralIndex = input.spectralIndex.trim().slice(0, 32);
  }
  if (typeof input.aoiAreaKm2 === 'number' && Number.isFinite(input.aoiAreaKm2) && input.aoiAreaKm2 >= 0) {
    payload.aoiAreaKm2 = Number(clampNumber(input.aoiAreaKm2, 0, 100000).toFixed(3));
  }
  if (
    Array.isArray(input.aoiBbox) &&
    input.aoiBbox.length === 4 &&
    input.aoiBbox.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    payload.aoiBbox = [
      Number(clampNumber(input.aoiBbox[0], -180, 180).toFixed(5)),
      Number(clampNumber(input.aoiBbox[1], -90, 90).toFixed(5)),
      Number(clampNumber(input.aoiBbox[2], -180, 180).toFixed(5)),
      Number(clampNumber(input.aoiBbox[3], -90, 90).toFixed(5)),
    ];
  }
  return payload;
}

export function sanitizeWatchedZoneStatusUpdate(status: {
  lastValue?: number | null;
  lastTriggered: boolean;
  lastCheckedAtMs: number;
  lastSummary: string;
}): Record<string, unknown> {
  const out: Record<string, unknown> = {
    lastTriggered: Boolean(status.lastTriggered),
    lastCheckedAtMs: Math.max(0, Math.round(Number(status.lastCheckedAtMs) || Date.now())),
    lastSummary: truncateNonEmpty(status.lastSummary, 240, 'Évalué'),
  };
  if (typeof status.lastValue === 'number' && Number.isFinite(status.lastValue)) {
    out.lastValue = Number(status.lastValue.toFixed(4));
  }
  return out;
}


