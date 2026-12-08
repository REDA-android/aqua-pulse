export type LiveWsEndpoint = '/live' | '/live-translate';

/**
 * Resolves the WebSocket URL for Gemini Live Voice / Live Translate.
 * Uses `VITE_LIVE_WS_URL` when deployed on serverless hosts (e.g. Vercel) with an external WS bridge,
 * otherwise defaults to same-origin `ws(s)://<host><endpoint>`.
 */
export function resolveLiveWebSocketUrl(
  endpoint: LiveWsEndpoint,
  configuredBase?: string,
  loc?: { protocol: string; host: string }
): string {
  const trimmed = (configuredBase || '').trim().replace(/\/+$/, '');
  if (trimmed) {
    if (/^https?:\/\//i.test(trimmed)) {
      return `${trimmed.replace(/^http/i, 'ws')}${endpoint}`;
    }
    if (/^wss?:\/\//i.test(trimmed)) {
      return `${trimmed}${endpoint}`;
    }
  }
  const activeLoc =
    loc ??
    (typeof window !== 'undefined'
      ? { protocol: window.location.protocol, host: window.location.host }
      : { protocol: 'https:', host: 'localhost:3000' });
  const wsProto = activeLoc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${activeLoc.host}${endpoint}`;
}

export function getConfiguredLiveWsBase(): string {
  return (
    (typeof import.meta !== 'undefined' &&
      (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_LIVE_WS_URL) ||
    ''
  ).trim();
}

let cachedLiveWsCapable: boolean | null = null;

/**
 * Checks `/api/health` once when no external `VITE_LIVE_WS_URL` is configured,
 * allowing serverless deployments (such as Vercel) to explain WebSocket absence cleanly.
 */
export async function checkLiveWsCapability(): Promise<{
  supported: boolean;
  reason?: string;
}> {
  if (getConfiguredLiveWsBase()) {
    return { supported: true };
  }
  if (cachedLiveWsCapable !== null) {
    return cachedLiveWsCapable
      ? { supported: true }
      : {
          supported: false,
          reason:
            'Audio temps réel indisponible sur Vercel Serverless sans relais WebSocket (VITE_LIVE_WS_URL). Le chat IA et toutes les couches satellite fonctionnent normalement.',
        };
  }
  try {
    const resp = await fetch('/api/health', { signal: AbortSignal.timeout(4000) });
    if (resp.ok) {
      const data = (await resp.json()) as {
        capabilities?: { liveWebSocket?: boolean };
      };
      if (data?.capabilities?.liveWebSocket === false) {
        cachedLiveWsCapable = false;
        return {
          supported: false,
          reason:
            'Audio temps réel indisponible sur Vercel Serverless sans relais WebSocket (VITE_LIVE_WS_URL). Le chat IA et toutes les couches satellite fonctionnent normalement.',
        };
      }
    }
  } catch {
    // Allow normal WebSocket attempt if health check is unavailable
  }
  cachedLiveWsCapable = true;
  return { supported: true };
}
