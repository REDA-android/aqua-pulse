import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMissingMetricValue,
  normalizeUnavailableLabel,
  parseBriefSections,
  sanitizeBriefProse,
} from './mobileFormatting.ts';

test('isMissingMetricValue detects null, dashes, and raw French missing text', () => {
  assert.equal(isMissingMetricValue(null), true);
  assert.equal(isMissingMetricValue(undefined), true);
  assert.equal(isMissingMetricValue('—'), true);
  assert.equal(isMissingMetricValue('N/A'), true);
  assert.equal(isMissingMetricValue('non mesurée'), true);
  assert.equal(isMissingMetricValue('Non mesuree'), true);
  assert.equal(isMissingMetricValue('64%'), false);
  assert.equal(isMissingMetricValue(0), false);
});

test('normalizeUnavailableLabel maps technical errors and raw notes to crisp pills', () => {
  assert.equal(normalizeUnavailableLabel('non mesurée'), 'N/A');
  assert.equal(normalizeUnavailableLabel('API USGS Earthquake temporairement indisponible.'), 'Donnée indisponible');
  assert.equal(normalizeUnavailableLabel('Planetary Computer STAC HTTP 503'), 'Donnée indisponible');
  assert.equal(normalizeUnavailableLabel('Flux GBIF indisponible.'), 'Donnée indisponible');
  assert.equal(normalizeUnavailableLabel(''), 'Donnée indisponible');
  assert.equal(normalizeUnavailableLabel('', 'short'), 'N/A');
  assert.equal(normalizeUnavailableLabel('Zone océanique hors couverture'), 'Zone océanique hors couverture');
});

test('sanitizeBriefProse replaces ambiguous non mesurée with N/A', () => {
  const out = sanitizeBriefProse(
    'Les satellites mesurent 42 mm et une humidité racinaire de non mesurée.'
  );
  assert.equal(out, 'Les satellites mesurent 42 mm et une humidité racinaire de N/A.');
});

test('parseBriefSections always produces distinct sequential 1, 2, 3 sections even if source repeats 1.', () => {
  const sample = [
    '1. Diagnostic (Paris) : Indice de contrainte terrain de 16/100 (Stabilité Terrain & Bilan Favorable). Humidité racinaire de non mesurée.',
    '',
    '1. Projection WeatherNext à 7 jours : 14 mm de précipitations prévues face à 18 mm ET0.',
    '',
    '1. Actions terrain prioritaires :',
    '- Maintenir le protocole de suivi terrain standard.',
    '- Surveiller les paramètres de ruissellement.',
    '- Conserver cette mesure comme référence.',
  ].join('\n');

  const sections = parseBriefSections(sample);
  assert.equal(sections.length, 3);
  assert.deepEqual(
    sections.map((s) => s.number),
    [1, 2, 3]
  );
  assert.equal(sections[0].title, 'Diagnostic (Paris)');
  assert.match(sections[0].body, /N\/A/);
  assert.doesNotMatch(sections[0].body, /non mesurée/i);
  assert.equal(sections[1].title, 'Projection WeatherNext à 7 jours');
  assert.equal(sections[2].title, 'Actions terrain prioritaires');
  assert.equal(sections[2].bullets.length, 3);
});
