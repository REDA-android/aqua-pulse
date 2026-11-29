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
const VALID_CHAT_MODES: ReadonlySet<string> = new Set(['standard', 'fast', 'search', 'maps']);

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

export function sanitizeChatMode(raw: string): 'standard' | 'fast' | 'search' | 'maps' {
  if (VALID_CHAT_MODES.has(raw)) {
    return raw as 'standard' | 'fast' | 'search' | 'maps';
  }
  return 'standard';
}

export function sanitizeChatText(raw: string): string {
  return raw.trim().slice(0, BLUEPRINT_LIMITS.CHAT_TEXT_MAX);
}
