import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeodesicArc,
  buildProceduralTerrainHeightfield,
  cartesianToLatLon,
  computeSolarEphemeris,
  GEOSPATIAL_3D_ENGINES_REGISTRY,
  latLonAltToCartesian,
} from './geospatial3DEngine.ts';

test('computeSolarEphemeris returns normalized sun vector and accurate subsolar longitude', () => {
  const noonUtc = new Date('2026-06-21T12:00:00Z');
  const eph = computeSolarEphemeris(noonUtc);
  assert.equal(eph.subsolarLon, 0);
  assert.ok(eph.declinationDeg > 20 && eph.declinationDeg <= 23.5, 'summer solstice declination near +23.4°');
  const len = Math.hypot(...eph.directionVec3);
  assert.ok(Math.abs(len - 1) < 1e-5, 'sun vector must be normalized');
  assert.equal(eph.maplibrePolarLight.length, 3);

  const evening = computeSolarEphemeris(noonUtc, 18);
  assert.equal(evening.subsolarLon, -90);
});

test('latLonAltToCartesian and cartesianToLatLon round-trip accurately across hemispheres', () => {
  const samples = [
    { lat: 21.124, lon: -11.402 }, // Richat
    { lat: 48.8566, lon: 2.3522 }, // Paris
    { lat: -33.8688, lon: 151.2093 }, // Sydney
    { lat: 0, lon: 0 },
  ];
  for (const s of samples) {
    const [x, y, z] = latLonAltToCartesian(s.lat, s.lon, 2.5, 0);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 2.5) < 1e-4);
    const back = cartesianToLatLon(x, y, z);
    assert.ok(Math.abs(back.lat - s.lat) < 0.01, `lat mismatch for ${JSON.stringify(s)}`);
    assert.ok(Math.abs(back.lon - s.lon) < 0.01, `lon mismatch for ${JSON.stringify(s)}`);
  }
});

test('buildGeodesicArc uses Turf.js to compute real geodesic distance and interpolated coordinates', () => {
  const arc = buildGeodesicArc({ lat: 48.8566, lon: 2.3522 }, { lat: 40.7128, lon: -74.006 }, 24);
  assert.ok(arc.distanceKm > 5700 && arc.distanceKm < 6000, `expected Paris-NYC ~5837km, got ${arc.distanceKm}`);
  assert.ok(arc.coords.length >= 16);
});

test('buildProceduralTerrainHeightfield produces deterministic heightfield with valid water level', () => {
  const f1 = buildProceduralTerrainHeightfield(21.124, -11.402, 32, 2.4);
  const f2 = buildProceduralTerrainHeightfield(21.124, -11.402, 32, 2.4);
  assert.equal(f1.heights.length, 32 * 32);
  assert.deepEqual(Array.from(f1.heights), Array.from(f2.heights));
  assert.ok(f1.maxHeight > f1.minHeight);
  assert.ok(f1.waterLevel > f1.minHeight && f1.waterLevel < f1.maxHeight);
});

test('GEOSPATIAL_3D_ENGINES_REGISTRY accounts honestly for all 34 unique requested engines', () => {
  assert.equal(GEOSPATIAL_3D_ENGINES_REGISTRY.length, 34);
  const ids = GEOSPATIAL_3D_ENGINES_REGISTRY.map((e) => e.id);
  for (let i = 1; i <= 34; i++) {
    assert.ok(ids.includes(i), `missing engine id ${i}`);
  }
  for (const e of GEOSPATIAL_3D_ENGINES_REGISTRY) {
    assert.ok(e.repoUrl.startsWith('https://'), `invalid repoUrl for ${e.name}`);
  }
  const activeCount = GEOSPATIAL_3D_ENGINES_REGISTRY.filter((e) => e.status === 'active-runtime').length;
  const nativeOnlyCount = GEOSPATIAL_3D_ENGINES_REGISTRY.filter((e) => e.status === 'native-desktop-only').length;
  assert.ok(activeCount >= 14);
  assert.equal(nativeOnlyCount, 4); // osgEarth, Cesium for Unreal, Cesium for Unity, Unity-City-Generator
});
