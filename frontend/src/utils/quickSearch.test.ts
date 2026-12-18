import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterGeologicalFormations,
  GEOLOGICAL_FORMATIONS,
  parseCoordinatesInput,
} from './quickSearch';

test('parseCoordinatesInput parses decimal, labeled, cardinal, and DMS pairs accurately', () => {
  const dec = parseCoordinatesInput('31.63, -7.99');
  assert.ok(dec);
  assert.equal(dec.latitude, 31.63);
  assert.equal(dec.longitude, -7.99);
  assert.equal(dec.formatted, '31.6300°, -7.9900°');

  const spaced = parseCoordinatesInput('21.124 -11.402');
  assert.ok(spaced);
  assert.equal(spaced.latitude, 21.124);
  assert.equal(spaced.longitude, -11.402);

  const labeled = parseCoordinatesInput('lat: 36.1069, lon: -112.1129');
  assert.ok(labeled);
  assert.equal(labeled.latitude, 36.1069);
  assert.equal(labeled.longitude, -112.1129);

  const cardinal = parseCoordinatesInput('21.124° N, 11.402° W');
  assert.ok(cardinal);
  assert.equal(cardinal.latitude, 21.124);
  assert.equal(cardinal.longitude, -11.402);

  const dms = parseCoordinatesInput(`31°37'48"N 7°59'24"W`);
  assert.ok(dms);
  assert.ok(Math.abs(dms.latitude - 31.63) < 0.001);
  assert.ok(Math.abs(dms.longitude - -7.99) < 0.001);
});

test('parseCoordinatesInput rejects out-of-range values and non-coordinate queries', () => {
  assert.equal(parseCoordinatesInput('95.1, 10.2'), null);
  assert.equal(parseCoordinatesInput('31.6, 195.2'), null);
  assert.equal(parseCoordinatesInput('2026-12-09'), null);
  assert.equal(parseCoordinatesInput('Structure de Richat'), null);
  assert.equal(parseCoordinatesInput('2024 2025'), null);
  assert.equal(parseCoordinatesInput(''), null);
});

test('filterGeologicalFormations returns instant geological matches regardless of accents/case', () => {
  const defaults = filterGeologicalFormations('');
  assert.equal(defaults.length, 6);
  assert.equal(defaults[0].id, GEOLOGICAL_FORMATIONS[0].id);

  const richat = filterGeologicalFormations('richat');
  assert.equal(richat.length, 1);
  assert.equal(richat[0].id, 'richat');

  const volcan = filterGeologicalFormations('stratovolcan');
  assert.ok(volcan.some((f) => f.id === 'etna-volcano'));

  const atlas = filterGeologicalFormations('atlas');
  assert.ok(atlas.length >= 2);
});
