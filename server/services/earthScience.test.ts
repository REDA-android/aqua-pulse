import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySoilTextureFr,
  haversineDistanceKm,
  parseCopernicusStacResponses,
  parseGbifOccurrencesResponse,
  parseOpenMeteoSoilDepths,
  parseSoilGridsResponse,
  parseUsgsEarthquakesResponse,
} from './earthScience.ts';

test('haversineDistanceKm computes realistic great-circle distance', () => {
  const dist = haversineDistanceKm(48.8566, 2.3522, 48.8566, 2.3522);
  assert.equal(dist, 0);

  // Marrakech to Casablanca ~215-225 km
  const morocco = haversineDistanceKm(31.63, -7.99, 33.5731, -7.5898);
  assert.ok(morocco > 200 && morocco < 235, `Expected ~219km, got ${morocco}`);
});

test('classifySoilTextureFr maps clay/silt/sand percentages to French USDA classes', () => {
  assert.equal(classifySoilTextureFr(48, 25, 27), 'Argileux');
  assert.equal(classifySoilTextureFr(3, 6, 91), 'Sableux');
  assert.equal(classifySoilTextureFr(5, 8, 87), 'Sable limoneux');
  assert.equal(classifySoilTextureFr(18, 62, 20), 'Limoneux');
  assert.equal(classifySoilTextureFr(32, 20, 48), 'Limon argilo-sableux');
  assert.equal(classifySoilTextureFr(null, 50, 50), null);
});

test('parseSoilGridsResponse converts raw ISRIC integer units properly', () => {
  const sample = {
    properties: {
      layers: [
        {
          name: 'phh2o',
          depths: [
            { label: '0-5cm', values: { mean: 74 } },
            { label: '15-30cm', values: { mean: 76 } },
          ],
        },
        { name: 'clay', depths: [{ label: '0-5cm', values: { mean: 245 } }] },
        { name: 'sand', depths: [{ label: '0-5cm', values: { mean: 430 } }] },
        { name: 'silt', depths: [{ label: '0-5cm', values: { mean: 325 } }] },
        { name: 'soc', depths: [{ label: '0-5cm', values: { mean: 168 } }] },
        { name: 'nitrogen', depths: [{ label: '0-5cm', values: { mean: 145 } }] },
      ],
    },
  };

  const parsed = parseSoilGridsResponse(sample);
  assert.equal(parsed.status, 'live');
  assert.equal(parsed.ph_h2o, 7.4);
  assert.equal(parsed.subsoil_ph_h2o, 7.6);
  assert.equal(parsed.clay_pct, 24.5);
  assert.equal(parsed.sand_pct, 43.0);
  assert.equal(parsed.silt_pct, 32.5);
  assert.equal(parsed.organic_carbon_g_kg, 16.8);
  assert.equal(parsed.nitrogen_g_kg, 1.45);
  assert.equal(parsed.texture_class, 'Limon équilibré');
});

test('parseSoilGridsResponse handles ocean / empty coordinates gracefully', () => {
  const ocean = parseSoilGridsResponse({
    properties: {
      layers: [{ name: 'phh2o', depths: [{ label: '0-5cm', values: { mean: null } }] }],
    },
  });
  assert.equal(ocean.status, 'unavailable');
  assert.equal(ocean.ph_h2o, null);
});

test('parseUsgsEarthquakesResponse extracts magnitude, depth, and distance', () => {
  const sample = {
    features: [
      {
        id: 'us7000abc',
        properties: {
          mag: 4.3,
          place: '28 km SW of Oukaïmeden, Morocco',
          time: Date.UTC(2025, 4, 10, 12, 0, 0),
          url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000abc',
        },
        geometry: {
          coordinates: [-7.85, 31.2, 12.4],
        },
      },
      {
        id: 'us7000def',
        properties: {
          mag: 2.8,
          place: '15 km N of Marrakech, Morocco',
          time: Date.UTC(2025, 3, 2, 8, 30, 0),
          url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000def',
        },
        geometry: {
          coordinates: [-7.99, 31.76, 9.1],
        },
      },
    ],
  };

  const parsed = parseUsgsEarthquakesResponse(sample, 31.63, -7.99);
  assert.equal(parsed.status, 'live');
  assert.equal(parsed.event_count, 2);
  assert.equal(parsed.max_magnitude, 4.3);
  assert.equal(parsed.events[0].date, '2025-05-10');
  assert.equal(parsed.events[0].depth_km, 12.4);
  assert.ok(parsed.events[0].distance_km > 35 && parsed.events[0].distance_km < 60);
});

test('parseGbifOccurrencesResponse deduplicates species and tallies kingdoms', () => {
  const sample = {
    count: 4820,
    results: [
      {
        key: 101,
        speciesKey: 1,
        species: 'Olea europaea',
        kingdom: 'Plantae',
        family: 'Oleaceae',
        year: 2024,
      },
      {
        key: 102,
        speciesKey: 1,
        species: 'Olea europaea',
        kingdom: 'Plantae',
        family: 'Oleaceae',
        year: 2023,
      },
      {
        key: 103,
        speciesKey: 2,
        species: 'Ciconia ciconia',
        kingdom: 'Animalia',
        family: 'Ciconiidae',
        year: 2025,
      },
      {
        key: 104,
        speciesKey: 3,
        species: 'Agaricus bisporus',
        kingdom: 'Fungi',
        family: 'Agaricaceae',
        year: 2022,
      },
    ],
  };

  const parsed = parseGbifOccurrencesResponse(sample);
  assert.equal(parsed.status, 'live');
  assert.equal(parsed.total_occurrences, 4820);
  assert.equal(parsed.distinct_species_sampled, 3);
  assert.equal(parsed.kingdom_counts.plantae, 1);
  assert.equal(parsed.kingdom_counts.animalia, 1);
  assert.equal(parsed.kingdom_counts.fungi, 1);
  assert.equal(parsed.top_species[0].scientific_name, 'Olea europaea');
  assert.equal(parsed.top_species[0].occurrence_url, 'https://www.gbif.org/species/1');
});

test('parseCopernicusStacResponses parses both Sentinel-2 optical and Sentinel-1 radar scenes', () => {
  const s2 = {
    features: [
      {
        id: 'S2A_MSIL2A_20250512T110621',
        collection: 'sentinel-2-l2a',
        properties: {
          datetime: '2025-05-12T11:06:21Z',
          'eo:cloud_cover': 4.67,
          platform: 'sentinel-2a',
        },
      },
    ],
  };
  const s1 = {
    features: [
      {
        id: 'S1A_IW_GRDH_1SDV_20250511T183210',
        collection: 'sentinel-1-grd',
        properties: {
          datetime: '2025-05-11T18:32:10Z',
          platform: 'sentinel-1a',
        },
      },
    ],
  };

  const parsed = parseCopernicusStacResponses(s2, s1);
  assert.equal(parsed.status, 'live');
  assert.equal(parsed.recent_count, 2);
  assert.equal(parsed.latest_optical?.mission, 'Sentinel-2');
  assert.equal(parsed.latest_optical?.cloud_cover_pct, 4.7);
  assert.equal(parsed.latest_optical?.date, '2025-05-12');
  assert.equal(parsed.latest_radar?.mission, 'Sentinel-1');
  assert.equal(parsed.latest_radar?.mode, 'Radar SAR');
  assert.equal(parsed.latest_radar?.date, '2025-05-11');
});

test('parseOpenMeteoSoilDepths computes multi-depth soil moisture and temperature averages', () => {
  const sample = {
    hourly: {
      soil_temperature_0cm: [18.0, 22.0],
      soil_temperature_18cm: [15.2, 15.6],
      soil_moisture_0_to_1cm: [0.12, 0.14],
      soil_moisture_9_to_27cm: [0.21, 0.23],
      soil_moisture_27_to_81cm: [0.28, 0.30],
    },
  };
  const parsed = parseOpenMeteoSoilDepths(sample);
  assert.equal(parsed.status, 'live');
  assert.equal(parsed.temp_0cm_c, 20.0);
  assert.equal(parsed.temp_18cm_c, 15.4);
  assert.equal(parsed.moisture_0_1cm, 0.13);
  assert.equal(parsed.moisture_9_27cm, 0.22);
  assert.equal(parsed.moisture_27_81cm, 0.29);
});
