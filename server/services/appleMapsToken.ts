import { TtlCache } from './cache.ts';

export interface AppleMapsTokenPayload {
  active: boolean;
  satelliteUrl: string | null;
  hybridUrl: string | null;
  fetchedAt: string;
}

const UPSTREAM_TOKEN_URL = 'https://world-map-leaflet.vercel.app/api/token';
const tokenCache = new TtlCache<AppleMapsTokenPayload>(8 * 60 * 1000, 2);
let inflight: Promise<AppleMapsTokenPayload> | null = null;

function isSafeAppleTileTemplate(raw: unknown, allowedHost: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  // Temporarily replace Leaflet placeholders to parse with WHATWG URL
  const probe = trimmed.replace(/\{[zxy]\}/gi, '1');
  try {
    const parsed = new URL(probe);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== allowedHost) return null;
    if (!parsed.searchParams.get('accessKey')) return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function parseAppleTokenPayload(raw: unknown): AppleMapsTokenPayload {
  const nowIso = new Date().toISOString();
  if (!raw || typeof raw !== 'object') {
    return { active: false, satelliteUrl: null, hybridUrl: null, fetchedAt: nowIso };
  }
  const obj = raw as Record<string, unknown>;
  const satelliteUrl = isSafeAppleTileTemplate(obj.satelliteUrl, 'sat-cdn.apple-mapkit.com');
  const hybridUrl = isSafeAppleTileTemplate(obj.hybridUrl, 'cdn.apple-mapkit.com');
  if (!satelliteUrl) {
    return { active: false, satelliteUrl: null, hybridUrl: null, fetchedAt: nowIso };
  }
  return {
    active: true,
    satelliteUrl,
    hybridUrl,
    fetchedAt: nowIso,
  };
}

export async function getAppleMapsToken(forceRefresh = false): Promise<AppleMapsTokenPayload> {
  if (!forceRefresh) {
    const cached = tokenCache.get('apple_4k');
    if (cached && cached.active) {
      return cached;
    }
  }
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const resp = await fetch(UPSTREAM_TOKEN_URL, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });
      if (!resp.ok) {
        return { active: false, satelliteUrl: null, hybridUrl: null, fetchedAt: new Date().toISOString() };
      }
      const data = await resp.json();
      const parsed = parseAppleTokenPayload(data);
      if (parsed.active) {
        tokenCache.set('apple_4k', parsed);
      }
      return parsed;
    } catch {
      return { active: false, satelliteUrl: null, hybridUrl: null, fetchedAt: new Date().toISOString() };
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}
