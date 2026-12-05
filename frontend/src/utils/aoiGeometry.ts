import type { AoiPolygon, ZonalStatsResult } from '../types';

function roundTo(n: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function buildAoiPolygonFromRing(params: {
  id?: string;
  name: string;
  vertices: [number, number][]; // [lon, lat]
  source: AoiPolygon['source'];
}): AoiPolygon | null {
  const cleaned: [number, number][] = [];
  for (const pt of params.vertices) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (lat < -85 || lat > 85 || lon < -180 || lon > 180) continue;
    cleaned.push([roundTo(lon, 6), roundTo(lat, 6)]);
    if (cleaned.length >= 200) break;
  }

  const distinct = cleaned.filter((pt, idx) => {
    if (idx === 0) return true;
    const prev = cleaned[idx - 1];
    return Math.abs(pt[0] - prev[0]) > 1e-7 || Math.abs(pt[1] - prev[1]) > 1e-7;
  });

  if (distinct.length < 3) return null;

  const first = distinct[0];
  const last = distinct[distinct.length - 1];
  const isClosed = Math.abs(first[0] - last[0]) < 1e-7 && Math.abs(first[1] - last[1]) < 1e-7;
  const ring: [number, number][] = isClosed ? distinct : [...distinct, [first[0], first[1]]];
  if (ring.length < 4) return null;

  const R = 6378137;
  const toRad = Math.PI / 180;
  const n = ring.length - 1;
  let areaSum = 0;
  let perimeterKm = 0;
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  let sumLat = 0;
  let sumLon = 0;

  for (let i = 0; i < n; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[i + 1];
    west = Math.min(west, lon1);
    east = Math.max(east, lon1);
    south = Math.min(south, lon1 === lon1 ? lat1 : lat1);
    north = Math.max(north, lat1);
    sumLat += lat1;
    sumLon += lon1;

    perimeterKm += haversineKm(lat1, lon1, lat2, lon2);
    areaSum +=
      (lon2 * toRad - lon1 * toRad) *
      (2 + Math.sin(lat1 * toRad) + Math.sin(lat2 * toRad));
  }

  const areaM2 = Math.abs((areaSum * R * R) / 2);
  const areaHa = roundTo(areaM2 / 10000, 2);
  const areaKm2 = roundTo(areaM2 / 1_000_000, 3);

  return {
    id: params.id || `aoi_${Date.now()}`,
    name: params.name.trim() || 'Zone AOI',
    ring,
    areaHa,
    areaKm2,
    perimeterKm: roundTo(perimeterKm, 3),
    centroid: {
      lat: roundTo(sumLat / n, 5),
      lon: roundTo(sumLon / n, 5),
    },
    bbox: [roundTo(west, 5), roundTo(south, 5), roundTo(east, 5), roundTo(north, 5)],
    source: params.source,
  };
}

export function buildRectangleAoi(
  cornerA: { lat: number; lon: number },
  cornerB: { lat: number; lon: number },
  name = 'Rectangle AOI'
): AoiPolygon | null {
  const west = Math.min(cornerA.lon, cornerB.lon);
  const east = Math.max(cornerA.lon, cornerB.lon);
  const south = Math.min(cornerA.lat, cornerB.lat);
  const north = Math.max(cornerA.lat, cornerB.lat);
  if (Math.abs(east - west) < 1e-5 || Math.abs(north - south) < 1e-5) return null;
  return buildAoiPolygonFromRing({
    name,
    vertices: [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
    ],
    source: 'drawn_rectangle',
  });
}

export function buildQuickSquareAoi(
  lat: number,
  lon: number,
  radiusKm = 2,
  name = 'Zone AOI'
): AoiPolygon | null {
  const dLat = radiusKm / 111.32;
  const dLon = radiusKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return buildAoiPolygonFromRing({
    name,
    vertices: [
      [lon - dLon, lat - dLat],
      [lon + dLon, lat - dLat],
      [lon + dLon, lat + dLat],
      [lon - dLon, lat + dLat],
    ],
    source: 'quick_buffer',
  });
}

export function parseGeoJsonToAoi(rawJson: string, fallbackName = 'AOI importé'): AoiPolygon | null {
  let parsed: any;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }

  let name = fallbackName;
  let ring: [number, number][] | null = null;

  const extractGeom = (node: any): void => {
    if (!node || typeof node !== 'object' || ring) return;
    if (node.type === 'FeatureCollection' && Array.isArray(node.features)) {
      for (const f of node.features) {
        extractGeom(f);
        if (ring) break;
      }
      return;
    }
    if (node.type === 'Feature') {
      if (typeof node.properties?.name === 'string' && node.properties.name.trim()) {
        name = node.properties.name.trim();
      }
      extractGeom(node.geometry);
      return;
    }
    if (node.type === 'Polygon' && Array.isArray(node.coordinates?.[0])) {
      ring = node.coordinates[0];
    } else if (node.type === 'MultiPolygon' && Array.isArray(node.coordinates?.[0]?.[0])) {
      ring = node.coordinates[0][0];
    }
  };

  extractGeom(parsed);
  if (!ring) return null;

  return buildAoiPolygonFromRing({
    name,
    vertices: ring,
    source: 'imported_geojson',
  });
}

export function buildAoiGeoJsonExport(aoi: AoiPolygon, zonal?: ZonalStatsResult | null): string {
  const properties: Record<string, unknown> = {
    name: aoi.name,
    area_ha: aoi.areaHa,
    area_km2: aoi.areaKm2,
    perimeter_km: aoi.perimeterKm,
    centroid_lat: aoi.centroid.lat,
    centroid_lon: aoi.centroid.lon,
    exported_at: new Date().toISOString(),
  };

  if (zonal) {
    properties.spectral_index = zonal.index;
    properties.sensor = zonal.sensor;
    properties.scene_id = zonal.scene_id;
    properties.scene_date = zonal.scene_date;
    properties.cloud_cover_pct = zonal.cloud_cover_pct;
    properties.zonal_min = zonal.stats.min;
    properties.zonal_p10 = zonal.stats.p10;
    properties.zonal_median = zonal.stats.median;
    properties.zonal_mean = zonal.stats.mean;
    properties.zonal_p90 = zonal.stats.p90;
    properties.zonal_max = zonal.stats.max;
    properties.zonal_std = zonal.stats.std;
    properties.valid_pixels = zonal.stats.valid_pixels;
    properties.valid_percent = zonal.stats.valid_percent;
  }

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties,
          geometry: {
            type: 'Polygon',
            coordinates: [aoi.ring],
          },
        },
      ],
    },
    null,
    2
  );
}

export function buildZonalStatsCsv(aoi: AoiPolygon, zonal: ZonalStatsResult): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const rows: string[][] = [
    ['Champ', 'Valeur'],
    ['Zone AOI', aoi.name],
    ['Surface (ha)', String(aoi.areaHa)],
    ['Surface (km²)', String(aoi.areaKm2)],
    ['Périmètre (km)', String(aoi.perimeterKm)],
    ['Centroïde Lat', String(aoi.centroid.lat)],
    ['Centroïde Lon', String(aoi.centroid.lon)],
    ['Indice Spectral', zonal.index],
    ['Capteur', zonal.sensor],
    ['Date Scène', zonal.scene_date],
    ['Scène ID', zonal.scene_id],
    ['Nuages (%)', String(zonal.cloud_cover_pct)],
    ['Minimum', zonal.stats.min !== null ? String(zonal.stats.min) : ''],
    ['Percentile 10', zonal.stats.p10 !== null ? String(zonal.stats.p10) : ''],
    ['Médiane', zonal.stats.median !== null ? String(zonal.stats.median) : ''],
    ['Moyenne', zonal.stats.mean !== null ? String(zonal.stats.mean) : ''],
    ['Percentile 90', zonal.stats.p90 !== null ? String(zonal.stats.p90) : ''],
    ['Maximum', zonal.stats.max !== null ? String(zonal.stats.max) : ''],
    ['Écart-type', zonal.stats.std !== null ? String(zonal.stats.std) : ''],
    ['Pixels valides', String(zonal.stats.valid_pixels)],
    ['Couverture valide (%)', String(zonal.stats.valid_percent)],
  ];

  if (zonal.histogram.length > 0) {
    rows.push(['', '']);
    rows.push(['Classe Histogramme (min..max)', 'Pixels']);
    for (const bin of zonal.histogram) {
      rows.push([`${bin.start} .. ${bin.end}`, String(bin.count)]);
    }
  }

  return rows.map((r) => r.map(esc).join(',')).join('\n');
}
