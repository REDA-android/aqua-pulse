import { TtlCache } from './cache.ts';

export interface SoilGridsSummary {
  status: 'live' | 'unavailable';
  source: string;
  depth_label: string;
  ph_h2o: number | null;
  clay_pct: number | null;
  sand_pct: number | null;
  silt_pct: number | null;
  organic_carbon_g_kg: number | null;
  nitrogen_g_kg: number | null;
  subsoil_ph_h2o: number | null;
  texture_class: string | null;
  note?: string;
}

export interface SeismicEventItem {
  id: string;
  magnitude: number;
  place: string;
  date: string;
  depth_km: number | null;
  distance_km: number;
  url: string | null;
}

export interface UsgsSeismicSummary {
  status: 'live' | 'unavailable';
  source: string;
  radius_km: number;
  window_days: number;
  event_count: number;
  max_magnitude: number | null;
  events: SeismicEventItem[];
  note?: string;
}

export interface GbifSpeciesItem {
  scientific_name: string;
  kingdom: string;
  family: string | null;
  year: number | null;
  occurrence_url: string;
}

export interface GbifBiodiversitySummary {
  status: 'live' | 'unavailable';
  source: string;
  total_occurrences: number;
  distinct_species_sampled: number;
  kingdom_counts: {
    plantae: number;
    animalia: number;
    fungi: number;
    other: number;
  };
  top_species: GbifSpeciesItem[];
  note?: string;
}

export interface CopernicusSceneItem {
  mission: 'Sentinel-2' | 'Sentinel-1';
  mode: 'Optique' | 'Radar SAR';
  id: string;
  date: string;
  cloud_cover_pct: number | null;
  platform: string | null;
}

export interface CopernicusEsaSummary {
  status: 'live' | 'unavailable';
  source: string;
  latest_optical: CopernicusSceneItem | null;
  latest_radar: CopernicusSceneItem | null;
  recent_count: number;
  note?: string;
}

export interface OpenMeteoSoilDepths {
  status: 'live' | 'unavailable';
  source: string;
  temp_0cm_c: number | null;
  temp_18cm_c: number | null;
  moisture_0_1cm: number | null;
  moisture_9_27cm: number | null;
  moisture_27_81cm: number | null;
}

export interface EarthScienceProfile {
  coordinates: {
    latitude: number;
    longitude: number;
  };
  fetched_at: string;
  soilgrids: SoilGridsSummary;
  soil_depths: OpenMeteoSoilDepths;
  usgs_seismic: UsgsSeismicSummary;
  gbif_biodiversity: GbifBiodiversitySummary;
  copernicus_esa: CopernicusEsaSummary;
}

const earthScienceCache = new TtlCache<EarthScienceProfile>(30 * 60 * 1000, 150);

const ROUND1 = (n: number) => Math.round(n * 10) / 10;
const ROUND2 = (n: number) => Math.round(n * 100) / 100;

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return ROUND1(2 * R * Math.asin(Math.min(1, Math.sqrt(a))));
}

/**
 * Classifies USDA/French soil texture from clay, silt, and sand percentages (0-100).
 */
export function classifySoilTextureFr(
  clayPct: number | null,
  siltPct: number | null,
  sandPct: number | null
): string | null {
  if (clayPct === null || siltPct === null || sandPct === null) return null;
  const total = clayPct + siltPct + sandPct;
  if (total <= 0) return null;

  const clay = (clayPct / total) * 100;
  const silt = (siltPct / total) * 100;
  const sand = (sandPct / total) * 100;

  if (clay >= 40) {
    if (silt >= 40) return 'Argile limoneuse';
    if (sand >= 45) return 'Argile sableuse';
    return 'Argileux';
  }
  if (clay >= 27) {
    if (sand >= 45) return 'Limon argilo-sableux';
    if (sand <= 20) return 'Limon argileux fin';
    return 'Limon argileux';
  }
  if (silt >= 80 && clay < 12) return 'Limon pur';
  if (silt >= 50) return 'Limoneux';
  if (sand >= 85 && silt + 1.5 * clay < 15) return 'Sableux';
  if (sand >= 70 && silt + 2 * clay < 30) return 'Sable limoneux';
  if (sand >= 52 || (clay < 7 && silt < 50 && sand >= 43)) return 'Limon sableux';
  return 'Limon équilibré';
}

export function parseSoilGridsResponse(raw: unknown): SoilGridsSummary {
  const base: SoilGridsSummary = {
    status: 'unavailable',
    source: 'ISRIC SoilGrids v2.0',
    depth_label: '0–5 cm',
    ph_h2o: null,
    clay_pct: null,
    sand_pct: null,
    silt_pct: null,
    organic_carbon_g_kg: null,
    nitrogen_g_kg: null,
    subsoil_ph_h2o: null,
    texture_class: null,
  };

  if (!raw || typeof raw !== 'object') {
    return { ...base, note: 'Réponse SoilGrids vide.' };
  }

  const root = raw as Record<string, unknown>;
  const props = root.properties as Record<string, unknown> | undefined;
  const layers = Array.isArray(props?.layers) ? props.layers : [];
  if (layers.length === 0) {
    return { ...base, note: 'Aucune couche pédologique (zone marine ou hors couverture).' };
  }

  const getLayerVal = (layerName: string, depthLabel: string): number | null => {
    const layer = layers.find(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && (item as Record<string, unknown>).name === layerName
    );
    if (!layer || !Array.isArray(layer.depths)) return null;
    const depth = layer.depths.find(
      (d): d is Record<string, unknown> =>
        Boolean(d) && typeof d === 'object' && (d as Record<string, unknown>).label === depthLabel
    );
    const values = depth?.values as Record<string, unknown> | undefined;
    const mean = values?.mean;
    return typeof mean === 'number' && Number.isFinite(mean) ? mean : null;
  };

  const phRaw = getLayerVal('phh2o', '0-5cm');
  const subsoilPhRaw = getLayerVal('phh2o', '15-30cm');
  const clayRaw = getLayerVal('clay', '0-5cm');
  const sandRaw = getLayerVal('sand', '0-5cm');
  const siltRaw = getLayerVal('silt', '0-5cm');
  const socRaw = getLayerVal('soc', '0-5cm');
  const nitrogenRaw = getLayerVal('nitrogen', '0-5cm');

  const ph = phRaw !== null ? ROUND1(phRaw / 10) : null;
  const subsoilPh = subsoilPhRaw !== null ? ROUND1(subsoilPhRaw / 10) : null;
  const clayPct = clayRaw !== null ? ROUND1(clayRaw / 10) : null;
  const sandPct = sandRaw !== null ? ROUND1(sandRaw / 10) : null;
  const siltPct = siltRaw !== null ? ROUND1(siltRaw / 10) : null;
  const soc = socRaw !== null ? ROUND1(socRaw / 10) : null;
  const nitrogen = nitrogenRaw !== null ? ROUND2(nitrogenRaw / 100) : null;

  const hasAnyMetric =
    ph !== null || clayPct !== null || sandPct !== null || siltPct !== null || soc !== null;

  if (!hasAnyMetric) {
    return {
      ...base,
      note: 'Pas de sol mesurable à ces coordonnées (océan, glacier ou zone urbaine dense).',
    };
  }

  return {
    status: 'live',
    source: 'ISRIC SoilGrids v2.0',
    depth_label: '0–5 cm',
    ph_h2o: ph,
    clay_pct: clayPct,
    sand_pct: sandPct,
    silt_pct: siltPct,
    organic_carbon_g_kg: soc,
    nitrogen_g_kg: nitrogen,
    subsoil_ph_h2o: subsoilPh,
    texture_class: classifySoilTextureFr(clayPct, siltPct, sandPct),
  };
}

export function parseUsgsEarthquakesResponse(
  raw: unknown,
  lat: number,
  lon: number,
  radiusKm = 250,
  windowDays = 365
): UsgsSeismicSummary {
  const base: UsgsSeismicSummary = {
    status: 'unavailable',
    source: 'USGS Earthquake Hazards API',
    radius_km: radiusKm,
    window_days: windowDays,
    event_count: 0,
    max_magnitude: null,
    events: [],
  };

  if (!raw || typeof raw !== 'object') {
    return { ...base, note: 'Flux USGS indisponible.' };
  }

  const root = raw as Record<string, unknown>;
  const features = Array.isArray(root.features) ? root.features : [];
  const events: SeismicEventItem[] = [];

  for (const feat of features) {
    if (!feat || typeof feat !== 'object') continue;
    const f = feat as Record<string, unknown>;
    const props = (f.properties ?? {}) as Record<string, unknown>;
    const geom = (f.geometry ?? {}) as Record<string, unknown>;
    const coords = Array.isArray(geom.coordinates) ? geom.coordinates : [];

    const mag = typeof props.mag === 'number' && Number.isFinite(props.mag) ? ROUND1(props.mag) : null;
    if (mag === null) continue;

    const evLon = typeof coords[0] === 'number' ? coords[0] : lon;
    const evLat = typeof coords[1] === 'number' ? coords[1] : lat;
    const depthKm =
      typeof coords[2] === 'number' && Number.isFinite(coords[2]) ? ROUND1(coords[2]) : null;
    const ts = typeof props.time === 'number' ? props.time : Date.now();
    const date = new Date(ts).toISOString().slice(0, 10);

    events.push({
      id: typeof f.id === 'string' ? f.id : `${ts}-${mag}`,
      magnitude: mag,
      place: typeof props.place === 'string' && props.place.trim() ? props.place.trim() : 'Événement USGS',
      date,
      depth_km: depthKm,
      distance_km: haversineDistanceKm(lat, lon, evLat, evLon),
      url: typeof props.url === 'string' && props.url.startsWith('http') ? props.url : null,
    });
  }

  const maxMagnitude =
    events.length > 0 ? Math.max(...events.map((ev) => ev.magnitude)) : null;

  return {
    status: 'live',
    source: 'USGS Earthquake Hazards API',
    radius_km: radiusKm,
    window_days: windowDays,
    event_count: events.length,
    max_magnitude: maxMagnitude,
    events: events.slice(0, 5),
  };
}

export function parseGbifOccurrencesResponse(raw: unknown): GbifBiodiversitySummary {
  const base: GbifBiodiversitySummary = {
    status: 'unavailable',
    source: 'GBIF Global Biodiversity API',
    total_occurrences: 0,
    distinct_species_sampled: 0,
    kingdom_counts: { plantae: 0, animalia: 0, fungi: 0, other: 0 },
    top_species: [],
  };

  if (!raw || typeof raw !== 'object') {
    return { ...base, note: 'Flux GBIF indisponible.' };
  }

  const root = raw as Record<string, unknown>;
  const total = typeof root.count === 'number' && Number.isFinite(root.count) ? root.count : 0;
  const results = Array.isArray(root.results) ? root.results : [];

  const seenSpecies = new Set<string>();
  const kingdomCounts = { plantae: 0, animalia: 0, fungi: 0, other: 0 };
  const topSpecies: GbifSpeciesItem[] = [];

  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawName =
      (typeof rec.species === 'string' && rec.species.trim()) ||
      (typeof rec.scientificName === 'string' && rec.scientificName.trim()) ||
      '';
    if (!rawName) continue;

    const dedupeKey = String(rec.speciesKey ?? rawName.toLowerCase());
    if (seenSpecies.has(dedupeKey)) continue;
    seenSpecies.add(dedupeKey);

    const kingdom =
      typeof rec.kingdom === 'string' && rec.kingdom.trim() ? rec.kingdom.trim() : 'Autre';
    const kLower = kingdom.toLowerCase();
    if (kLower === 'plantae') kingdomCounts.plantae += 1;
    else if (kLower === 'animalia') kingdomCounts.animalia += 1;
    else if (kLower === 'fungi') kingdomCounts.fungi += 1;
    else kingdomCounts.other += 1;

    if (topSpecies.length < 6) {
      const occKey = typeof rec.key === 'number' || typeof rec.key === 'string' ? rec.key : null;
      const speciesKey =
        typeof rec.speciesKey === 'number' || typeof rec.speciesKey === 'string'
          ? rec.speciesKey
          : null;
      const url = speciesKey
        ? `https://www.gbif.org/species/${speciesKey}`
        : occKey
        ? `https://www.gbif.org/occurrence/${occKey}`
        : 'https://www.gbif.org/';

      topSpecies.push({
        scientific_name: rawName,
        kingdom,
        family: typeof rec.family === 'string' && rec.family.trim() ? rec.family.trim() : null,
        year: typeof rec.year === 'number' && Number.isFinite(rec.year) ? rec.year : null,
        occurrence_url: url,
      });
    }
  }

  return {
    status: 'live',
    source: 'GBIF Global Biodiversity API',
    total_occurrences: total,
    distinct_species_sampled: seenSpecies.size,
    kingdom_counts: kingdomCounts,
    top_species: topSpecies,
  };
}

function parseCopernicusFeature(
  feat: unknown,
  fallbackMission: 'Sentinel-2' | 'Sentinel-1'
): CopernicusSceneItem | null {
  if (!feat || typeof feat !== 'object') return null;
  const f = feat as Record<string, unknown>;
  const props = (f.properties ?? {}) as Record<string, unknown>;
  const collection = typeof f.collection === 'string' ? f.collection.toLowerCase() : '';
  const id = typeof f.id === 'string' ? f.id : typeof f.Name === 'string' ? f.Name : '';
  if (!id) return null;

  const isRadar =
    collection.includes('sentinel-1') || id.toUpperCase().startsWith('S1') || fallbackMission === 'Sentinel-1';
  const mission: 'Sentinel-2' | 'Sentinel-1' = isRadar ? 'Sentinel-1' : 'Sentinel-2';
  const mode: 'Optique' | 'Radar SAR' = isRadar ? 'Radar SAR' : 'Optique';

  const rawDt =
    (typeof props.datetime === 'string' && props.datetime) ||
    (typeof (f.ContentDate as Record<string, unknown> | undefined)?.Start === 'string' &&
      ((f.ContentDate as Record<string, unknown>).Start as string)) ||
    '';
  const date = rawDt ? rawDt.slice(0, 10) : 'Récent';

  const rawCloud = props['eo:cloud_cover'];
  const cloudCover =
    typeof rawCloud === 'number' && Number.isFinite(rawCloud) ? ROUND1(rawCloud) : null;

  const platform =
    typeof props.platform === 'string' && props.platform.trim()
      ? props.platform.trim().toUpperCase()
      : id.slice(0, 3).toUpperCase() || null;

  return {
    mission,
    mode,
    id,
    date,
    cloud_cover_pct: cloudCover,
    platform,
  };
}

export function parseCopernicusStacResponses(
  s2Raw: unknown,
  s1Raw: unknown
): CopernicusEsaSummary {
  const extractList = (raw: unknown): unknown[] => {
    if (!raw || typeof raw !== 'object') return [];
    const rec = raw as Record<string, unknown>;
    if (Array.isArray(rec.features)) return rec.features;
    if (Array.isArray(rec.value)) return rec.value;
    return [];
  };

  const s2List = extractList(s2Raw);
  const s1List = extractList(s1Raw);

  const latestOptical = s2List.length > 0 ? parseCopernicusFeature(s2List[0], 'Sentinel-2') : null;
  const latestRadar = s1List.length > 0 ? parseCopernicusFeature(s1List[0], 'Sentinel-1') : null;

  if (!latestOptical && !latestRadar) {
    return {
      status: 'unavailable',
      source: 'ESA Copernicus Data Space Ecosystem',
      latest_optical: null,
      latest_radar: null,
      recent_count: 0,
      note: 'Catalogue Copernicus temporairement indisponible ou aucune scène récente.',
    };
  }

  return {
    status: 'live',
    source: 'ESA Copernicus Data Space Ecosystem',
    latest_optical: latestOptical,
    latest_radar: latestRadar,
    recent_count: s2List.length + s1List.length,
  };
}

async function fetchSoilGridsLive(lat: number, lon: number): Promise<SoilGridsSummary> {
  const qs = new URLSearchParams({
    lat: lat.toFixed(5),
    lon: lon.toFixed(5),
  });
  for (const prop of ['phh2o', 'clay', 'sand', 'silt', 'soc', 'nitrogen']) {
    qs.append('property', prop);
  }
  qs.append('depth', '0-5cm');
  qs.append('depth', '15-30cm');
  qs.append('value', 'mean');

  const res = await fetch(`https://rest.isric.org/soilgrids/v2.0/properties/query?${qs.toString()}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE/2.0' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`SoilGrids HTTP ${res.status}`);
  }
  const data = await res.json();
  return parseSoilGridsResponse(data);
}

export function parseOpenMeteoSoilDepths(raw: unknown): OpenMeteoSoilDepths {
  const base: OpenMeteoSoilDepths = {
    status: 'unavailable',
    source: 'Open-Meteo Multi-Depth Soil',
    temp_0cm_c: null,
    temp_18cm_c: null,
    moisture_0_1cm: null,
    moisture_9_27cm: null,
    moisture_27_81cm: null,
  };
  if (!raw || typeof raw !== 'object') return base;
  const hourly = (raw as Record<string, unknown>).hourly as Record<string, unknown> | undefined;
  if (!hourly || typeof hourly !== 'object') return base;

  const avg = (key: string, digits = 1): number | null => {
    const arr = hourly[key];
    if (!Array.isArray(arr)) return null;
    const nums = arr.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (nums.length === 0) return null;
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    const factor = 10 ** digits;
    return Math.round(mean * factor) / factor;
  };

  const t0 = avg('soil_temperature_0cm', 1);
  const t18 = avg('soil_temperature_18cm', 1);
  const m0 = avg('soil_moisture_0_to_1cm', 3);
  const m9 = avg('soil_moisture_9_to_27cm', 3);
  const m27 = avg('soil_moisture_27_to_81cm', 3);

  if (t0 === null && m0 === null && m9 === null && m27 === null) return base;

  return {
    status: 'live',
    source: 'Open-Meteo Multi-Depth Soil',
    temp_0cm_c: t0,
    temp_18cm_c: t18,
    moisture_0_1cm: m0,
    moisture_9_27cm: m9,
    moisture_27_81cm: m27,
  };
}

async function fetchOpenMeteoSoilDepthsLive(lat: number, lon: number): Promise<OpenMeteoSoilDepths> {
  const qs = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly:
      'soil_temperature_0cm,soil_temperature_18cm,soil_moisture_0_to_1cm,soil_moisture_9_to_27cm,soil_moisture_27_to_81cm',
    forecast_days: '1',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${qs.toString()}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE/2.0' },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) {
    throw new Error(`Open-Meteo Soil HTTP ${res.status}`);
  }
  return parseOpenMeteoSoilDepths(await res.json());
}

async function fetchUsgsSeismicLive(lat: number, lon: number): Promise<UsgsSeismicSummary> {
  const radiusKm = 250;
  const windowDays = 1095;
  const startDate = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const qs = new URLSearchParams({
    format: 'geojson',
    latitude: lat.toFixed(5),
    longitude: lon.toFixed(5),
    maxradiuskm: String(radiusKm),
    minmagnitude: '2.5',
    starttime: startDate,
    limit: '10',
    orderby: 'time',
  });

  const res = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?${qs.toString()}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE/2.0' },
    signal: AbortSignal.timeout(7500),
  });
  if (!res.ok) {
    throw new Error(`USGS HTTP ${res.status}`);
  }
  const data = await res.json();
  return parseUsgsEarthquakesResponse(data, lat, lon, radiusKm, windowDays);
}

async function fetchGbifLive(lat: number, lon: number): Promise<GbifBiodiversitySummary> {
  const delta = 0.25;
  const minLat = Math.max(-90, lat - delta).toFixed(4);
  const maxLat = Math.min(90, lat + delta).toFixed(4);
  const minLon = Math.max(-180, lon - delta).toFixed(4);
  const maxLon = Math.min(180, lon + delta).toFixed(4);

  const qs = new URLSearchParams({
    decimalLatitude: `${minLat},${maxLat}`,
    decimalLongitude: `${minLon},${maxLon}`,
    hasCoordinate: 'true',
    limit: '35',
  });

  const res = await fetch(`https://api.gbif.org/v1/occurrence/search?${qs.toString()}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE/2.0' },
    signal: AbortSignal.timeout(7500),
  });
  if (!res.ok) {
    throw new Error(`GBIF HTTP ${res.status}`);
  }
  const data = await res.json();
  return parseGbifOccurrencesResponse(data);
}

async function queryCopernicusCollection(
  collection: 'sentinel-2-l2a' | 'sentinel-1-grd',
  lat: number,
  lon: number
): Promise<unknown> {
  const startDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const endDate = new Date().toISOString();

  // Official Copernicus Data Space Ecosystem STAC API (free, no key required)
  const stacRes = await fetch('https://stac.dataspace.copernicus.eu/v1/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/geo+json, application/json',
      'User-Agent': 'AQUA-PULSE/2.0',
    },
    body: JSON.stringify({
      collections: [collection],
      intersects: {
        type: 'Point',
        coordinates: [lon, lat],
      },
      datetime: `${startDate}/${endDate}`,
      limit: 3,
    }),
    signal: AbortSignal.timeout(7500),
  });

  if (stacRes.ok) {
    return stacRes.json();
  }

  // Fallback to official Copernicus OData Catalogue if STAC endpoint is busy
  const colName = collection === 'sentinel-2-l2a' ? 'SENTINEL-2' : 'SENTINEL-1';
  const filter = `Collection/Name eq '${colName}' and OData.CSC.Intersects(area=geography'SRID=4326;POINT(${lon.toFixed(4)} ${lat.toFixed(4)})')`;
  const odataUrl = `https://catalogue.dataspace.copernicus.eu/odata/v1/Products?$filter=${encodeURIComponent(
    filter
  )}&$orderby=ContentDate/Start desc&$top=3`;
  const odataRes = await fetch(odataUrl, {
    headers: { Accept: 'application/json', 'User-Agent': 'AQUA-PULSE/2.0' },
    signal: AbortSignal.timeout(7500),
  });
  if (!odataRes.ok) {
    throw new Error(`Copernicus HTTP ${odataRes.status}`);
  }
  return odataRes.json();
}

async function fetchCopernicusLive(lat: number, lon: number): Promise<CopernicusEsaSummary> {
  const [s2Res, s1Res] = await Promise.allSettled([
    queryCopernicusCollection('sentinel-2-l2a', lat, lon),
    queryCopernicusCollection('sentinel-1-grd', lat, lon),
  ]);

  const s2Raw = s2Res.status === 'fulfilled' ? s2Res.value : null;
  const s1Raw = s1Res.status === 'fulfilled' ? s1Res.value : null;

  return parseCopernicusStacResponses(s2Raw, s1Raw);
}

/**
 * Fetches live multi-disciplinary Earth Science data (SoilGrids, USGS Seismic, GBIF Biodiversity,
 * Copernicus ESA Sentinel-1 & Sentinel-2) in parallel with graceful degradation per API.
 */
export async function fetchEarthScienceProfile(
  lat: number,
  lon: number
): Promise<EarthScienceProfile> {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  return earthScienceCache.getOrCompute(cacheKey, async () => {
    const [soilRes, soilDepthsRes, usgsRes, gbifRes, copernicusRes] = await Promise.allSettled([
      fetchSoilGridsLive(lat, lon),
      fetchOpenMeteoSoilDepthsLive(lat, lon),
      fetchUsgsSeismicLive(lat, lon),
      fetchGbifLive(lat, lon),
      fetchCopernicusLive(lat, lon),
    ]);

    const soilgrids: SoilGridsSummary =
      soilRes.status === 'fulfilled'
        ? soilRes.value
        : {
            status: 'unavailable',
            source: 'ISRIC SoilGrids v2.0',
            depth_label: '0–5 cm',
            ph_h2o: null,
            clay_pct: null,
            sand_pct: null,
            silt_pct: null,
            organic_carbon_g_kg: null,
            nitrogen_g_kg: null,
            subsoil_ph_h2o: null,
            texture_class: null,
            note: 'ISRIC SoilGrids (pH/texture) temporairement saturé côté serveur.',
          };

    const soil_depths: OpenMeteoSoilDepths =
      soilDepthsRes.status === 'fulfilled'
        ? soilDepthsRes.value
        : {
            status: 'unavailable',
            source: 'Open-Meteo Multi-Depth Soil',
            temp_0cm_c: null,
            temp_18cm_c: null,
            moisture_0_1cm: null,
            moisture_9_27cm: null,
            moisture_27_81cm: null,
          };

    const usgs_seismic: UsgsSeismicSummary =
      usgsRes.status === 'fulfilled'
        ? usgsRes.value
        : {
            status: 'unavailable',
            source: 'USGS Earthquake Hazards API',
            radius_km: 250,
            window_days: 1095,
            event_count: 0,
            max_magnitude: null,
            events: [],
            note: 'API USGS Earthquake temporairement indisponible.',
          };

    const gbif_biodiversity: GbifBiodiversitySummary =
      gbifRes.status === 'fulfilled'
        ? gbifRes.value
        : {
            status: 'unavailable',
            source: 'GBIF Global Biodiversity API',
            total_occurrences: 0,
            distinct_species_sampled: 0,
            kingdom_counts: { plantae: 0, animalia: 0, fungi: 0, other: 0 },
            top_species: [],
            note: 'API GBIF temporairement indisponible.',
          };

    const copernicus_esa: CopernicusEsaSummary =
      copernicusRes.status === 'fulfilled'
        ? copernicusRes.value
        : {
            status: 'unavailable',
            source: 'ESA Copernicus Data Space Ecosystem',
            latest_optical: null,
            latest_radar: null,
            recent_count: 0,
            note: 'Catalogue ESA Copernicus temporairement indisponible.',
          };

    return {
      coordinates: { latitude: lat, longitude: lon },
      fetched_at: new Date().toISOString(),
      soilgrids,
      soil_depths,
      usgs_seismic,
      gbif_biodiversity,
      copernicus_esa,
    };
  });
}
