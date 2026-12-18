import test from 'node:test';
import assert from 'node:assert/strict';
import {
  moveVectorLayer,
  sanitizeSvgMarkup,
  serializeVectorDiagramToSvg,
  toggleVectorLayerVisibility,
  updateVectorLabelText,
  updateVectorLayerColor,
} from './svgLayers';
import type { VectorDiagramLayer } from '../types';

const SAMPLE_LAYERS: VectorDiagramLayer[] = [
  {
    id: 'l1',
    name: 'Strates',
    visible: true,
    color: '#6366f1',
    opacity: 0.9,
    elementsSvg: '<rect x="10" y="10" width="100" height="40" fill="currentColor"/>',
    labels: [{ id: 'txt1', text: 'Calcaire', x: 20, y: 30 }],
  },
  {
    id: 'l2',
    name: 'Annotations',
    visible: true,
    color: '#38bdf8',
    opacity: 1,
    elementsSvg: '<circle cx="50" cy="50" r="8" fill="currentColor"/>',
    labels: [{ id: 'txt2', text: 'Faille', x: 60, y: 50 }],
  },
];

test('layer visibility, reordering, recoloring, and label text updates produce clean SVG', () => {
  const moved = moveVectorLayer(SAMPLE_LAYERS, 'l2', 'up');
  assert.deepEqual(
    moved.map((l) => l.id),
    ['l2', 'l1']
  );

  const recolored = updateVectorLayerColor(moved, 'l1', '#10b981');
  assert.equal(recolored[1].color, '#10b981');

  const relabeled = updateVectorLabelText(recolored, 'l1', 'txt1', 'Granit <script>bad</script>');
  assert.equal(relabeled[1].labels[0].text, 'Granit scriptbad/script');

  const toggled = toggleVectorLayerVisibility(relabeled, 'l2');
  const svg = serializeVectorDiagramToSvg({
    title: 'Test Section',
    width: 800,
    height: 480,
    layers: toggled,
  });

  assert.doesNotMatch(svg, /data-layer-id="l2"/);
  assert.match(svg, /data-layer-id="l1"/);
  assert.match(svg, /#10b981/);
  assert.match(svg, /Granit scriptbad\/script/);
});

test('sanitizeSvgMarkup strips scripts and inline event handlers', () => {
  const dirty = '<svg><script>alert(1)</script><rect onclick="alert(2)" width="10" height="10"/></svg>';
  const clean = sanitizeSvgMarkup(dirty);
  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /onclick/i);
});
