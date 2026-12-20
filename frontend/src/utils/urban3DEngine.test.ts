import test from 'node:test';
import assert from 'node:assert/strict';
import { generateProceduralCity, voxelizeUrbanScene } from './urban3DEngine.ts';

test('generateProceduralCity creates deterministic zoned blocks, roads, and trees', () => {
  const c1 = generateProceduralCity(48.8566, 2.3522, 160);
  const c2 = generateProceduralCity(48.8566, 2.3522, 160);
  assert.ok(c1.buildings.length >= 20, `expected >= 20 buildings, got ${c1.buildings.length}`);
  assert.ok(c1.roads.length >= 8);
  assert.ok(c1.trees.length >= 5);
  assert.deepEqual(c1.buildings[0], c2.buildings[0]);
});

test('voxelizeUrbanScene produces building/canopy voxels and physically valid SVF', () => {
  const city = generateProceduralCity(48.8566, 2.3522, 140);
  const vox = voxelizeUrbanScene(city.buildings, city.trees, 140, 10, 4000);
  assert.ok(vox.buildingVoxelCount > 0, 'must emit building voxels');
  assert.ok(vox.canopyVoxelCount > 0, 'must emit canopy voxels');
  assert.ok(vox.meanHeightM > 5);
  assert.ok(vox.builtCoveragePct > 0 && vox.builtCoveragePct < 100);
  assert.ok(vox.estimatedSvf >= 0.18 && vox.estimatedSvf <= 0.98);
});
