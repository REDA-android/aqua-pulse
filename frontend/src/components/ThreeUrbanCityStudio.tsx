import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { OsmUrbanSceneData } from '../services/api';
import { computeSolarEphemeris } from '../utils/geospatial3DEngine';
import {
  generateProceduralCity,
  voxelizeUrbanScene,
  type UrbanBuildingFootprint,
  type UrbanRoadSegment,
  type UrbanTreePoint,
  type VoxCityAnalysis,
} from '../utils/urban3DEngine';

export type UrbanCityStyleMode = 'osm-architect' | 'voxcity' | 'procedural';

export interface UrbanCityStats {
  sourceLabel: string;
  buildingCount: number;
  roadCount: number;
  treeCount: number;
  voxelAnalysis?: VoxCityAnalysis;
}

interface Props {
  center: { lat: number; lon: number; name?: string };
  cityStyle: UrbanCityStyleMode;
  osmScene: OsmUrbanSceneData | null;
  solarHour: number;
  exportGlbSeq?: number;
  onStats?: (stats: UrbanCityStats) => void;
}

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Generates a crisp procedural architectural window-band facade CanvasTexture (osm-architect style).
 */
function createFacadeTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal floor cornices
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = 'rgba(71, 85, 105, 0.28)';
    ctx.fillRect(0, y, 256, 4);
    for (let x = 8; x < 248; x += 28) {
      const lit = ((x * 7 + y * 13) % 11) < 3;
      ctx.fillStyle = lit ? 'rgba(253, 224, 71, 0.65)' : 'rgba(15, 23, 42, 0.68)';
      ctx.fillRect(x, y + 8, 16, 18);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
      ctx.fillRect(x + 2, y + 10, 5, 14);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.06, 0.06);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function buildExtrudedPolygonGeometry(
  ring: Array<[number, number]>,
  height: number
): THREE.ExtrudeGeometry | null {
  if (ring.length < 3) return null;
  const shape = new THREE.Shape();
  // Map local [xEast, zSouth] -> Shape (x, -z) so rotateX(-PI/2) places vertices cleanly at (x, 0..height, z)
  shape.moveTo(ring[0][0], -ring[0][1]);
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i][0], -ring[i][1]);
  }
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(2, height),
    bevelEnabled: false,
    curveSegments: 1,
  });
  geom.rotateX(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function resolveBuildingTint(b: UrbanBuildingFootprint): THREE.Color {
  if (b.color && /^#[0-9a-f]{3,6}$/i.test(b.color)) {
    return new THREE.Color(b.color);
  }
  if (b.heightM >= 40) return new THREE.Color('#38bdf8');
  if (b.heightM >= 24) return new THREE.Color('#64748b');
  if (b.buildingType === 'commercial' || b.buildingType === 'office') return new THREE.Color('#7dd3fc');
  if (b.buildingType === 'house' || b.buildingType === 'residential') return new THREE.Color('#d6c6b2');
  return new THREE.Color('#94a3b8');
}

function addRoadRibbon(
  parent: THREE.Group,
  road: UrbanRoadSegment,
  material: THREE.Material
): void {
  const pts = road.points;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) continue;
    const geom = new THREE.BoxGeometry(road.widthM, 0.16, len + road.widthM * 0.35);
    const mesh = new THREE.Mesh(geom, material);
    mesh.position.set((x1 + x2) * 0.5, 0.08, (z1 + z2) * 0.5);
    mesh.rotation.y = Math.atan2(dx, dz);
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
}

export const ThreeUrbanCityStudio: React.FC<Props> = ({
  center,
  cityStyle,
  osmScene,
  solarHour,
  exportGlbSeq = 0,
  onStats,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const cityRootRef = useRef<THREE.Group | null>(null);
  const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const sceneBgRef = useRef<THREE.Scene | null>(null);
  const renderOnceRef = useRef<(() => void) | null>(null);
  const onStatsRef = useRef(onStats);

  useEffect(() => {
    onStatsRef.current = onStats;
  }, [onStats]);

  // Update dynamic solar shadow angle & atmospheric sky tint whenever UTC solarHour changes
  useEffect(() => {
    const sun = sunLightRef.current;
    const scene = sceneBgRef.current;
    if (!sun) return;
    const eph = computeSolarEphemeris(new Date(), solarHour);
    // Map solar hour (0..24) to realistic local sun arc over the urban district
    const dayAngle = ((solarHour - 6) / 12) * Math.PI;
    const elevation = Math.sin(dayAngle);
    const azimuth = ((solarHour / 24) * Math.PI * 2) - Math.PI * 0.5;
    const dist = 290;
    const sunY = Math.max(38, elevation * dist);
    sun.position.set(Math.cos(azimuth) * dist, sunY, Math.sin(azimuth) * dist);
    const isNight = elevation < 0.08;
    sun.intensity = isNight ? 0.65 : 1.9 + elevation * 0.9;
    sun.color.set(isNight ? '#60a5fa' : elevation < 0.25 ? '#fb923c' : '#fff4de');
    if (scene) {
      scene.background = new THREE.Color(
        isNight ? '#050b18' : elevation < 0.25 ? '#1c192b' : '#0b182c'
      );
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.copy(scene.background);
      }
    }
    void eph;
    renderOnceRef.current?.();
  }, [solarHour]);

  // Real binary .GLB export of the live 3D City / VoxCity scene (3dcitybuilder / ProceduralTerrains)
  useEffect(() => {
    if (!exportGlbSeq || !cityRootRef.current) return;
    const exporter = new GLTFExporter();
    exporter.parse(
      cityRootRef.current,
      (result) => {
        if (!(result instanceof ArrayBuffer)) return;
        const blob = new Blob([result], { type: 'model/gltf-binary' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `orbis-city-3d-${cityStyle}-${center.lat.toFixed(3)}_${center.lon.toFixed(3)}.glb`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      },
      () => {},
      { binary: true }
    );
  }, [exportGlbSeq, cityStyle, center.lat, center.lon]);

  // Build & manage Three.js Urban City / VoxCity scene
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b182c');
    scene.fog = new THREE.Fog('#0b182c', 360, 920);
    sceneBgRef.current = scene;

    const camera = new THREE.PerspectiveCamera(46, width / height, 1, 2200);
    camera.position.set(175, 165, 215);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 45;
    controls.maxDistance = 680;
    controls.target.set(0, 12, 0);
    controls.update();

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.48;

    const hemi = new THREE.HemisphereLight('#bae6fd', '#0f172a', 0.65);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff4de', 2.2);
    sun.position.set(180, 210, 130);
    sun.castShadow = true;
    sun.shadow.mapSize.set(isSoftwareGl ? 1024 : 2048, isSoftwareGl ? 1024 : 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 760;
    sun.shadow.camera.left = -260;
    sun.shadow.camera.right = 260;
    sun.shadow.camera.top = 260;
    sun.shadow.camera.bottom = -260;
    sun.shadow.normalBias = 0.04;
    scene.add(sun);
    sunLightRef.current = sun;

    // Ground urban baseplate + subtle metric grid
    const cityRoot = new THREE.Group();
    cityRoot.name = 'OrbisUrbanCityRoot';
    scene.add(cityRoot);
    cityRootRef.current = cityRoot;

    const baseGeom = new THREE.PlaneGeometry(540, 540);
    baseGeom.rotateX(-Math.PI / 2);
    const baseMat = new THREE.MeshStandardMaterial({
      color: '#111c2d',
      roughness: 0.92,
      metalness: 0.05,
    });
    const baseMesh = new THREE.Mesh(baseGeom, baseMat);
    baseMesh.receiveShadow = true;
    cityRoot.add(baseMesh);

    const gridHelper = new THREE.GridHelper(480, 24, '#1e3a5f', '#17253b');
    gridHelper.position.y = 0.03;
    cityRoot.add(gridHelper);

    // Choose real OSM Overpass footprints or deterministic procedural city
    const hasLiveOsm = Boolean(osmScene && osmScene.buildings.length > 0);
    const useLiveOsm = cityStyle !== 'procedural' && hasLiveOsm;

    let activeBuildings: UrbanBuildingFootprint[] = [];
    let activeRoads: UrbanRoadSegment[] = [];
    let activeTrees: UrbanTreePoint[] = [];
    let sourceLabel = 'Cité Procédurale (pycity / OpenCity3D)';

    if (useLiveOsm && osmScene) {
      activeBuildings = osmScene.buildings;
      activeRoads = osmScene.roads;
      activeTrees = osmScene.trees;
      sourceLabel = 'OpenStreetMap Overpass réel';
    } else {
      const proc = generateProceduralCity(center.lat, center.lon, 175);
      activeBuildings = proc.buildings;
      activeRoads = proc.roads;
      activeTrees = proc.trees;
      sourceLabel =
        cityStyle === 'procedural'
          ? 'Cité Procédurale zonée'
          : 'Zone sans bâti OSM — aperçu procédural';
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const facadeTex = createFacadeTexture(maxAniso);

    // Render parks & water polygons when available from live OSM
    if (useLiveOsm && osmScene && osmScene.areas.length > 0) {
      const parkMat = new THREE.MeshStandardMaterial({ color: '#1e4d37', roughness: 0.95 });
      const waterMat = new THREE.MeshStandardMaterial({
        color: '#0c4a6e',
        roughness: 0.22,
        metalness: 0.35,
      });
      for (const area of osmScene.areas) {
        const shape = new THREE.Shape();
        shape.moveTo(area.ring[0][0], -area.ring[0][1]);
        for (let i = 1; i < area.ring.length; i++) {
          shape.lineTo(area.ring[i][0], -area.ring[i][1]);
        }
        shape.closePath();
        const geom = new THREE.ShapeGeometry(shape);
        geom.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geom, area.kind === 'water' ? waterMat : parkMat);
        mesh.position.y = area.kind === 'water' ? 0.05 : 0.04;
        mesh.receiveShadow = true;
        cityRoot.add(mesh);
      }
    }

    // Render roads
    const roadMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.88,
      metalness: 0.06,
    });
    for (const r of activeRoads) {
      addRoadRibbon(cityRoot, r, roadMat);
    }

    let voxelAnalysis: VoxCityAnalysis | undefined;

    if (cityStyle === 'voxcity') {
      // VoxCity 3D Voxelization mode: InstancedMesh building + canopy voxels + SVF metrics
      voxelAnalysis = voxelizeUrbanScene(activeBuildings, activeTrees, 175, 8, 5200);
      const vSize = voxelAnalysis.voxelSizeM * 0.92;
      const voxelGeom = new THREE.BoxGeometry(vSize, vSize, vSize);
      const voxelMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.55,
        metalness: 0.12,
      });
      const count = voxelAnalysis.voxels.length;
      if (count > 0) {
        const inst = new THREE.InstancedMesh(voxelGeom, voxelMat, count);
        inst.castShadow = !isSoftwareGl;
        inst.receiveShadow = true;
        voxelAnalysis.voxels.forEach((v, idx) => {
          _pos.set(v.x, v.y, v.z);
          _quat.identity();
          _scale.set(1, 1, 1);
          _mat4.compose(_pos, _quat, _scale);
          inst.setMatrixAt(idx, _mat4);

          if (v.kind === 'canopy') {
            _color.set('#10b981').lerp(new THREE.Color('#34d399'), v.heightNorm);
          } else {
            // Scientific height ramp: deep slate -> sky blue -> warm amber crown
            if (v.heightNorm < 0.5) {
              _color.set('#334155').lerp(new THREE.Color('#38bdf8'), v.heightNorm * 2);
            } else {
              _color.set('#38bdf8').lerp(new THREE.Color('#f59e0b'), (v.heightNorm - 0.5) * 2);
            }
          }
          inst.setColorAt(idx, _color);
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        cityRoot.add(inst);
      }
    } else {
      // OSMBuildings + osm-architect + 3dcitybuilder + OpenCity3D extruded architecture mode
      const roofMatGabled = new THREE.MeshStandardMaterial({
        color: '#7c3f2c',
        roughness: 0.78,
        metalness: 0.08,
      });
      const roofMatMetal = new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.45,
        metalness: 0.5,
      });

      for (const b of activeBuildings) {
        const geom = buildExtrudedPolygonGeometry(b.footprint, b.heightM);
        if (!geom) continue;
        const tint = resolveBuildingTint(b);
        const roofCapMat = new THREE.MeshStandardMaterial({
          color: tint.clone().multiplyScalar(0.82),
          roughness: 0.85,
          metalness: 0.12,
        });
        const wallMat = new THREE.MeshStandardMaterial({
          color: tint,
          map: facadeTex,
          roughness: b.heightM >= 35 ? 0.32 : 0.74,
          metalness: b.heightM >= 35 ? 0.42 : 0.1,
        });
        const mesh = new THREE.Mesh(geom, [roofCapMat, wallMat]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        cityRoot.add(mesh);

        // Architectural roof accent (osm-architect pitched / pyramidal / dome roofs)
        if (b.roofShape !== 'flat') {
          let minX = Infinity;
          let maxX = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;
          for (const [fx, fz] of b.footprint) {
            if (fx < minX) minX = fx;
            if (fx > maxX) maxX = fx;
            if (fz < minZ) minZ = fz;
            if (fz > maxZ) maxZ = fz;
          }
          const span = Math.max(4, Math.min(28, Math.min(maxX - minX, maxZ - minZ) * 0.6));
          if (b.roofShape === 'dome') {
            const domeGeom = new THREE.SphereGeometry(span * 0.48, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
            const dome = new THREE.Mesh(domeGeom, roofMatMetal);
            dome.position.set(b.centroid[0], b.heightM, b.centroid[1]);
            dome.castShadow = true;
            cityRoot.add(dome);
          } else {
            const roofH = Math.max(2.2, Math.min(8, span * 0.36));
            const coneGeom = new THREE.ConeGeometry(span * 0.62, roofH, 4);
            coneGeom.rotateY(Math.PI * 0.25);
            const roof = new THREE.Mesh(
              coneGeom,
              b.roofShape === 'gabled' ? roofMatGabled : roofMatMetal
            );
            roof.position.set(b.centroid[0], b.heightM + roofH * 0.5, b.centroid[1]);
            roof.castShadow = true;
            cityRoot.add(roof);
          }
        }
      }

      // Grounded instanced urban trees (trunk + leafy canopy)
      if (activeTrees.length > 0) {
        const trunkGeom = new THREE.CylinderGeometry(0.45, 0.65, 3.2, 6);
        const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4033', roughness: 0.95 });
        const crownGeom = new THREE.ConeGeometry(3.1, 6.2, 7);
        const crownMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.85 });
        const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, activeTrees.length);
        const crowns = new THREE.InstancedMesh(crownGeom, crownMat, activeTrees.length);
        crowns.castShadow = !isSoftwareGl;

        activeTrees.forEach((t, idx) => {
          const s = Math.max(0.6, Math.min(1.8, t.heightM / 8));
          _pos.set(t.x, 1.6 * s, t.z);
          _quat.identity();
          _scale.set(s, s, s);
          _mat4.compose(_pos, _quat, _scale);
          trunks.setMatrixAt(idx, _mat4);

          _pos.set(t.x, 4.8 * s, t.z);
          _mat4.compose(_pos, _quat, _scale);
          crowns.setMatrixAt(idx, _mat4);
        });
        trunks.instanceMatrix.needsUpdate = true;
        crowns.instanceMatrix.needsUpdate = true;
        cityRoot.add(trunks, crowns);
      }
    }

    onStatsRef.current?.({
      sourceLabel,
      buildingCount: activeBuildings.length,
      roadCount: activeRoads.length,
      treeCount: activeTrees.length,
      voxelAnalysis,
    });

    // Apply initial solar angle
    const dayAngle = ((solarHour - 6) / 12) * Math.PI;
    const elevation = Math.sin(dayAngle);
    const azimuth = ((solarHour / 24) * Math.PI * 2) - Math.PI * 0.5;
    sun.position.set(Math.cos(azimuth) * 290, Math.max(38, elevation * 290), Math.sin(azimuth) * 290);

    let disposed = false;
    let frameId = 0;

    const renderFrame = () => {
      if (disposed) return;
      controls.update();
      renderer.render(scene, camera);
    };
    renderOnceRef.current = renderFrame;

    const onControlsChange = () => {
      if (isSoftwareGl) {
        renderFrame();
      }
    };
    controls.addEventListener('change', onControlsChange);

    const tick = () => {
      if (disposed) return;
      renderFrame();
      if (!isSoftwareGl) {
        frameId = requestAnimationFrame(tick);
      }
    };
    tick();

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (disposed || !container) return;
            const w = Math.max(320, container.clientWidth);
            const h = Math.max(240, container.clientHeight);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
            renderFrame();
          })
        : null;
    ro?.observe(container);

    return () => {
      disposed = true;
      renderOnceRef.current = null;
      sunLightRef.current = null;
      sceneBgRef.current = null;
      cityRootRef.current = null;
      if (frameId) cancelAnimationFrame(frameId);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      ro?.disconnect();

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
      facadeTex.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [center.lat, center.lon, cityStyle, osmScene]);

  return (
    <div
      ref={hostRef}
      data-testid="three-urban-city-canvas"
      className="absolute inset-0 z-[5] w-full h-full cursor-grab active:cursor-grabbing"
      aria-label="Studio Ville 3D OSM, VoxCity Voxels et Cité Procédurale"
    />
  );
};
