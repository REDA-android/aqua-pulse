import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicEnrichment,
  generateGeologicalVectorDiagram,
  serializeLayersToSvg,
} from './vectorDiagram.ts';

test('buildDeterministicEnrichment tailors sandy & clayey formations accurately', () => {
  const sandy = buildDeterministicEnrichment({
    latitude: 21.12,
    longitude: -11.4,
    sandPct: 72,
    clayPct: 12,
    seismicCount: 0,
    language: 'fr',
  });
  assert.match(sandy.upperStratum, /Sables/i);
  assert.equal(sandy.hasActiveFault, false);

  const faulted = buildDeterministicEnrichment({
    latitude: 31.1,
    longitude: -8.4,
    clayPct: 44,
    seismicCount: 4,
    language: 'en',
  });
  assert.match(faulted.upperStratum, /Clay/i);
  assert.equal(faulted.hasActiveFault, true);
});

test('generateGeologicalVectorDiagram produces 5 editable layers and valid SVG', async () => {
  const doc = await generateGeologicalVectorDiagram({
    latitude: 31.63,
    longitude: -7.99,
    placeName: 'Haut Atlas',
    elevationM: 1280,
    wetnessPct: 38,
    soilPh: 7.4,
    seismicCount: 2,
    language: 'fr',
  });

  assert.equal(doc.layers.length, 5);
  assert.match(doc.svg, /<svg[^>]+viewBox="0 0 800 480"/);
  assert.match(doc.svg, /data-layer-id="strata"/);
  assert.match(doc.svg, /data-label-id="lbl-title"/);

  // Hiding a layer omits it from serialized SVG
  const modified = serializeLayersToSvg({
    ...doc,
    layers: doc.layers.map((l) => (l.id === 'annotations' ? { ...l, visible: false } : l)),
  });
  assert.doesNotMatch(modified, /data-layer-id="annotations"/);
});
