export interface UrbanBuildingFootprint {
  id: string;
  name?: string;
  buildingType: string;
  heightM: number;
  levels: number;
  roofShape: 'flat' | 'gabled' | 'pyramidal' | 'dome';
  color?: string;
  footprint: Array<[number, number]>;
  centroid: [number, number];
}

export interface UrbanRoadSegment {
  id: string;
  highway: string;
  widthM: number;
  points: Array<[number, number]>;
}

export interface UrbanTreePoint {
  id: string;
  x: number;
  z: number;
  heightM: number;
}

export interface UrbanVoxelCell {
  x: number;
  y: number;
  z: number;
  kind: 'building' | 'canopy' | 'ground';
  heightNorm: number;
}

export interface VoxCityAnalysis {
  voxelSizeM: number;
  voxels: UrbanVoxelCell[];
  buildingVoxelCount: number;
  canopyVoxelCount: number;
  meanHeightM: number;
  builtCoveragePct: number;
  estimatedSvf: number;
}

function pointInPolygon2D(px: number, pz: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * VoxCity-inspired 3D urban voxelization & Sky View Factor (SVF) estimator.
 * Converts real OSM or procedural building footprints & tree canopies into a discrete 3D voxel grid.
 */
export function voxelizeUrbanScene(
  buildings: ReadonlyArray<UrbanBuildingFootprint>,
  trees: ReadonlyArray<UrbanTreePoint>,
  extentM = 180,
  voxelSizeM = 8,
  maxVoxels = 5500
): VoxCityAnalysis {
  const half = Math.max(40, extentM);
  const step = Math.max(4, voxelSizeM);
  const cellsPerAxis = Math.floor((half * 2) / step);
  const totalGroundCells = Math.max(1, cellsPerAxis * cellsPerAxis);

  // Precompute bounding boxes for fast polygon rejection
  const bBoxes = buildings.map((b) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of b.footprint) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return { b, minX, maxX, minZ, maxZ };
  });

  const voxels: UrbanVoxelCell[] = [];
  let maxBHeight = 12;
  for (const b of buildings) {
    if (b.heightM > maxBHeight) maxBHeight = b.heightM;
  }

  let builtCells = 0;
  let sumHeight = 0;
  let buildingVoxelCount = 0;
  let canopyVoxelCount = 0;

  for (let gx = -half + step * 0.5; gx < half; gx += step) {
    for (let gz = -half + step * 0.5; gz < half; gz += step) {
      let cellHeight = 0;
      for (const item of bBoxes) {
        if (gx < item.minX || gx > item.maxX || gz < item.minZ || gz > item.maxZ) continue;
        if (pointInPolygon2D(gx, gz, item.b.footprint)) {
          if (item.b.heightM > cellHeight) cellHeight = item.b.heightM;
        }
      }

      if (cellHeight > 0) {
        builtCells++;
        sumHeight += cellHeight;
        const layers = Math.max(1, Math.min(18, Math.ceil(cellHeight / step)));
        for (let ly = 0; ly < layers && voxels.length < maxVoxels; ly++) {
          voxels.push({
            x: gx,
            y: ly * step + step * 0.5,
            z: gz,
            kind: 'building',
            heightNorm: Math.min(1, ((ly + 1) * step) / maxBHeight),
          });
          buildingVoxelCount++;
        }
      }
    }
  }

  // Voxelize tree canopies
  for (const t of trees) {
    if (Math.abs(t.x) > half || Math.abs(t.z) > half) continue;
    const vx = Math.round(t.x / step) * step;
    const vz = Math.round(t.z / step) * step;
    const layers = Math.max(1, Math.min(3, Math.ceil(t.heightM / step)));
    for (let ly = 0; ly < layers && voxels.length < maxVoxels; ly++) {
      voxels.push({
        x: vx,
        y: ly * step + step * 0.5,
        z: vz,
        kind: 'canopy',
        heightNorm: (ly + 1) / 3,
      });
      canopyVoxelCount++;
    }
  }

  const meanHeightM = builtCells > 0 ? Number((sumHeight / builtCells).toFixed(1)) : 0;
  const builtCoveragePct = Number(((builtCells / totalGroundCells) * 100).toFixed(1));
  // Oke / Grimmond canyon SVF analytical estimate from plan-area density & mean height
  const canyonFactor = (builtCoveragePct / 100) * Math.min(1.6, meanHeightM / 22);
  const estimatedSvf = Number(Math.max(0.18, Math.min(0.98, 1 - canyonFactor * 0.65)).toFixed(2));

  return {
    voxelSizeM: step,
    voxels,
    buildingVoxelCount,
    canopyVoxelCount,
    meanHeightM,
    builtCoveragePct,
    estimatedSvf,
  };
}

function seededRand(seed: number): () => number {
  let s = Math.floor(Math.abs(seed * 9301 + 49297)) % 233280 || 1337;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

/**
 * Deterministic procedural 3D city generator (pycity-generator / OpenCity3D-Engine / Unity-City-Generator inspired).
 * Produces zoned urban blocks, street avenues, courtyard residences, landmarks, and urban trees.
 */
export function generateProceduralCity(
  lat: number,
  lon: number,
  gridHalfExtentM = 170
): {
  buildings: UrbanBuildingFootprint[];
  roads: UrbanRoadSegment[];
  trees: UrbanTreePoint[];
} {
  const rand = seededRand(lat * 31.7 + lon * 17.3);
  const buildings: UrbanBuildingFootprint[] = [];
  const roads: UrbanRoadSegment[] = [];
  const trees: UrbanTreePoint[] = [];

  const blockSpan = 56;
  const roadWidth = 10;

  // Orthogonal street grid avenues
  for (let coord = -gridHalfExtentM; coord <= gridHalfExtentM; coord += blockSpan) {
    roads.push({
      id: `pr-h-${coord}`,
      highway: Math.abs(coord) < 30 ? 'primary' : 'secondary',
      widthM: Math.abs(coord) < 30 ? roadWidth : 7,
      points: [
        [-gridHalfExtentM, coord],
        [gridHalfExtentM, coord],
      ],
    });
    roads.push({
      id: `pr-v-${coord}`,
      highway: Math.abs(coord) < 30 ? 'primary' : 'secondary',
      widthM: Math.abs(coord) < 30 ? roadWidth : 7,
      points: [
        [coord, -gridHalfExtentM],
        [coord, gridHalfExtentM],
      ],
    });
  }

  let bIdx = 0;
  let tIdx = 0;

  for (let bx = -gridHalfExtentM; bx < gridHalfExtentM; bx += blockSpan) {
    for (let bz = -gridHalfExtentM; bz < gridHalfExtentM; bz += blockSpan) {
      const centerX = bx + blockSpan * 0.5;
      const centerZ = bz + blockSpan * 0.5;
      const distFromCore = Math.hypot(centerX, centerZ);

      // Reserve central-east park block with trees
      if (rand() < 0.16 && distFromCore > 45) {
        for (let k = 0; k < 6; k++) {
          trees.push({
            id: `pt-${tIdx++}`,
            x: bx + 10 + rand() * (blockSpan - 20),
            z: bz + 10 + rand() * (blockSpan - 20),
            heightM: 7 + rand() * 8,
          });
        }
        continue;
      }

      // Subdivide each city block into 2x2 parcels
      const parcelSize = (blockSpan - roadWidth - 6) * 0.5;
      for (let px = 0; px < 2; px++) {
        for (let pz = 0; pz < 2; pz++) {
          if (rand() < 0.12) continue;
          const x0 = bx + roadWidth * 0.5 + 3 + px * (parcelSize + 2);
          const z0 = bz + roadWidth * 0.5 + 3 + pz * (parcelSize + 2);
          const w = parcelSize * (0.68 + rand() * 0.28);
          const d = parcelSize * (0.68 + rand() * 0.28);

          const coreFactor = Math.max(0.25, 1 - distFromCore / (gridHalfExtentM * 1.35));
          const isLandmark = coreFactor > 0.72 && rand() < 0.35;
          const heightM = Number(
            (isLandmark ? 42 + rand() * 44 : 9 + coreFactor * 28 + rand() * 14).toFixed(1)
          );
          const levels = Math.max(2, Math.round(heightM / 3.4));
          const roofShape: UrbanBuildingFootprint['roofShape'] = isLandmark
            ? 'pyramidal'
            : heightM < 15 && rand() < 0.55
            ? 'gabled'
            : 'flat';

          buildings.push({
            id: `pb-${bIdx++}`,
            buildingType: isLandmark ? 'tower' : heightM > 22 ? 'commercial' : 'residential',
            heightM,
            levels,
            roofShape,
            footprint: [
              [x0, z0],
              [x0 + w, z0],
              [x0 + w, z0 + d],
              [x0, z0 + d],
            ],
            centroid: [Number((x0 + w * 0.5).toFixed(2)), Number((z0 + d * 0.5).toFixed(2))],
          });
        }
      }

      // Street-side trees
      trees.push({
        id: `pt-${tIdx++}`,
        x: bx + roadWidth * 0.5 + 1.5,
        z: bz + blockSpan * 0.5,
        heightM: 6 + rand() * 5,
      });
    }
  }

  return { buildings, roads, trees };
}
