/**
 * Pure coordinate parsing and geological/planetary formation lookup utilities
 * for the Orbis quick-search popover and omni-search bar.
 */

export interface ParsedCoordinates {
  latitude: number;
  longitude: number;
  formatted: string;
  label: string;
}

export interface GeologicalFormationPreset {
  id: string;
  name: string;
  region: string;
  category: string;
  latitude: number;
  longitude: number;
  keywords: string[];
}

export const GEOLOGICAL_FORMATIONS: readonly GeologicalFormationPreset[] = [
  {
    id: 'richat',
    name: 'Structure de Richat',
    region: 'Adrar, Mauritanie',
    category: 'Dôme géologique',
    latitude: 21.124,
    longitude: -11.402,
    keywords: ['oeil du sahara', 'eye of sahara', 'anticlinal', 'guelb', 'mauritanie'],
  },
  {
    id: 'toubkal-atlas',
    name: 'Haut Atlas · Jbel Toubkal',
    region: 'Maroc',
    category: 'Chaîne tectonique',
    latitude: 31.0592,
    longitude: -7.9158,
    keywords: ['atlas', 'maroc', 'orogenese', 'socle', 'granite', 'alpin'],
  },
  {
    id: 'anti-atlas-kerdous',
    name: 'Anti-Atlas · Boutonnière Kerdous',
    region: 'Tafraout, Maroc',
    category: 'Socle précambrien',
    latitude: 29.5514,
    longitude: -9.3318,
    keywords: ['anti-atlas', 'tafraout', 'quartzite', 'granite', 'precambrien'],
  },
  {
    id: 'ouarzazate-basin',
    name: 'Bassin d’Ouarzazate',
    region: 'Drâa-Tafilalet, Maroc',
    category: 'Bassin sédimentaire',
    latitude: 30.9335,
    longitude: -6.937,
    keywords: ['ouarzazate', 'sedimentaire', 'chevauchement', 'atlas'],
  },
  {
    id: 'grand-canyon',
    name: 'Grand Canyon · Plateau Colorado',
    region: 'Arizona, États-Unis',
    category: 'Stratigraphie',
    latitude: 36.1069,
    longitude: -112.1129,
    keywords: ['canyon', 'strates', 'paleozoique', 'colorado', 'erosion'],
  },
  {
    id: 'dallol-rift',
    name: 'Rift Est-Africain · Dallol',
    region: 'Afar, Éthiopie',
    category: 'Rift & géothermie',
    latitude: 14.2417,
    longitude: 40.3,
    keywords: ['afar', 'rift', 'volcan', 'evaporites', 'tectonique', 'plaque'],
  },
  {
    id: 'hoggar-atakor',
    name: 'Massif du Hoggar · Atakor',
    region: 'Tamanrasset, Algérie',
    category: 'Bouclier volcanique',
    latitude: 23.285,
    longitude: 5.533,
    keywords: ['hoggar', 'ahaggar', 'basalte', 'phonolite', 'sahara'],
  },
  {
    id: 'barringer-crater',
    name: 'Cratère Barringer (Meteor)',
    region: 'Arizona, États-Unis',
    category: 'Cratère d’impact',
    latitude: 35.0272,
    longitude: -111.0225,
    keywords: ['cratere', 'impact', 'meteorite', 'breche'],
  },
  {
    id: 'etna-volcano',
    name: 'Mont Etna',
    region: 'Sicile, Italie',
    category: 'Stratovolcan actif',
    latitude: 37.751,
    longitude: 14.9934,
    keywords: ['volcan', 'lave', 'magma', 'subduction', 'basalte'],
  },
  {
    id: 'thingvellir-rift',
    name: 'Faille de Þingvellir',
    region: 'Islande',
    category: 'Dorsale divergente',
    latitude: 64.2559,
    longitude: -21.1297,
    keywords: ['dorsale', 'faille', 'islande', 'basalte', 'plaques'],
  },
];

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function isValidLatLon(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export function formatCoordinates(lat: number, lon: number): string {
  return `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
}

function parseDmsPair(trimmed: string): ParsedCoordinates | null {
  const dmsRegex =
    /(-?\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*["″]?\s*)?([NSns])[\s,;\/]+(-?\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*["″]?\s*)?([EWew])/;
  const m = trimmed.match(dmsRegex);
  if (!m) return null;

  const latDeg = Math.abs(Number(m[1]));
  const latMin = Number(m[2]);
  const latSec = m[3] ? Number(m[3].replace(',', '.')) : 0;
  const latDir = m[4].toUpperCase();

  const lonDeg = Math.abs(Number(m[5]));
  const lonMin = Number(m[6]);
  const lonSec = m[7] ? Number(m[7].replace(',', '.')) : 0;
  const lonDir = m[8].toUpperCase();

  if (latMin >= 60 || latSec >= 60 || lonMin >= 60 || lonSec >= 60) {
    return null;
  }

  let lat = latDeg + latMin / 60 + latSec / 3600;
  let lon = lonDeg + lonMin / 60 + lonSec / 3600;
  if (latDir === 'S') lat = -lat;
  if (lonDir === 'W') lon = -lon;

  if (!isValidLatLon(lat, lon)) return null;
  const formatted = formatCoordinates(lat, lon);
  return { latitude: lat, longitude: lon, formatted, label: `Coordonnées ${formatted}` };
}

/**
 * Parses decimal, labeled, cardinal, or DMS coordinate pairs.
 * Returns null if the input does not represent a valid WGS84 coordinate pair.
 */
export function parseCoordinatesInput(raw: string): ParsedCoordinates | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 96) return null;

  const dms = parseDmsPair(trimmed);
  if (dms) return dms;

  // Guard against ISO dates like 2026-12-09
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed)) {
    return null;
  }

  // Strip optional lat/lon labels & degree signs while preserving cardinal letters & separators
  const cleaned = trimmed
    .replace(/\b(lat(?:itude)?|lon(?:gitude)?|lng)\s*[:=]\s*/gi, '')
    .replace(/°/g, ' ')
    .trim();

  // Match two numeric tokens with optional leading sign and optional trailing N/S/E/W
  const decRegex =
    /^([+-]?\d{1,3}(?:\.\d+)?)\s*([NSns])?(?:\s*[,;/]\s*|\s+)([+-]?\d{1,3}(?:\.\d+)?)\s*([EWew])?$/;
  const match = cleaned.match(decRegex);
  if (!match) return null;

  let lat = Number(match[1]);
  const latHem = match[2]?.toUpperCase();
  let lon = Number(match[3]);
  const lonHem = match[4]?.toUpperCase();

  // Require explicit decimal point, negative sign, degree/hemisphere marker, or comma/semicolon/slash
  // so plain pairs like "Sentinel 2" or "2024 2025" aren't misread, unless clearly separated
  const hasExplicitGeoCue =
    trimmed.includes(',') ||
    trimmed.includes(';') ||
    trimmed.includes('/') ||
    trimmed.includes('°') ||
    trimmed.includes('.') ||
    Boolean(latHem) ||
    Boolean(lonHem) ||
    /\b(lat|lon|lng)\b/i.test(trimmed) ||
    lat < 0 ||
    lon < 0;

  if (!hasExplicitGeoCue) {
    return null;
  }

  if (latHem === 'S') lat = -Math.abs(lat);
  if (latHem === 'N') lat = Math.abs(lat);
  if (lonHem === 'W') lon = -Math.abs(lon);
  if (lonHem === 'E') lon = Math.abs(lon);

  if (!isValidLatLon(lat, lon)) return null;

  const formatted = formatCoordinates(lat, lon);
  return {
    latitude: lat,
    longitude: lon,
    formatted,
    label: `Coordonnées ${formatted}`,
  };
}

/**
 * Filters curated geological & planetary formations instantaneously (zero network latency).
 */
export function filterGeologicalFormations(
  query: string,
  limit = 6
): GeologicalFormationPreset[] {
  const needle = stripAccents(query.trim());
  if (!needle) {
    return GEOLOGICAL_FORMATIONS.slice(0, limit);
  }

  const tokens = needle.split(/\s+/).filter(Boolean);
  const scored: { item: GeologicalFormationPreset; score: number }[] = [];

  for (const item of GEOLOGICAL_FORMATIONS) {
    const nameNorm = stripAccents(item.name);
    const regionNorm = stripAccents(item.region);
    const catNorm = stripAccents(item.category);
    const keywordsNorm = item.keywords.map(stripAccents).join(' ');
    const haystack = `${nameNorm} ${regionNorm} ${catNorm} ${keywordsNorm}`;

    const matchesAll = tokens.every((tok) => haystack.includes(tok));
    if (!matchesAll) continue;

    let score = 1;
    if (nameNorm.startsWith(needle)) score += 10;
    else if (nameNorm.includes(needle)) score += 6;
    if (catNorm.includes(needle)) score += 4;
    if (regionNorm.includes(needle)) score += 2;
    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.item);
}
