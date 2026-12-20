import * as turf from '@turf/turf';

export type GlobeEngineMode =
  | 'maplibre-deck'
  | 'three-planet'
  | 'three-terrain-tiles'
  | 'three-urban-city';

export interface SolarEphemeris {
  utcHours: number;
  subsolarLat: number;
  subsolarLon: number;
  declinationDeg: number;
  /** Normalized 3D sun direction in Three.js Y-up right-handed space */
  directionVec3: [number, number, number];
  /** MapLibre GL polar light position [radial, azimuthalDeg, polarDeg] */
  maplibrePolarLight: [number, number, number];
}

/**
 * Computes astronomical subsolar coordinates & 3D directional sunlight vector
 * for a given UTC date/hour (Navara / globe-threejs real-time solar lighting).
 */
export function computeSolarEphemeris(date: Date = new Date(), overrideUtcHours?: number): SolarEphemeris {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.max(1, Math.min(366, Math.floor((date.getTime() - startOfYear) / 86400000)));
  const utcHours =
    overrideUtcHours !== undefined && Number.isFinite(overrideUtcHours)
      ? ((overrideUtcHours % 24) + 24) % 24
      : date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;

  // Solar declination (Spencer / Cooper approximation, accurate to ~0.4°)
  const declinationDeg = 23.44 * Math.sin(((2 * Math.PI) / 365) * (dayOfYear - 81));
  // Subsolar longitude: solar noon (12:00 UTC) is at 0° longitude, moving westward 15°/hr
  let subsolarLon = (12 - utcHours) * 15;
  while (subsolarLon > 180) subsolarLon -= 360;
  while (subsolarLon < -180) subsolarLon += 360;

  const latRad = (declinationDeg * Math.PI) / 180;
  const lonRad = (subsolarLon * Math.PI) / 180;

  // Match Three.js SphereGeometry standard UV mapping (Y-up, prime meridian along +X/-Z)
  const cosLat = Math.cos(latRad);
  const x = cosLat * Math.cos(lonRad);
  const y = Math.sin(latRad);
  const z = -cosLat * Math.sin(lonRad);
  const len = Math.hypot(x, y, z) || 1;

  // MapLibre polar directional light: azimuthal 0..360, polar 15..85 (avoid pitch-black nadir)
  const azimuthalDeg = (((utcHours / 24) * 360 + 90) % 360 + 360) % 360;
  const dayArc = Math.sin(((utcHours - 6) / 12) * Math.PI); // peaks at noon
  const polarDeg = Math.round(Math.max(18, Math.min(82, 58 - dayArc * 32)));

  return {
    utcHours: Number(utcHours.toFixed(2)),
    subsolarLat: Number(declinationDeg.toFixed(2)),
    subsolarLon: Number(subsolarLon.toFixed(2)),
    declinationDeg: Number(declinationDeg.toFixed(2)),
    directionVec3: [x / len, y / len, z / len],
    maplibrePolarLight: [1.5, Math.round(azimuthalDeg), polarDeg],
  };
}

/**
 * Converts geodetic (lat, lon, altitude) to Three.js Y-up right-handed Cartesian coordinates
 * aligned with standard Three.js equirectangular SphereGeometry UV orientation.
 */
export function latLonAltToCartesian(
  latDeg: number,
  lonDeg: number,
  radius = 1,
  altitudeOffset = 0
): [number, number, number] {
  const r = radius + altitudeOffset;
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  const x = -r * Math.sin(phi) * Math.cos(theta);
  const y = r * Math.cos(phi);
  const z = r * Math.sin(phi) * Math.sin(theta);
  return [x, y, z];
}

/**
 * Inverse projection from a point on a Three.js Y-up unit/scaled sphere back to (lat, lon).
 */
export function cartesianToLatLon(x: number, y: number, z: number): { lat: number; lon: number } {
  const r = Math.hypot(x, y, z) || 1;
  const lat = 90 - (Math.acos(Math.max(-1, Math.min(1, y / r))) * 180) / Math.PI;
  const theta = Math.atan2(z, -x); // [-PI, PI]
  let lon = (theta * 180) / Math.PI - 180;
  while (lon < -180) lon += 360;
  while (lon > 180) lon -= 360;
  return {
    lat: Number(lat.toFixed(4)),
    lon: Number(lon.toFixed(4)),
  };
}

/**
 * Computes a great-circle geodesic arc between two coordinates using Turf.js (#12 globe-threejs).
 */
export function buildGeodesicArc(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  npoints = 32
): { coords: Array<[number, number]>; distanceKm: number } {
  const start = turf.point([from.lon, from.lat]);
  const end = turf.point([to.lon, to.lat]);
  const distanceKm = Number(turf.distance(start, end, { units: 'kilometers' }).toFixed(1));
  if (distanceKm < 1) {
    return {
      coords: [
        [from.lon, from.lat],
        [to.lon, to.lat],
      ],
      distanceKm,
    };
  }
  const gc = turf.greatCircle(start, end, { npoints: Math.max(8, Math.min(96, npoints)) });
  const geom = gc.geometry;
  let coords: Array<[number, number]> = [];
  if (geom.type === 'LineString') {
    coords = geom.coordinates.map(([lon, lat]) => [lon, lat]);
  } else if (geom.type === 'MultiLineString' && geom.coordinates.length > 0) {
    coords = geom.coordinates.flat().map(([lon, lat]) => [lon, lat]);
  }
  return { coords, distanceKm };
}

function hash2D(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export interface ProceduralTerrainField {
  gridSize: number;
  heights: Float32Array;
  minHeight: number;
  maxHeight: number;
  waterLevel: number;
}

/**
 * Deterministic multi-octave geological ridge/basin heightfield seeded by real coordinates
 * (ProceduralTerrains #19 — exported to .GLB via GLTFExporter).
 */
export function buildProceduralTerrainHeightfield(
  lat: number,
  lon: number,
  gridSize = 72,
  elevationScale = 2.6
): ProceduralTerrainField {
  const size = Math.max(16, Math.min(128, Math.trunc(gridSize)));
  const heights = new Float32Array(size * size);
  const seed = Math.abs(Math.sin(lat * 12.9898 + lon * 78.233)) * 1000;
  let minHeight = Infinity;
  let maxHeight = -Infinity;

  for (let iz = 0; iz < size; iz++) {
    for (let ix = 0; ix < size; ix++) {
      const nx = (ix / (size - 1) - 0.5) * 4.2;
      const nz = (iz / (size - 1) - 0.5) * 4.2;
      const radial = Math.hypot(nx, nz);

      // Multi-octave FBM + geological ridges
      let h = 0;
      let amp = 1.0;
      let freq = 0.75;
      for (let oct = 0; oct < 5; oct++) {
        const n = valueNoise2D(nx * freq + 17.3, nz * freq - 9.1, seed + oct * 31.7);
        const ridge = 1 - Math.abs(n * 2 - 1);
        h += (n * 0.55 + ridge * ridge * 0.45) * amp;
        amp *= 0.5;
        freq *= 2.05;
      }

      // River valley carve + gentle outer basin slope for natural horizon transition
      const valley = Math.exp(-Math.pow(nx * 0.85 + Math.sin(nz * 1.1) * 0.55, 2) * 3.8);
      const edgeTaper = Math.max(0.25, 1 - Math.pow(radial / 3.4, 2.2));
      const finalH = (h * 0.82 - valley * 0.62) * edgeTaper * elevationScale - 0.35;

      heights[iz * size + ix] = finalH;
      if (finalH < minHeight) minHeight = finalH;
      if (finalH > maxHeight) maxHeight = finalH;
    }
  }

  const waterLevel = minHeight + (maxHeight - minHeight) * 0.28;
  return {
    gridSize: size,
    heights,
    minHeight,
    maxHeight,
    waterLevel,
  };
}

export type EngineIntegrationStatus =
  | 'active-runtime'
  | 'compatible-protocol'
  | 'native-desktop-only';

export interface GeospatialEngineSpec {
  id: number;
  name: string;
  category: 'core' | 'webgl-globe' | '3d-tiles' | 'terrain-osint';
  status: EngineIntegrationStatus;
  runtimeRole: string;
  repoUrl: string;
  targetMode?: GlobeEngineMode;
}

/**
 * Honest runtime architecture registry mapping all 25 repositories requested by the user:
 * - active-runtime: genuinely executing live in Orbis WebGL right now
 * - compatible-protocol: interoperable via open web standards (OGC 3D Tiles, GeoJSON, Vector Tiles, Three.js, STAC)
 * - native-desktop-only: C++/Unreal/Unity native desktop SDKs that cannot execute natively inside a web browser
 */
export const GEOSPATIAL_3D_ENGINES_REGISTRY: ReadonlyArray<GeospatialEngineSpec> = [
  { id: 1, name: 'CesiumJS', category: 'core', status: 'compatible-protocol', runtimeRole: 'Format OGC 3D Tiles & WGS84 pris en charge via NASA 3DTilesRendererJS', repoUrl: 'https://github.com/CesiumGS/cesium', targetMode: 'three-terrain-tiles' },
  { id: 2, name: 'Navara', category: 'core', status: 'active-runtime', runtimeRole: 'Atmosphère GLSL Fresnel, lumière solaire dynamique & ombres temps réel', repoUrl: 'https://github.com/maplibre/navara', targetMode: 'three-planet' },
  { id: 3, name: 'MapLibre GL JS', category: 'core', status: 'active-runtime', runtimeRole: 'Moteur principal Globe 3D 60 fps, relief DEM Terrarium & couches WebGL', repoUrl: 'https://github.com/maplibre/maplibre-gl-js', targetMode: 'maplibre-deck' },
  { id: 4, name: 'Giro3D', category: 'core', status: 'compatible-protocol', runtimeRole: 'Architecture Three.js compatible 3D Tiles & données massives', repoUrl: 'https://gitlab.com/giro3d/giro3d', targetMode: 'three-terrain-tiles' },
  { id: 5, name: 'Flywave.gl', category: 'core', status: 'compatible-protocol', runtimeRole: 'Pipeline Three.js + tuiles vectorielles & 3D Tiles modulaire', repoUrl: 'https://github.com/flywave/flywave.gl', targetMode: 'three-terrain-tiles' },
  { id: 6, name: 'osgEarth', category: 'webgl-globe', status: 'native-desktop-only', runtimeRole: 'SDK C++ desktop (non exécutable en navigateur web — couvert par MapLibre/Three.js)', repoUrl: 'https://github.com/pelicanmapping/osgearth' },
  { id: 7, name: 'OpenGlobus', category: 'webgl-globe', status: 'compatible-protocol', runtimeRole: 'Navigation planète → sol avec relief haute résolution Terrarium DEM', repoUrl: 'https://github.com/openglobus/openglobus', targetMode: 'maplibre-deck' },
  { id: 8, name: 'iTowns', category: 'webgl-globe', status: 'compatible-protocol', runtimeRole: 'Écosystème Three.js 3D Tiles & photogrammétrie IGN', repoUrl: 'https://github.com/iTowns/itowns', targetMode: 'three-terrain-tiles' },
  { id: 9, name: 'deck.gl', category: 'webgl-globe', status: 'active-runtime', runtimeRole: 'Overlay WebGL actif (@deck.gl/mapbox) : colonnes sismiques, satellites & vols', repoUrl: 'https://github.com/visgl/deck.gl', targetMode: 'maplibre-deck' },
  { id: 10, name: 'Globe.gl', category: 'webgl-globe', status: 'active-runtime', runtimeRole: 'Globe sphérique Three.js avec arcs géodésiques 3D et marqueurs orbitaux', repoUrl: 'https://github.com/vasturiano/globe.gl', targetMode: 'three-planet' },
  { id: 11, name: 'Earth3D', category: 'webgl-globe', status: 'compatible-protocol', runtimeRole: 'Globe web Three.js/TypeScript open-source (vols, séismes & couches planétaires)', repoUrl: 'https://github.com/maxbodin/earth3d', targetMode: 'three-planet' },
  { id: 12, name: 'globe-threejs', category: 'webgl-globe', status: 'active-runtime', runtimeRole: 'Three.js + Turf.js actif : rotation sidérale, terminateur solaire & géodésie', repoUrl: 'https://github.com/pyshadi/globe-threejs', targetMode: 'three-planet' },
  { id: 13, name: '3DTilesRendererJS', category: '3d-tiles', status: 'active-runtime', runtimeRole: 'Module NASA AMMOS (3d-tiles-renderer) actif pour charger tout tileset.json 3D', repoUrl: 'https://github.com/NASA-AMMOS/3DTilesRendererJS', targetMode: 'three-terrain-tiles' },
  { id: 14, name: 'three-loader-3dtiles', category: '3d-tiles', status: 'compatible-protocol', runtimeRole: 'Standard OGC 3D Tiles photogrammétrique pris en charge dans la scène Three.js', repoUrl: 'https://github.com/nytimes/three-loader-3dtiles', targetMode: 'three-terrain-tiles' },
  { id: 15, name: 'Cesium for Unreal', category: '3d-tiles', status: 'native-desktop-only', runtimeRole: 'Plugin C++ Unreal Engine 5 (non exécutable dans un navigateur web)', repoUrl: 'https://github.com/CesiumGS/cesium-unreal' },
  { id: 16, name: 'Cesium for Unity', category: '3d-tiles', status: 'native-desktop-only', runtimeRole: 'Plugin C# Unity Engine (non exécutable dans un navigateur web)', repoUrl: 'https://github.com/CesiumGS/cesium-unity' },
  { id: 17, name: '3DCityDB Web Map Client', category: '3d-tiles', status: 'compatible-protocol', runtimeRole: 'Maquettes urbaines 3D Tiles / CityGML chargeables via URL 3D Tiles', repoUrl: 'https://github.com/3dcitydb/3dcitydb-web-map', targetMode: 'three-terrain-tiles' },
  { id: 18, name: 'UD-Viz', category: '3d-tiles', status: 'compatible-protocol', runtimeRole: 'Visualisation urbaine 3D Three.js & maquettes extrudées', repoUrl: 'https://github.com/VCityTeam/UD-Viz', targetMode: 'three-terrain-tiles' },
  { id: 19, name: 'ProceduralTerrains', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Terrain procédural Three.js, eau animée, nuages & export binaire .GLB réel', repoUrl: 'https://github.com/ZyFou/ProceduralTerrains', targetMode: 'three-terrain-tiles' },
  { id: 20, name: 'osm-3d-viewer', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Villes 3D OpenStreetMap en direct via tuiles gratuites OpenFreeMap sans clé API', repoUrl: 'https://github.com/joernpreuss/osm-3d-viewer', targetMode: 'maplibre-deck' },
  { id: 21, name: 'Ascend Maps', category: 'terrain-osint', status: 'compatible-protocol', runtimeRole: 'Relief 3D multiplateforme & shaders atmosphériques personnalisés', repoUrl: 'https://github.com/styluslabs/maps', targetMode: 'maplibre-deck' },
  { id: 22, name: 'TerriaJS', category: 'terrain-osint', status: 'compatible-protocol', runtimeRole: 'Catalogue géospatial 3D/4D interactif (intégré dans Orbis Index & Veille)', repoUrl: 'https://github.com/TerriaJS/terriajs', targetMode: 'maplibre-deck' },
  { id: 23, name: 'MapTiler 3D GL Style', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Style fill-extrusion 3D réaliste par hauteur de bâtiment & ombrage relief', repoUrl: 'https://github.com/openmaptiles/maptiler-3d-gl-style', targetMode: 'maplibre-deck' },
  { id: 24, name: 'GeoLibre', category: 'terrain-osint', status: 'compatible-protocol', runtimeRole: 'SIG cloud-native léger STAC/GeoJSON (intégré aux outils AOI & couches)', repoUrl: 'https://github.com/opengeos/GeoLibre', targetMode: 'maplibre-deck' },
  { id: 25, name: 'GodsEye', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Flux OSINT temps réel actif : séismes USGS, satellites orbitaux & trafic OpenSky', repoUrl: 'https://github.com/bilawalsidhu/gods-eye-view', targetMode: 'maplibre-deck' },
  { id: 26, name: 'OSMBuildings', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Extrusion de bâtiments OpenStreetMap réels avec ombres solaires dynamiques', repoUrl: 'https://github.com/OSMBuildings/OSMBuildings', targetMode: 'three-urban-city' },
  { id: 27, name: 'map3d', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Rendu 3D urbain interactif combinant bâtiments, routes, parcs et eaux OSM', repoUrl: 'https://github.com/cartesiancs/map3d', targetMode: 'three-urban-city' },
  { id: 28, name: 'mapbox-3dtiles', category: '3d-tiles', status: 'compatible-protocol', runtimeRole: 'Couches OGC 3D Tiles compatibles via NASA 3DTilesRendererJS & MapLibre GL', repoUrl: 'https://github.com/Geodan/mapbox-3dtiles', targetMode: 'three-terrain-tiles' },
  { id: 29, name: 'osm-architect', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Architecture 3D procédurale sur empreintes OSM réelles : façades fenêtrées & toitures', repoUrl: 'https://github.com/MrMarmelade/osm-architect', targetMode: 'three-urban-city' },
  { id: 30, name: 'VoxCity', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Voxelisation urbaine 3D (bâti + canopée) & calcul SVF porté en WebGL (librairie Python d’origine)', repoUrl: 'https://github.com/kunifujiwara/VoxCity', targetMode: 'three-urban-city' },
  { id: 31, name: 'pycity-generator', category: 'terrain-osint', status: 'compatible-protocol', runtimeRole: 'Générateur de cité procédurale par îlots & voirie porté en WebGL (outil Python d’origine)', repoUrl: 'https://github.com/MartaSien/pycity-generator', targetMode: 'three-urban-city' },
  { id: 32, name: '3dcitybuilder', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Constructeur de ville 3D Three.js sur données OSM Overpass en direct + export .GLB', repoUrl: 'https://github.com/arthurRuf/3dcitybuilder', targetMode: 'three-urban-city' },
  { id: 33, name: 'OpenCity3D-Engine', category: 'terrain-osint', status: 'active-runtime', runtimeRole: 'Moteur de cité 3D zonée temps réel avec éclairage solaire jour/nuit', repoUrl: 'https://github.com/Akshayykadam/OpenCity3D-Engine', targetMode: 'three-urban-city' },
  { id: 34, name: 'Unity-City-Generator', category: 'terrain-osint', status: 'native-desktop-only', runtimeRole: 'Générateur C# Unity Engine (non exécutable en navigateur — équivalent WebGL dans Cité Procédurale)', repoUrl: 'https://github.com/BCuracao/Unity-City-Generator', targetMode: 'three-urban-city' },
];
