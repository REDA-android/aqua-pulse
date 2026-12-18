import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ORBIS_GLYPH_PATHS,
  ORBIS_WORDMARK_LEAVES,
  buildOrbisWordmarkLeaves,
} from './orbisSplashGeometry';

test('exposes complete editorial SVG glyph paths for all 5 Orbis letters', () => {
  assert.deepEqual(Object.keys(ORBIS_GLYPH_PATHS), ['o', 'r', 'b', 'i', 's']);
  for (const [letter, pathData] of Object.entries(ORBIS_GLYPH_PATHS)) {
    assert.ok(pathData.startsWith('M '), `glyph ${letter} should have valid SVG path`);
  }
});

test('generates deterministic foliage leaf particles covering every letter within viewBox', () => {
  const leaves = buildOrbisWordmarkLeaves();
  assert.equal(leaves.length, ORBIS_WORDMARK_LEAVES.length);
  assert.ok(leaves.length >= 60);

  const coveredLetters = new Set(leaves.map((l) => l.letter));
  assert.deepEqual(Array.from(coveredLetters).sort(), ['b', 'i', 'o', 'r', 's']);

  for (const leaf of leaves) {
    assert.ok(leaf.x >= 0 && leaf.x <= 268, `leaf ${leaf.id} x out of viewBox: ${leaf.x}`);
    assert.ok(leaf.y >= 0 && leaf.y <= 112, `leaf ${leaf.id} y out of viewBox: ${leaf.y}`);
    assert.ok(Number.isFinite(leaf.angleDeg));
    assert.ok(leaf.scale > 0.4 && leaf.scale < 1.5);
  }
});
