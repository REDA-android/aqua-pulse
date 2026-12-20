import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { OsmUrbanSceneData } from '../services/api';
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
 * Generates a refined, minimalist architectural floor-band & subtle glazing facade texture
 * inspired by Apple Maps 3D / Mapbox Standard (zero noisy yellow checkerboard blocks).
 */
function createArchitecturalFacadeTexture(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Clean alabaster-limestone architectural base
  ctx.fillStyle = '#edeae3';
  ctx.fillRect(0, 0, 256, 256);

  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, 256, 256);

  // Subtle horizontal story spandrel bands + soft recessed architectural fenestration
  for (let y = 0; y < 256; y += 32) {
    // Floor cornice shadow line
    ctx.fillStyle = 'rgba(100, 116, 139, 0.16)';
    ctx.fillRect(0, y, 256, 3);
    bCtx.fillStyle = '#f0f0f0';
    bCtx.fillRect(0, y, 256, 4);

    // Subtle recessed window bays
    for (let x = 10; x < 246; x += 32) {
      ctx.fillStyle = 'rgba(71, 85, 105, 0.28)';
      ctx.fillRect(x, y + 8, 18, 17);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.18)';
      ctx.fillRect(x + 2, y + 10, 6, 13);

      bCtx.fillStyle = '#555555';
      bCtx.fillRect(x, y + 8, 18, 17);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.045, 0.045);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAniso);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(0.045, 0.045);
  bumpMap.anisotropy = Math.min(8, maxAniso);

  return { map, bumpMap };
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
    depth: Math.max(2.5, height),
    bevelEnabled: false,
    curveSegments: 1,
  });
  geom.rotateX(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function resolveArchitecturalPalette(b: UrbanBuildingFootprint): {
  wall: THREE.Color;
  roof: THREE.Color;
  isGlassTower: boolean;
} {
  if (b.color && /^#[0-9a-f]{3,6}$/i.test(b.color)) {
    const c = new THREE.Color(b.color);
    return {
      wall: c.clone().lerp(new THREE.Color('#e5e0d5'), 0.35),
      roof: c.clone().multiplyScalar(0.76),
      isGlassTower: b.heightM >= 40,
    };
  }
  if (b.heightM >= 38) {
    return {
      wall: new THREE.Color('#9ec0db'),
      roof: new THREE.Color('#475569'),
      isGlassTower: true,
    };
  }
  if (b.buildingType === 'commercial' || b.buildingType === 'office') {
    return {
      wall: new THREE.Color('#d2dbe4'),
      roof: new THREE.Color('#64748b'),
      isGlassTower: b.heightM >= 26,
    };
  }
  if (b.buildingType === 'house' || b.buildingType === 'residential') {
    return {
      wall: new THREE.Color('#e7dfd2'),
      roof: new THREE.Color('#8f6954'),
      isGlassTower: false,
    };
  }
  return {
    wall: new THREE.Color('#e2ddd3'),
    roof: new THREE.Color('#6b7788'),
    isGlassTower: false,
  };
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
    const geom = new THREE.BoxGeometry(road.widthM, 0.14, len + road.widthM * 0.35);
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
    const dayAngle = ((solarHour - 6) / 12) * Math.PI;
    const elevation = Math.sin(dayAngle);
    const azimuth = (solarHour / 24) * Math.PI * 2 - Math.PI * 0.5;
    const dist = 300;
    const sunY = Math.max(48, elevation * dist);
    sun.position.set(Math.cos(azimuth) * dist, sunY, Math.sin(azimuth) * dist);
    const isNight = elevation < 0.06;
    const isGolden = !isNight && elevation < 0.28;
    sun.intensity = isNight ? 0.85 : isGolden ? 2.1 : 2.55;
    sun.color.set(isNight ? '#7dd3fc' : isGolden ? '#fdba74' : '#fff7e8');
    if (scene) {
      scene.background = new THREE.Color(
        isNight ? '#060c1a' : isGolden ? '#1b1d2e' : '#0d1b2f'
      );
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.copy(scene.background);
      }
    }
    renderOnceRef.current?.();
  }, [solarHour]);

  // Real binary .GLB export of the live 3D City / VoxCity scene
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
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0d1b2f');
    scene.fog = new THREE.Fog('#0d1b2f', 420, 1080);
    sceneBgRef.current = scene;

    const camera = new THREE.PerspectiveCamera(44, width / height, 1, 2400);
    camera.position.set(170, 155, 205);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minDistance = 42;
    controls.maxDistance = 680;
    controls.target.set(0, 12, 0);
    controls.update();

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.52;

    const hemi = new THREE.HemisphereLight('#d8eefe', '#1e293b', 0.85);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff7e8', 2.45);
    sun.position.set(180, 225, 130);
    if (!isSoftwareGl) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.near = 20;
      sun.shadow.camera.far = 820;
      sun.shadow.camera.left = -280;
      sun.shadow.camera.right = 280;
      sun.shadow.camera.top = 280;
      sun.shadow.camera.bottom = -280;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.04;
    }
    scene.add(sun);
    sunLightRef.current = sun;

    const cityRoot = new THREE.Group();
    cityRoot.name = 'OrbisUrbanCityRoot';
    scene.add(cityRoot);
    cityRootRef.current = cityRoot;

    const SPAN_M = 540;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    let orthoTexture: THREE.Texture | null = null;
    let disposed = false;

    const baseGeom = new THREE.PlaneGeometry(SPAN_M, SPAN_M);
    baseGeom.rotateX(-Math.PI / 2);
    const baseMat = new THREE.MeshStandardMaterial({
      color: '#1b2638',
      roughness: 0.94,
      metalness: 0.02,
    });
    const baseMesh = new THREE.Mesh(baseGeom, baseMat);
    baseMesh.receiveShadow = true;
    cityRoot.add(baseMesh);

    // Clean architectural obsidian plinth frame beneath the 540m x 540m satellite city tile
    const plinthGeom = new THREE.BoxGeometry(SPAN_M + 4, 14, SPAN_M + 4);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#111a2b',
      roughness: 0.85,
      metalness: 0.14,
    });
    const plinthMesh = new THREE.Mesh(plinthGeom, plinthMat);
    plinthMesh.position.y = -7.05;
    cityRoot.add(plinthMesh);

    // Choose real OSM footprints or deterministic procedural city
    const hasLiveOsm = Boolean(osmScene && osmScene.buildings.length > 0);
    const useLiveOsm = cityStyle !== 'procedural' && hasLiveOsm;

    let activeBuildings: UrbanBuildingFootprint[] = [];
    let activeRoads: UrbanRoadSegment[] = [];
    let activeTrees: UrbanTreePoint[] = [];
    let sourceLabel = 'Cité Procédurale zonée';

    if (useLiveOsm && osmScene) {
      activeBuildings = osmScene.buildings;
      activeRoads = osmScene.roads;
      activeTrees = osmScene.trees;
      sourceLabel = 'OpenStreetMap 3D + Satellite Esri';
    } else {
      const proc = generateProceduralCity(center.lat, center.lon, 175);
      activeBuildings = proc.buildings;
      activeRoads = proc.roads;
      activeTrees = proc.trees;
      sourceLabel =
        cityStyle === 'procedural'
          ? 'Cité Procédurale zonée'
          : 'Zone rurale sans bâti OSM — aperçu procédural';
    }

    // Drape REAL pixel-aligned Esri World Imagery satellite orthophoto onto the 540m ground plate
    if (cityStyle !== 'procedural') {
      const loader = new THREE.TextureLoader();
      const orthoUrl = `/api/3d/orthophoto?lat=${encodeURIComponent(
        center.lat.toFixed(5)
      )}&lon=${encodeURIComponent(center.lon.toFixed(5))}&span=${SPAN_M}`;
      loader.load(orthoUrl, (tex) => {
        if (disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, maxAniso);
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        orthoTexture = tex;
        baseMat.map = tex;
        baseMat.color.set('#ffffff');
        baseMat.needsUpdate = true;
        renderOnceRef.current?.();
      });
    } else {
      // Subtle metric urban grid only for procedural blueprint city
      const gridHelper = new THREE.GridHelper(480, 24, '#1e3a5f', '#17253b');
      gridHelper.position.y = 0.03;
      cityRoot.add(gridHelper);
    }

    const { map: facadeMap, bumpMap: facadeBump } = createArchitecturalFacadeTexture(maxAniso);

    // Render roads only in procedural/voxcity modes (in OSM Architect mode, real satellite roads are visible on the orthophoto!)
    if (cityStyle === 'procedural' || (!useLiveOsm && cityStyle !== 'voxcity')) {
      const roadMat = new THREE.MeshStandardMaterial({
        color: '#243044',
        roughness: 0.88,
        metalness: 0.05,
      });
      for (const r of activeRoads) {
        addRoadRibbon(cityRoot, r, roadMat);
      }
    }

    let voxelAnalysis: VoxCityAnalysis | undefined;

    if (cityStyle === 'voxcity') {
      // VoxCity 3D Voxelization mode: InstancedMesh building + canopy voxels + SVF metrics
      voxelAnalysis = voxelizeUrbanScene(activeBuildings, activeTrees, 175, 8, 5200);
      const vSize = voxelAnalysis.voxelSizeM * 0.92;
      const voxelGeom = new THREE.BoxGeometry(vSize, vSize, vSize);
      const voxelMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.52,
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
          } else if (v.heightNorm < 0.5) {
            _color.set('#334155').lerp(new THREE.Color('#38bdf8'), v.heightNorm * 2);
          } else {
            _color.set('#38bdf8').lerp(new THREE.Color('#f59e0b'), (v.heightNorm - 0.5) * 2);
          }
          inst.setColorAt(idx, _color);
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        cityRoot.add(inst);
      }
    } else {
      // Sleek Architectural Extruded Buildings (Apple Maps 3D / Mapbox Standard aesthetic)
      const roofMatGabled = new THREE.MeshStandardMaterial({
        color: '#8f5f4c',
        roughness: 0.78,
        metalness: 0.08,
      });
      const roofMatZinc = new THREE.MeshStandardMaterial({
        color: '#526071',
        roughness: 0.44,
        metalness: 0.45,
      });

      for (const b of activeBuildings) {
        const geom = buildExtrudedPolygonGeometry(b.footprint, b.heightM);
        if (!geom) continue;
        const pal = resolveArchitecturalPalette(b);
        const roofCapMat = new THREE.MeshStandardMaterial({
          color: pal.roof,
          roughness: 0.78,
          metalness: pal.isGlassTower ? 0.35 : 0.12,
        });
        const wallMat = new THREE.MeshStandardMaterial({
          color: pal.wall,
          map: facadeMap,
          bumpMap: facadeBump,
          bumpScale: 0.14,
          roughness: pal.isGlassTower ? 0.24 : 0.72,
          metalness: pal.isGlassTower ? 0.46 : 0.08,
        });
        const mesh = new THREE.Mesh(geom, [roofCapMat, wallMat]);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = true;
        cityRoot.add(mesh);

        // Architectural pitched / pyramidal / dome roofs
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
            const domeGeom = new THREE.SphereGeometry(
              span * 0.48,
              14,
              10,
              0,
              Math.PI * 2,
              0,
              Math.PI * 0.5
            );
            const dome = new THREE.Mesh(domeGeom, roofMatZinc);
            dome.position.set(b.centroid[0], b.heightM, b.centroid[1]);
            dome.castShadow = !isSoftwareGl;
            cityRoot.add(dome);
          } else {
            const roofH = Math.max(2.2, Math.min(8, span * 0.36));
            const coneGeom = new THREE.ConeGeometry(span * 0.62, roofH, 4);
            coneGeom.rotateY(Math.PI * 0.25);
            const roof = new THREE.Mesh(
              coneGeom,
              b.roofShape === 'gabled' ? roofMatGabled : roofMatZinc
            );
            roof.position.set(b.centroid[0], b.heightM + roofH * 0.5, b.centroid[1]);
            roof.castShadow = !isSoftwareGl;
            cityRoot.add(roof);
          }
        }
      }

      // Grounded instanced urban trees with rounded canopies + natural foliage color variation
      if (activeTrees.length > 0) {
        const trunkGeom = new THREE.CylinderGeometry(0.42, 0.58, 3.0, 6);
        const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4636', roughness: 0.94 });
        const crownGeom = new THREE.DodecahedronGeometry(3.2, 1);
        const crownMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 });
        const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, activeTrees.length);
        const crowns = new THREE.InstancedMesh(crownGeom, crownMat, activeTrees.length);
        crowns.castShadow = !isSoftwareGl;
        crowns.receiveShadow = true;

        activeTrees.forEach((t, idx) => {
          const jitter = 0.88 + ((idx * 17) % 25) * 0.01;
          const s = Math.max(0.65, Math.min(1.65, (t.heightM / 8) * jitter));
          _pos.set(t.x, 1.5 * s, t.z);
          _quat.identity();
          _scale.set(s, s, s);
          _mat4.compose(_pos, _quat, _scale);
          trunks.setMatrixAt(idx, _mat4);

          _pos.set(t.x, 4.4 * s, t.z);
          _scale.set(s, s * 1.12, s);
          _mat4.compose(_pos, _quat, _scale);
          crowns.setMatrixAt(idx, _mat4);

          _color.set(idx % 3 === 0 ? '#2f6f44' : idx % 2 === 0 ? '#3a7d4c' : '#285e3a');
          crowns.setColorAt(idx, _color);
        });
        trunks.instanceMatrix.needsUpdate = true;
        crowns.instanceMatrix.needsUpdate = true;
        if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
        trunks.computeBoundingSphere();
        crowns.computeBoundingSphere();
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
    const azimuth = (solarHour / 24) * Math.PI * 2 - Math.PI * 0.5;
    sun.position.set(Math.cos(azimuth) * 300, Math.max(48, elevation * 300), Math.sin(azimuth) * 300);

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
      orthoTexture?.dispose();
      facadeMap.dispose();
      facadeBump.dispose();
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
      aria-label="Studio Ville 3D OpenStreetMap sur orthophoto satellite et VoxCity 3D"
    />
  );
};
