import type { BasemapId } from '../types';

export type BandwidthMode = 'auto' | 'eco' | 'normal';

export interface NetworkSnapshot {
  online: boolean;
  saveData: boolean;
  effectiveType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
}

export interface BandwidthProfile {
  mode: BandwidthMode;
  isEco: boolean;
  isOffline: boolean;
  autoDetectedSlow: boolean;
  tileLite: boolean;
  keepBuffer: number;
  maxMosaicNativeZoom: number;
  maxModisNativeZoom: number;
  deferBackgroundEnrichment: boolean;
  tileRetryMax: number;
  recommendedBasemap: BasemapId;
  summaryLabel: string;
}

export const BANDWIDTH_STORAGE_KEY = 'aqua_pulse_bandwidth_mode_v1';

const SLOW_EFFECTIVE_TYPES = new Set(['slow-2g', '2g', '3g']);

export function parseBandwidthMode(raw: string | null | undefined): BandwidthMode {
  if (raw === 'eco' || raw === 'normal' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function isSlowNetworkSnapshot(snap: NetworkSnapshot): boolean {
  if (!snap.online) return true;
  if (snap.saveData) return true;
  if (snap.effectiveType && SLOW_EFFECTIVE_TYPES.has(snap.effectiveType.toLowerCase())) {
    return true;
  }
  if (snap.downlinkMbps !== null && Number.isFinite(snap.downlinkMbps) && snap.downlinkMbps < 1.5) {
    return true;
  }
  if (snap.rttMs !== null && Number.isFinite(snap.rttMs) && snap.rttMs >= 600) {
    return true;
  }
  return false;
}

export function resolveEffectiveBandwidthProfile(
  mode: BandwidthMode,
  snap: NetworkSnapshot
): BandwidthProfile {
  const autoDetectedSlow = isSlowNetworkSnapshot(snap);
  const isOffline = !snap.online;
  const isEco = mode === 'eco' || (mode === 'auto' && autoDetectedSlow);

  let summaryLabel = 'Connexion normale';
  if (isOffline) {
    summaryLabel = 'Hors-ligne · cache local actif';
  } else if (isEco) {
    summaryLabel =
      mode === 'auto' && autoDetectedSlow
        ? 'Mode Éco auto · tuiles légères (-75 %)'
        : 'Mode Éco actif · tuiles légères (-75 %)';
  }

  return {
    mode,
    isEco,
    isOffline,
    autoDetectedSlow,
    tileLite: isEco,
    keepBuffer: isEco ? 0 : 1,
    maxMosaicNativeZoom: isEco ? 11 : 13,
    maxModisNativeZoom: isEco ? 7 : 8,
    deferBackgroundEnrichment: isEco,
    tileRetryMax: isEco ? 5 : 4,
    recommendedBasemap: 'dark',
    summaryLabel,
  };
}

export function readBrowserNetworkSnapshot(): NetworkSnapshot {
  if (typeof navigator === 'undefined') {
    return {
      online: true,
      saveData: false,
      effectiveType: null,
      downlinkMbps: null,
      rttMs: null,
    };
  }
  const nav = navigator as Navigator & {
    connection?: {
      saveData?: boolean;
      effectiveType?: string;
      downlink?: number;
      rtt?: number;
    };
  };
  const conn = nav.connection;
  return {
    online: navigator.onLine !== false,
    saveData: Boolean(conn?.saveData),
    effectiveType: typeof conn?.effectiveType === 'string' ? conn.effectiveType : null,
    downlinkMbps: typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : null,
    rttMs: typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : null,
  };
}

export function appendTileLiteParam(proxyUrl: string, tileLite: boolean): string {
  if (!tileLite || !proxyUrl.startsWith('/api/tiles/pc?')) {
    return proxyUrl;
  }
  if (proxyUrl.includes('&lite=1') || proxyUrl.includes('?lite=1')) {
    return proxyUrl;
  }
  return `${proxyUrl}&lite=1`;
}
