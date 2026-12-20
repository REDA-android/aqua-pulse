import { TtlCache } from './cache.ts';

export interface OsmUrbanBuilding {
  id: string;
  name?: string;
  buildingType: string;
  heightM: number;
  levels: number;
  roofShape: 'flat' | 'gabled' | 'pyramidal' | 'dome';
  color?: string;
  /** Local metric ring in meters relative to origin: [xEast, zSouth] */
  footprint: Array<[number, number]>;
  centroid: [number, number];
}

export interface OsmUrbanRoad {
  id: string;
  highway: string;
  widthM: number;
  /** Local metric polyline in meters: [xEast, zSouth] */
  points: Array<[number, number]>;
}

export interface OsmUrbanArea {
  id: string;
  kind: 'park' | 'water';
  ring: Array<[number, number]>;
}

export interface OsmUrbanTree {
  id: string;
  x: number;
  z: number;
  heightM: number;
}

export interface OsmUrbanPayload {
  origin: { lat: number; lon: number };
  radiusM: number;
  source: 'overpass-live' | 'overpass-empty' | 'overpass-unavailable';
  buildings: OsmUrbanBuilding[];
  roads: OsmUrbanRoad[];
  areas: OsmUrbanArea[];
  trees: OsmUrbanTree[];
  fetchedAt: string;
}

const urbanCache = new TtlCache<OsmUrbanPayload>(10 * 60_000, 120);

function latLonToLocalMeters(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number
): [number, number] {
  const metersPerDegLat = 111_320;
  const metersPerDegLon = 111_320 * Math.max(0.15, Math.cos((originLat * Math.PI) / 180));
  const x = (lon - originLon) * metersPerDegLon;
  const z = -(lat - originLat) * metersPerDegLat;
  return [Number(x.toFixed(2)), Number(z.toFixed(2))];
}

function parseOsmBuildingHeight(tags: Record<string, string>): {
  heightM: number;
  levels: number;
  roofShape: OsmUrbanBuilding['roofShape'];
} {
  const rawHeight = tags.height || tags['building:height'] || '';
  const parsedH = Number.parseFloat(rawHeight.replace(/[^\d.]/g, ''));
  const rawLevels = tags['building:levels'] || '';
  const parsedLevels = Number.parseInt(rawLevels, 10);

  let levels = Number.isFinite(parsedLevels) && parsedLevels > 0 ? Math.min(80, parsedLevels) : 0;
  let heightM = Number.isFinite(parsedH) && parsedH >= 2.5 ? Math.min(350, parsedH) : 0;

  const bType = (tags.building || 'yes').toLowerCase();
  if (!heightM) {
    if (levels > 0) {
      heightM = levels * 3.4;
    } else if (bType === 'apartments' || bType === 'commercial' || bType === 'office') {
      levels = 5;
      heightM = 17;
    } else if (bType === 'tower' || bType === 'skyscraper') {
      levels = 14;
      heightM = 48;
    } else if (bType === 'house' || bType === 'detached' || bType === 'residential') {
      levels = 2;
      heightM = 7.5;
    } else if (bType === 'church' || bType === 'cathedral' || bType === 'mosque') {
      levels = 4;
      heightM = 18;
    } else if (bType === 'retail' || bType === 'industrial' || bType === 'warehouse') {
      levels = 2;
      heightM = 8.5;
    } else {
      levels = 3;
      heightM = 11;
    }
  } else if (!levels) {
    levels = Math.max(1, Math.round(heightM / 3.4));
  }

  const rawRoof = (tags['roof:shape'] || '').toLowerCase();
  let roofShape: OsmUrbanBuilding['roofShape'] = 'flat';
  if (rawRoof.includes('gabled') || rawRoof.includes('hipped') || rawRoof.includes('mansard')) {
    roofShape = 'gabled';
  } else if (rawRoof.includes('pyramidal')) {
    roofShape = 'pyramidal';
  } else if (rawRoof.includes('dome') || rawRoof.includes('onion')) {
    roofShape = 'dome';
  } else if (bType === 'house' || bType === 'detached') {
    roofShape = 'gabled';
  } else if (bType === 'church' || bType === 'mosque') {
    roofShape = 'dome';
  }

  return {
    heightM: Number(heightM.toFixed(1)),
    levels,
    roofShape,
  };
}

function roadWidthFromHighway(highway: string): number {
  switch (highway) {
    case 'motorway':
    case 'trunk':
      return 12;
    case 'primary':
      return 9.5;
    case 'secondary':
      return 7.5;
    case 'tertiary':
      return 6;
    case 'residential':
    case 'unclassified':
      return 4.5;
    default:
      return 3;
  }
}

export async function fetchOsmUrbanData(
  lat: number,
  lon: number,
  radiusM = 220
): Promise<OsmUrbanPayload> {
  // Keep bbox compact (~180-240m half-span) so OSM 0.6 map.json responds in <1s with rich urban detail
  const clampedRadius = Math.max(120, Math.min(260, Math.round(radiusM)));
  const cacheKey = `${lat.toFixed(4)},${lon.toFixed(4)},${clampedRadius}`;
  const cached = urbanCache.get(cacheKey);
  if (cached) return cached;

  const dLat = clampedRadius / 111_320;
  const dLon = clampedRadius / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const south = Math.max(-85, lat - dLat);
  const north = Math.min(85, lat + dLat);
  const west = Math.max(-180, lon - dLon);
  const east = Math.min(180, lon + dLon);

  const osmUrl = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${west.toFixed(5)},${south.toFixed(
    5
  )},${east.toFixed(5)},${north.toFixed(5)}`;

  let elements: any[] | null = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const resp = await fetch(osmUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'OrbisGeospatial/2.0',
      },
      signal: controller.signal,
    });
    if (resp.ok) {
      const json: any = await resp.json();
      if (Array.isArray(json?.elements)) {
        elements = json.elements;
      }
    }
  } catch {
    elements = null;
  } finally {
    clearTimeout(timer);
  }

  if (!elements) {
    return {
      origin: { lat, lon },
      radiusM: clampedRadius,
      source: 'overpass-unavailable',
      buildings: [],
      roads: [],
      areas: [],
      trees: [],
      fetchedAt: new Date().toISOString(),
    };
  }

  // First pass: index node coordinates and extract trees
  const nodeCoords = new Map<number, [number, number]>();
  const trees: OsmUrbanTree[] = [];

  for (const el of elements) {
    if (el.type === 'node' && Number.isFinite(el.lat) && Number.isFinite(el.lon)) {
      const local = latLonToLocalMeters(el.lat, el.lon, lat, lon);
      nodeCoords.set(el.id, local);
      const tags: Record<string, string> = el.tags || {};
      if (tags.natural === 'tree' && trees.length < 220) {
        const h = Number.parseFloat(tags.height || '') || 8;
        trees.push({
          id: `t-${el.id}`,
          x: local[0],
          z: local[1],
          heightM: Math.max(3, Math.min(25, h)),
        });
      }
    }
  }

  const buildings: OsmUrbanBuilding[] = [];
  const roads: OsmUrbanRoad[] = [];
  const areas: OsmUrbanArea[] = [];

  for (const el of elements) {
    if (el.type !== 'way' || !Array.isArray(el.nodes) || el.nodes.length < 2) {
      continue;
    }
    const tags: Record<string, string> = el.tags || {};
    const pts: Array<[number, number]> = [];
    for (const nodeId of el.nodes) {
      const coord = nodeCoords.get(nodeId);
      if (coord) pts.push(coord);
    }
    if (pts.length < 2) continue;

    if (tags.building && pts.length >= 3 && buildings.length < 280) {
      const { heightM, levels, roofShape } = parseOsmBuildingHeight(tags);
      let cx = 0;
      let cz = 0;
      for (const [px, pz] of pts) {
        cx += px;
        cz += pz;
      }
      buildings.push({
        id: `b-${el.id}`,
        name: tags.name,
        buildingType: tags.building || 'yes',
        heightM,
        levels,
        roofShape,
        color: tags['building:colour'] || undefined,
        footprint: pts.slice(0, 48),
        centroid: [Number((cx / pts.length).toFixed(2)), Number((cz / pts.length).toFixed(2))],
      });
    } else if (tags.highway && roads.length < 180) {
      roads.push({
        id: `r-${el.id}`,
        highway: tags.highway,
        widthM: roadWidthFromHighway(tags.highway),
        points: pts.slice(0, 48),
      });
    } else if (
      (tags.natural === 'water' || tags.leisure === 'park' || tags.landuse === 'grass' || tags.landuse === 'forest') &&
      pts.length >= 3 &&
      areas.length < 80
    ) {
      areas.push({
        id: `a-${el.id}`,
        kind: tags.natural === 'water' ? 'water' : 'park',
        ring: pts.slice(0, 48),
      });
    }
  }

  const payload: OsmUrbanPayload = {
    origin: { lat, lon },
    radiusM: clampedRadius,
    source: buildings.length > 0 || roads.length > 0 ? 'overpass-live' : 'overpass-empty',
    buildings,
    roads,
    areas,
    trees,
    fetchedAt: new Date().toISOString(),
  };

  urbanCache.set(cacheKey, payload);
  return payload;
}
