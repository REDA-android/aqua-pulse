import { TtlCache } from './cache.ts';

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
  orbitTrack: Array<[number, number, number]>; // [lon, lat, altKm]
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

export interface OsintFeedResponse {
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

const quakesCache = new TtlCache<OsintQuakePoint[]>(2 * 60 * 1000, 4);
const satsCache = new TtlCache<OsintSatellitePoint[]>(60 * 1000, 4);
const flightsCache = new TtlCache<OsintAircraftPoint[]>(60 * 1000, 20);

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Orbis-Planetary-Intelligence/2.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lightweight analytical Keplerian ground-track propagation from real CelesTrak GP JSON elements.
 */
function propagateGpElement(
  gp: {
    OBJECT_NAME?: string;
    NORAD_CAT_ID?: number | string;
    INCLINATION?: number;
    RA_OF_ASC_NODE?: number;
    MEAN_ANOMALY?: number;
    MEAN_MOTION?: number;
    EPOCH?: string;
  },
  nowMs: number,
  category: OsintSatellitePoint['category']
): OsintSatellitePoint | null {
  const inc = Number(gp.INCLINATION);
  const raan0 = Number(gp.RA_OF_ASC_NODE);
  const m0 = Number(gp.MEAN_ANOMALY);
  const nRevPerDay = Number(gp.MEAN_MOTION);
  if (!Number.isFinite(inc) || !Number.isFinite(nRevPerDay) || nRevPerDay <= 0) return null;

  const epochMs = gp.EPOCH ? Date.parse(gp.EPOCH + (gp.EPOCH.endsWith('Z') ? '' : 'Z')) : nowMs;
  const dtDays = Number.isFinite(epochMs) ? (nowMs - epochMs) / 86400000 : 0;

  // Semi-major axis from Kepler's 3rd law: a = (mu / n^2)^(1/3)
  const mu = 398600.4418; // km^3 / s^2
  const nRadPerSec = (nRevPerDay * 2 * Math.PI) / 86400;
  const semiMajorKm = Math.cbrt(mu / (nRadPerSec * nRadPerSec));
  const altitudeKm = Math.max(250, Math.min(36000, Math.round(semiMajorKm - 6371)));
  const velocityKmh = Math.round(Math.sqrt(mu / semiMajorKm) * 3600);

  const sampleAtOffsetMin = (offsetMin: number): [number, number, number] => {
    const tDays = dtDays + offsetMin / 1440;
    const uDeg = ((m0 || 0) + nRevPerDay * 360 * tDays) % 360;
    const uRad = (uDeg * Math.PI) / 180;
    const incRad = (inc * Math.PI) / 180;

    // Greenwich Sidereal angle approximation + Earth rotation
    const gmstDeg = (((nowMs + offsetMin * 60000) / 86400000) * 360.98564736629 + 280.46) % 360;
    const latRad = Math.asin(Math.max(-1, Math.min(1, Math.sin(incRad) * Math.sin(uRad))));
    const lonInertialRad = Math.atan2(Math.cos(incRad) * Math.sin(uRad), Math.cos(uRad));
    let lonDeg = (((raan0 || 0) + (lonInertialRad * 180) / Math.PI - gmstDeg) % 360 + 540) % 360 - 180;
    if (!Number.isFinite(lonDeg)) lonDeg = 0;
    const latDeg = (latRad * 180) / Math.PI;
    return [Number(lonDeg.toFixed(3)), Number(latDeg.toFixed(3)), altitudeKm];
  };

  const current = sampleAtOffsetMin(0);
  const orbitTrack: Array<[number, number, number]> = [];
  const periodMin = Math.min(120, Math.round(1440 / nRevPerDay));
  const stepMin = Math.max(3, Math.round(periodMin / 24));
  for (let m = -Math.round(periodMin / 2); m <= Math.round(periodMin / 2); m += stepMin) {
    orbitTrack.push(sampleAtOffsetMin(m));
  }

  return {
    id: String(gp.NORAD_CAT_ID ?? gp.OBJECT_NAME ?? 'SAT'),
    name: String(gp.OBJECT_NAME || 'Satellite EO').trim(),
    category,
    lon: current[0],
    lat: current[1],
    altitudeKm,
    velocityKmh,
    inclinationDeg: Number(inc.toFixed(1)),
    orbitTrack,
  };
}

async function fetchLiveQuakes(): Promise<{ items: OsintQuakePoint[]; live: boolean }> {
  const cached = quakesCache.get('usgs_2.5_day');
  if (cached) return { items: cached, live: true };

  const payload = await fetchJsonWithTimeout<{
    features?: Array<{
      id?: string;
      properties?: { mag?: number; place?: string; time?: number };
      geometry?: { coordinates?: [number, number, number] };
    }>;
  }>('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson', 4500);

  if (!payload?.features) return { items: [], live: false };

  const items: OsintQuakePoint[] = payload.features
    .slice(0, 80)
    .map((f) => {
      const coords = f.geometry?.coordinates;
      if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null;
      return {
        id: String(f.id || `${coords[0]}_${coords[1]}`),
        lon: coords[0],
        lat: coords[1],
        depthKm: Number.isFinite(coords[2]) ? Math.max(0, Number(coords[2])) : 10,
        magnitude: Number.isFinite(f.properties?.mag) ? Number(f.properties?.mag) : 2.5,
        place: String(f.properties?.place || 'Zone sismique'),
        timeMs: Number(f.properties?.time || Date.now()),
      };
    })
    .filter((x): x is OsintQuakePoint => x !== null);

  quakesCache.set('usgs_2.5_day', items);
  return { items, live: true };
}

const KEY_EO_SAT_PATTERNS = [
  { match: /ISS \(ZARYA\)/i, category: 'station' as const },
  { match: /SENTINEL-2A/i, category: 'earth-obs' as const },
  { match: /SENTINEL-2B/i, category: 'earth-obs' as const },
  { match: /SENTINEL-1A/i, category: 'earth-obs' as const },
  { match: /LANDSAT 9/i, category: 'earth-obs' as const },
  { match: /LANDSAT 8/i, category: 'earth-obs' as const },
  { match: /TERRA/i, category: 'earth-obs' as const },
  { match: /AQUA/i, category: 'earth-obs' as const },
  { match: /NOAA 20|JPSS-1/i, category: 'weather' as const },
  { match: /METOP-C/i, category: 'weather' as const },
];

async function fetchLiveSatellites(): Promise<{ items: OsintSatellitePoint[]; live: boolean }> {
  const cached = satsCache.get('live_sats');
  if (cached) return { items: cached, live: true };

  const nowMs = Date.now();
  const [issRes, resourceGps] = await Promise.all([
    fetchJsonWithTimeout<{
      latitude?: number;
      longitude?: number;
      altitude?: number;
      velocity?: number;
    }>('https://api.wheretheiss.at/v1/satellites/25544', 3500),
    fetchJsonWithTimeout<
      Array<{
        OBJECT_NAME?: string;
        NORAD_CAT_ID?: number | string;
        INCLINATION?: number;
        RA_OF_ASC_NODE?: number;
        MEAN_ANOMALY?: number;
        MEAN_MOTION?: number;
        EPOCH?: string;
      }>
    >('https://celestrak.org/NORAD/elements/gp.php?GROUP=resource&FORMAT=json', 4200),
  ]);

  const items: OsintSatellitePoint[] = [];

  if (
    issRes &&
    Number.isFinite(issRes.latitude) &&
    Number.isFinite(issRes.longitude)
  ) {
    const lat = Number(issRes.latitude);
    const lon = Number(issRes.longitude);
    const altKm = Math.round(Number(issRes.altitude) || 420);
    const track: Array<[number, number, number]> = [];
    // Approximate 51.6° inclined ground track anchored at live ISS position
    const phase0 = Math.asin(Math.max(-1, Math.min(1, lat / 51.6)));
    for (let step = -12; step <= 12; step++) {
      const dPhase = step * 0.22;
      const tLat = Math.sin(phase0 + dPhase) * 51.6;
      const tLon = (((lon + step * 11.5) % 360) + 540) % 360 - 180;
      track.push([Number(tLon.toFixed(3)), Number(tLat.toFixed(3)), altKm]);
    }
    items.push({
      id: '25544',
      name: 'ISS (ZARYA)',
      category: 'station',
      lat: Number(lat.toFixed(3)),
      lon: Number(lon.toFixed(3)),
      altitudeKm: altKm,
      velocityKmh: Math.round(Number(issRes.velocity) || 27600),
      inclinationDeg: 51.6,
      orbitTrack: track,
    });
  }

  if (Array.isArray(resourceGps)) {
    for (const pattern of KEY_EO_SAT_PATTERNS) {
      if (pattern.category === 'station' && items.some((s) => s.id === '25544')) continue;
      const gp = resourceGps.find((g) => g.OBJECT_NAME && pattern.match.test(g.OBJECT_NAME));
      if (!gp) continue;
      const propagated = propagateGpElement(gp, nowMs, pattern.category);
      if (propagated) items.push(propagated);
    }
  }

  if (items.length > 0) {
    satsCache.set('live_sats', items);
    return { items, live: true };
  }
  return { items: [], live: false };
}

async function fetchLiveAircraftNear(
  lat: number,
  lon: number
): Promise<{ items: OsintAircraftPoint[]; live: boolean }> {
  const bucketLat = Math.round(lat / 2) * 2;
  const bucketLon = Math.round(lon / 2) * 2;
  const cacheKey = `opensky_${bucketLat}_${bucketLon}`;
  const cached = flightsCache.get(cacheKey);
  if (cached) return { items: cached, live: true };

  const lamin = Math.max(-85, lat - 4.5).toFixed(2);
  const lamax = Math.min(85, lat + 4.5).toFixed(2);
  const lomin = Math.max(-180, lon - 5.5).toFixed(2);
  const lomax = Math.min(180, lon + 5.5).toFixed(2);

  const url = `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`;
  const payload = await fetchJsonWithTimeout<{ states?: Array<Array<unknown>> | null }>(url, 3800);
  if (!payload || !Array.isArray(payload.states)) {
    return { items: [], live: false };
  }

  const items: OsintAircraftPoint[] = payload.states
    .slice(0, 60)
    .map((s) => {
      const aLon = Number(s[5]);
      const aLat = Number(s[6]);
      if (!Number.isFinite(aLon) || !Number.isFinite(aLat)) return null;
      return {
        icao24: String(s[0] || ''),
        callsign: String(s[1] || s[0] || 'VOL').trim(),
        lon: aLon,
        lat: aLat,
        altitudeM: Number.isFinite(Number(s[7])) ? Math.max(0, Math.round(Number(s[7]))) : 9000,
        velocityMs: Number.isFinite(Number(s[9])) ? Math.round(Number(s[9])) : 220,
        headingDeg: Number.isFinite(Number(s[10])) ? Math.round(Number(s[10])) : 0,
      };
    })
    .filter((x): x is OsintAircraftPoint => x !== null);

  flightsCache.set(cacheKey, items);
  return { items, live: true };
}

export async function fetchLiveOsintFeed(
  lat: number,
  lon: number
): Promise<OsintFeedResponse> {
  const [quakesRes, satsRes, flightsRes] = await Promise.all([
    fetchLiveQuakes(),
    fetchLiveSatellites(),
    fetchLiveAircraftNear(lat, lon),
  ]);

  return {
    timestamp: new Date().toISOString(),
    center: { lat, lon },
    quakes: quakesRes.items,
    satellites: satsRes.items,
    aircraft: flightsRes.items,
    sources: {
      usgs: quakesRes.live ? 'live' : 'unavailable',
      satellites: satsRes.live ? 'live' : 'unavailable',
      opensky: flightsRes.live ? 'live' : 'unavailable',
    },
  };
}
