import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { TilesRenderer } from '3d-tiles-renderer';
import type { OsintFeedData } from '../services/api';
import {
  buildGeodesicArc,
  buildProceduralTerrainHeightfield,
  cartesianToLatLon,
  computeSolarEphemeris,
  latLonAltToCartesian,
} from '../utils/geospatial3DEngine';

export interface ThreeTilesStatus {
  state: 'idle' | 'loading' | 'loaded' | 'error';
  message?: string;
}

interface Props {
  mode: 'three-planet' | 'three-terrain-tiles';
  center: { lat: number; lon: number; name?: string };
  osintFeed: OsintFeedData | null;
  solarHour: number;
  siderealSpin: boolean;
  showClouds?: boolean;
  showOsint?: boolean;
  tilesetUrl?: string | null;
  exportGlbSeq?: number;
  onSelectLocation?: (lat: number, lon: number) => void;
  onTilesStatus?: (status: ThreeTilesStatus) => void;
}

// Module-scoped reusable math helpers (zero GC inside render loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _sphere = new THREE.Sphere();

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
 * Generates zero-404 procedural Earth Albedo, Bump, and Cloud CanvasTextures.
 */
function createProceduralEarthTextures(maxAniso: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  clouds: THREE.CanvasTexture;
} {
  const width = 1024;
  const height = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bCtx = bumpCanvas.getContext('2d')!;

  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = width;
  cloudCanvas.height = height;
  const cCtx = cloudCanvas.getContext('2d')!;

  // Deep ocean bathymetry gradient
  const oceanGrad = aCtx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0, '#10243d');
  oceanGrad.addColorStop(0.14, '#0c2340');
  oceanGrad.addColorStop(0.5, '#092a4d');
  oceanGrad.addColorStop(0.86, '#0b223d');
  oceanGrad.addColorStop(1, '#10243d');
  aCtx.fillStyle = oceanGrad;
  aCtx.fillRect(0, 0, width, height);

  bCtx.fillStyle = '#202020';
  bCtx.fillRect(0, 0, width, height);

  // Subtle graticule bathymetry arcs
  aCtx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
  aCtx.lineWidth = 1;
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = ((90 - lat) / 180) * height;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(width, y);
    aCtx.stroke();
  }
  for (let lon = -150; lon <= 180; lon += 30) {
    const x = ((lon + 180) / 360) * width;
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    aCtx.lineTo(x, height);
    aCtx.stroke();
  }

  // Stylized macro-continental landmass silhouettes (lon, lat polygons)
  const continents: Array<{ color: string; stroke: string; pts: Array<[number, number]> }> = [
    // Africa
    {
      color: '#5a6342',
      stroke: '#8a7a56',
      pts: [
        [-17, 15], [-13, 28], [-6, 36], [10, 37], [32, 31], [43, 12],
        [51, 11], [40, -10], [34, -26], [20, -35], [15, -24], [12, -6], [8, 4], [-8, 5],
      ],
    },
    // Sahara arid belt overlay
    {
      color: '#9c8359',
      stroke: 'transparent',
      pts: [
        [-16, 18], [-12, 27], [-2, 33], [12, 33], [31, 29], [36, 19], [20, 15], [0, 15],
      ],
    },
    // Europe
    {
      color: '#3f6347',
      stroke: '#6c8c68',
      pts: [
        [-10, 37], [-9, 43], [-1, 44], [-5, 48], [2, 51], [8, 55], [14, 59],
        [28, 70], [44, 67], [40, 47], [29, 41], [20, 39], [12, 42], [4, 43],
      ],
    },
    // Asia
    {
      color: '#4e6749',
      stroke: '#7e7d5d',
      pts: [
        [36, 37], [42, 47], [45, 67], [75, 73], [125, 72], [168, 66], [155, 51],
        [135, 36], [122, 31], [108, 20], [99, 8], [88, 22], [77, 8], [66, 25], [56, 26], [44, 13], [35, 30],
      ],
    },
    // North America
    {
      color: '#46684a',
      stroke: '#6e8767',
      pts: [
        [-165, 64], [-140, 69], [-95, 70], [-65, 60], [-56, 48], [-74, 40],
        [-81, 25], [-97, 25], [-88, 16], [-105, 19], [-117, 32], [-125, 48], [-145, 60],
      ],
    },
    // Greenland
    {
      color: '#cbd5e1',
      stroke: '#94a3b8',
      pts: [[-52, 61], [-42, 60], [-20, 71], [-22, 82], [-58, 81], [-55, 70]],
    },
    // South America
    {
      color: '#366945',
      stroke: '#5a8056',
      pts: [
        [-80, 9], [-62, 10], [-35, -6], [-39, -22], [-54, -34], [-68, -55], [-74, -46], [-71, -18], [-81, -4],
      ],
    },
    // Australia
    {
      color: '#8e6645',
      stroke: '#a87d56',
      pts: [
        [114, -22], [129, -14], [142, -11], [153, -27], [148, -38], [136, -35], [115, -34],
      ],
    },
    // Antarctica ice cap
    {
      color: '#dbeafe',
      stroke: '#94a3b8',
      pts: [
        [-180, -72], [-120, -73], [-60, -67], [0, -70], [60, -69], [120, -68], [180, -72], [180, -90], [-180, -90],
      ],
    },
  ];

  // Subdivide polygon segments with deterministic coastal fractal perturbation for organic shorelines
  const buildOrganicCoast = (pts: Array<[number, number]>, seedOffset: number) => {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < pts.length; i++) {
      const [lon1, lat1] = pts[i];
      const [lon2, lat2] = pts[(i + 1) % pts.length];
      const steps = 4;
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        let lon = lon1 + (lon2 - lon1) * t;
        let lat = lat1 + (lat2 - lat1) * t;
        if (s > 0 && Math.abs(lat) < 84) {
          const jitter = Math.sin(i * 13.7 + s * 7.3 + seedOffset) * 1.45;
          const jitterLat = Math.cos(i * 9.1 + s * 5.9 + seedOffset) * 1.15;
          lon += jitter;
          lat += jitterLat;
        }
        out.push([lon, lat]);
      }
    }
    return out;
  };

  const drawSmoothPoly = (ctx: CanvasRenderingContext2D, pts: Array<[number, number]>) => {
    ctx.beginPath();
    const mapped = pts.map(([lon, lat]) => [
      ((lon + 180) / 360) * width,
      ((90 - lat) / 180) * height,
    ]);
    for (let i = 0; i < mapped.length; i++) {
      const curr = mapped[i];
      const next = mapped[(i + 1) % mapped.length];
      const mx = (curr[0] + next[0]) * 0.5;
      const my = (curr[1] + next[1]) * 0.5;
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.quadraticCurveTo(curr[0], curr[1], mx, my);
    }
    ctx.closePath();
  };

  continents.forEach((c, idx) => {
    const organic = buildOrganicCoast(c.pts, idx * 17.3);

    // Subtle shallow coastal continental shelf halo in turquoise ocean
    if (c.stroke !== 'transparent') {
      drawSmoothPoly(aCtx, organic);
      aCtx.strokeStyle = 'rgba(14, 165, 233, 0.22)';
      aCtx.lineWidth = 7;
      aCtx.lineJoin = 'round';
      aCtx.stroke();
    }

    drawSmoothPoly(aCtx, organic);
    aCtx.fillStyle = c.color;
    aCtx.fill();
    if (c.stroke !== 'transparent') {
      aCtx.strokeStyle = c.stroke;
      aCtx.lineWidth = 1.6;
      aCtx.stroke();
    }

    drawSmoothPoly(bCtx, organic);
    bCtx.fillStyle = '#b8b8b8';
    bCtx.fill();
  });

  // Procedural topographic relief micro-speckles & mountain ridges on land
  for (let i = 0; i < 620; i++) {
    const px = ((Math.sin(i * 19.17) * 0.5 + 0.5) * width) | 0;
    const py = ((Math.cos(i * 37.91) * 0.5 + 0.5) * height) | 0;
    const rad = 3 + (i % 12);
    bCtx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(195,195,195,0.08)';
    bCtx.beginPath();
    bCtx.arc(px, py, rad, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Procedural volumetric cloud swirls
  cCtx.clearRect(0, 0, width, height);
  for (let i = 0; i < 140; i++) {
    const cx = ((Math.sin(i * 43.1) * 0.5 + 0.5) * width);
    const cy = ((Math.cos(i * 21.7) * 0.5 + 0.5) * height);
    const rx = 26 + (i % 48);
    const ry = 8 + (i % 16);
    const grad = cCtx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    grad.addColorStop(0, 'rgba(241, 245, 249, 0.34)');
    grad.addColorStop(0.55, 'rgba(226, 232, 240, 0.14)');
    grad.addColorStop(1, 'rgba(226, 232, 240, 0)');
    cCtx.save();
    cCtx.translate(cx, cy);
    cCtx.rotate(((i % 7) - 3) * 0.14);
    cCtx.scale(1, ry / rx);
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(0, 0, rx, 0, Math.PI * 2);
    cCtx.fill();
    cCtx.restore();
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.anisotropy = maxAniso;

  const clouds = new THREE.CanvasTexture(cloudCanvas);
  clouds.colorSpace = THREE.SRGBColorSpace;
  clouds.anisotropy = maxAniso;

  return { albedo, bump, clouds };
}

/**
 * Builds a composite 3-part satellite model (gold thermal bus + dual solar arrays + sensor dish).
 */
function buildCompositeSatellite(colorHex: number): THREE.Group {
  const sat = new THREE.Group();
  const busMat = new THREE.MeshStandardMaterial({
    color: 0xd9a441,
    metalness: 0.78,
    roughness: 0.28,
  });
  const panelMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    metalness: 0.35,
    roughness: 0.45,
    emissive: colorHex,
    emissiveIntensity: 0.25,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.65,
    roughness: 0.2,
  });

  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.028, 0.036), busMat);
  const wingLeft = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.006, 0.032), panelMat);
  wingLeft.position.set(-0.068, 0, 0);
  const wingRight = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.006, 0.032), panelMat);
  wingRight.position.set(0.068, 0, 0);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.018, 0.015, 10), dishMat);
  dish.position.set(0, -0.02, 0);

  sat.add(bus, wingLeft, wingRight, dish);
  return sat;
}

/**
 * Builds a grounded composite 4-part Geological Survey Beacon (plinth, mast, solar panel, dome)
 * with bottom-center pivot at y = 0.
 */
function buildSurveyBeacon(): THREE.Group {
  const beacon = new THREE.Group();
  beacon.name = 'OrbisSurveyBeacon';

  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, metalness: 0.1 });
  const mastMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.55 });
  const domeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.55,
    roughness: 0.2,
    metalness: 0.15,
  });

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.14, 12), plinthMat);
  plinth.position.y = 0.07;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.72, 10), mastMat);
  mast.position.y = 0.5;
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.24), panelMat);
  panel.position.set(0.18, 0.62, 0);
  panel.rotation.z = -0.32;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), domeMat);
  dome.position.y = 0.92;

  beacon.add(plinth, mast, panel, dome);
  return beacon;
}

export const ThreePlanetaryStudio: React.FC<Props> = React.memo(
  ({
    mode,
    center,
    osintFeed,
    solarHour,
    siderealSpin,
    showClouds = true,
    showOsint = true,
    tilesetUrl = null,
    exportGlbSeq = 0,
    onSelectLocation,
    onTilesStatus,
  }) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const onSelectRef = useRef(onSelectLocation);
    const onTilesStatusRef = useRef(onTilesStatus);
    const terrainExportGroupRef = useRef<THREE.Group | null>(null);
    const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
    const atmoMaterialRef = useRef<THREE.ShaderMaterial | null>(null);
    const cloudsMeshRef = useRef<THREE.Mesh | null>(null);
    const requestRenderRef = useRef<(() => void) | null>(null);
    const siderealSpinRef = useRef(siderealSpin);

    useEffect(() => {
      onSelectRef.current = onSelectLocation;
      onTilesStatusRef.current = onTilesStatus;
    }, [onSelectLocation, onTilesStatus]);

    useEffect(() => {
      siderealSpinRef.current = siderealSpin;
    }, [siderealSpin]);

    // Real GLTF/GLB binary export for ProceduralTerrains (#19)
    useEffect(() => {
      if (!exportGlbSeq || !terrainExportGroupRef.current) return;
      const exporter = new GLTFExporter();
      exporter.parse(
        terrainExportGroupRef.current,
        (result) => {
          const isBinary = result instanceof ArrayBuffer;
          const blob = isBinary
            ? new Blob([result], { type: 'model/gltf-binary' })
            : new Blob([JSON.stringify(result)], { type: 'model/gltf+json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          const latTag = center.lat.toFixed(2).replace('-', 'S');
          const lonTag = center.lon.toFixed(2).replace('-', 'W');
          a.download = `orbis-terrain-${latTag}_${lonTag}.${isBinary ? 'glb' : 'gltf'}`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
        },
        () => {
          // Export failed silently
        },
        { binary: true }
      );
    }, [exportGlbSeq, center.lat, center.lon]);

    // Live solar ephemeris updates without rebuilding WebGL scene
    useEffect(() => {
      const eph = computeSolarEphemeris(new Date(), solarHour);
      const [sx, sy, sz] = eph.directionVec3;
      if (sunLightRef.current) {
        sunLightRef.current.position.set(sx * 12, Math.max(mode === 'three-terrain-tiles' ? 4.5 : -12, sy * 12), sz * 12);
      }
      if (atmoMaterialRef.current) {
        atmoMaterialRef.current.uniforms.uSunDir.value.set(sx, sy, sz).normalize();
      }
      requestRenderRef.current?.();
    }, [solarHour, mode]);

    // Cloud shell visibility toggle without rebuilding scene
    useEffect(() => {
      if (cloudsMeshRef.current) {
        cloudsMeshRef.current.visible = showClouds;
        requestRenderRef.current?.();
      }
    }, [showClouds]);

    // Main Three.js WebGL scene lifecycle
    useEffect(() => {
      const host = mountRef.current;
      if (!host) return;

      const isSoftwareGl = detectSoftwareWebGL();
      const width = host.clientWidth || window.innerWidth;
      const height = host.clientHeight || window.innerHeight;

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      host.innerHTML = '';
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(mode === 'three-planet' ? 0x030712 : 0x07111f);
      if (mode === 'three-terrain-tiles') {
        scene.fog = new THREE.FogExp2(0x07111f, 0.032);
      }

      // Mandatory procedural studio environment reflections (RoomEnvironment)
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envTarget.texture;
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(
        mode === 'three-planet' ? 42 : 46,
        width / height,
        0.05,
        2000
      );

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.06;
      controls.minDistance = mode === 'three-planet' ? 3.2 : 3.5;
      controls.maxDistance = mode === 'three-planet' ? 14 : 60;

      // Balanced 3-point warm/cool lighting rig driven by real solar ephemeris
      const eph = computeSolarEphemeris(new Date(), solarHour);
      const [sx, sy, sz] = eph.directionVec3;
      const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
      sunLight.position.set(
        sx * 12,
        mode === 'three-terrain-tiles' ? Math.max(5.5, sy * 12) : sy * 12,
        sz * 12
      );
      if (!isSoftwareGl && mode === 'three-terrain-tiles') {
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.set(1024, 1024);
        sunLight.shadow.camera.left = -10;
        sunLight.shadow.camera.right = 10;
        sunLight.shadow.camera.top = 10;
        sunLight.shadow.camera.bottom = -10;
        sunLight.shadow.bias = -0.0005;
        sunLight.shadow.normalBias = 0.02;
      }
      scene.add(sunLight);
      sunLightRef.current = sunLight;

      const hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.65);
      scene.add(hemiLight);

      const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
      rimLight.position.set(-8, -4, -9);
      scene.add(rimLight);

      const disposables: Array<{ dispose: () => void }> = [envTarget];
      let earthMesh: THREE.Mesh | null = null;
      let earthRoot: THREE.Group | null = null;
      let cloudsMesh: THREE.Mesh | null = null;
      let waterMatShader: { uniforms: { uTime: { value: number } } } | null = null;
      let tilesRenderer: TilesRenderer | null = null;
      let tilesFramed = false;

      if (mode === 'three-planet') {
        // Aim camera at the active Orbis coordinates on the 3D Earth sphere
        const [tx, ty, tz] = latLonAltToCartesian(center.lat, center.lon, 6.2, 0);
        camera.position.set(tx, ty, tz);
        controls.target.set(0, 0, 0);
        controls.update();

        // Instanced starfield (550 stars)
        const starCount = 550;
        const starGeo = new THREE.IcosahedronGeometry(0.045, 0);
        const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        const starInst = new THREE.InstancedMesh(starGeo, starMat, starCount);
        const starColor = new THREE.Color();
        for (let i = 0; i < starCount; i++) {
          const u = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
          const v = ((Math.sin(i * 78.233) * 19341.123) % 1 + 1) % 1;
          const theta = u * Math.PI * 2;
          const phi = Math.acos(2 * v - 1);
          const dist = 38 + (i % 20);
          _vecA.set(
            dist * Math.sin(phi) * Math.cos(theta),
            dist * Math.cos(phi),
            dist * Math.sin(phi) * Math.sin(theta)
          );
          const sc = 0.65 + (i % 5) * 0.22;
          _mat4.makeTranslation(_vecA.x, _vecA.y, _vecA.z);
          _mat4.scale(_vecB.set(sc, sc, sc));
          starInst.setMatrixAt(i, _mat4);
          starColor.setHex(i % 7 === 0 ? 0xbae6fd : i % 11 === 0 ? 0xfef3c7 : 0xe2e8f0);
          starInst.setColorAt(i, starColor);
        }
        starInst.instanceMatrix.needsUpdate = true;
        if (starInst.instanceColor) starInst.instanceColor.needsUpdate = true;
        starInst.computeBoundingSphere();
        scene.add(starInst);
        disposables.push(starGeo, starMat);

        earthRoot = new THREE.Group();
        scene.add(earthRoot);

        const maxAniso = renderer.capabilities.getMaxAnisotropy();
        const { albedo, bump, clouds } = createProceduralEarthTextures(maxAniso);
        disposables.push(albedo, bump, clouds);

        const EARTH_R = 2.15;
        const earthGeo = new THREE.SphereGeometry(EARTH_R, 64, 48);
        const earthMat = new THREE.MeshStandardMaterial({
          map: albedo,
          bumpMap: bump,
          bumpScale: 0.045,
          roughness: 0.68,
          metalness: 0.08,
        });
        earthMesh = new THREE.Mesh(earthGeo, earthMat);
        earthMesh.name = 'OrbisEarthGlobe';
        earthRoot.add(earthMesh);
        disposables.push(earthGeo, earthMat);

        // Volumetric Cloud Shell
        const cloudGeo = new THREE.SphereGeometry(EARTH_R * 1.018, 48, 36);
        const cloudMat = new THREE.MeshStandardMaterial({
          map: clouds,
          transparent: true,
          opacity: 0.82,
          depthWrite: false,
          roughness: 0.9,
        });
        cloudsMesh = new THREE.Mesh(cloudGeo, cloudMat);
        cloudsMesh.visible = showClouds;
        cloudsMesh.renderOrder = 2;
        earthRoot.add(cloudsMesh);
        cloudsMeshRef.current = cloudsMesh;
        disposables.push(cloudGeo, cloudMat);

        // Navara-style Fresnel Atmospheric Scattering Shader Halo
        const atmoGeo = new THREE.SphereGeometry(EARTH_R * 1.085, 48, 36);
        const atmoMat = new THREE.ShaderMaterial({
          uniforms: {
            uSunDir: { value: new THREE.Vector3(sx, sy, sz).normalize() },
            uDayColor: { value: new THREE.Color(0x38bdf8) },
            uTwilightColor: { value: new THREE.Color(0xf59e0b) },
          },
          vertexShader: `
            varying vec3 vNormalWorld;
            varying vec3 vPosWorld;
            void main() {
              vec4 worldPos = modelMatrix * vec4(position, 1.0);
              vPosWorld = worldPos.xyz;
              vNormalWorld = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * viewMatrix * worldPos;
            }
          `,
          fragmentShader: `
            uniform vec3 uSunDir;
            uniform vec3 uDayColor;
            uniform vec3 uTwilightColor;
            varying vec3 vNormalWorld;
            varying vec3 vPosWorld;
            void main() {
              vec3 viewDir = normalize(cameraPosition - vPosWorld);
              float rim = pow(clamp(0.68 - dot(vNormalWorld, viewDir), 0.0, 1.0), 2.8);
              float sunAmt = dot(vNormalWorld, normalize(uSunDir));
              float dayFactor = smoothstep(-0.25, 0.45, sunAmt);
              float twilight = exp(-pow((sunAmt + 0.04) * 5.0, 2.0));
              vec3 col = mix(uDayColor * 0.22, uDayColor, dayFactor) + uTwilightColor * twilight * 0.55;
              gl_FragColor = vec4(col, rim * (0.35 + 0.65 * dayFactor));
            }
          `,
          transparent: true,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
          depthWrite: false,
        });
        const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
        atmoMesh.renderOrder = 3;
        earthRoot.add(atmoMesh);
        atmoMaterialRef.current = atmoMat;
        disposables.push(atmoGeo, atmoMat);

        // Active Orbis target beacon pin on sphere
        const [bx, by, bz] = latLonAltToCartesian(center.lat, center.lon, EARTH_R, 0.02);
        const beacon = buildSurveyBeacon();
        beacon.scale.setScalar(0.16);
        beacon.position.set(bx, by, bz);
        _vecA.set(bx, by, bz).normalize();
        _quat.setFromUnitVectors(_up, _vecA);
        beacon.quaternion.copy(_quat);
        earthRoot.add(beacon);

        // Live GodsEye / Globe.gl 3D orbital satellites + USGS seismic pillars + Turf.js geodesic arcs
        if (showOsint && osintFeed) {
          // 1. Satellites + orbital tracks
          for (const sat of osintFeed.satellites.slice(0, 8)) {
            const altNorm = 0.16 + Math.min(0.42, (sat.altitudeKm / 1200) * 0.25);
            const [px, py, pz] = latLonAltToCartesian(sat.lat, sat.lon, EARTH_R, altNorm);
            const satModel = buildCompositeSatellite(
              sat.category === 'station' ? 0xf59e0b : sat.category === 'weather' ? 0x34d399 : 0x38bdf8
            );
            satModel.position.set(px, py, pz);
            satModel.lookAt(0, 0, 0);
            earthRoot.add(satModel);

            if (sat.orbitTrack.length >= 2) {
              const pts = sat.orbitTrack.map(([oLon, oLat]) => {
                const [ox, oy, oz] = latLonAltToCartesian(oLat, oLon, EARTH_R, altNorm);
                return new THREE.Vector3(ox, oy, oz);
              });
              const trackGeo = new THREE.BufferGeometry().setFromPoints(pts);
              const trackMat = new THREE.LineBasicMaterial({
                color: sat.category === 'station' ? 0xf59e0b : 0x38bdf8,
                transparent: true,
                opacity: 0.45,
              });
              earthRoot.add(new THREE.Line(trackGeo, trackMat));
              disposables.push(trackGeo, trackMat);
            }
          }

          // 2. Top live USGS earthquakes as elevated 3D columns + Turf.js great-circle geodesic arcs
          const topQuakes = [...osintFeed.quakes]
            .sort((a, b) => b.magnitude - a.magnitude)
            .slice(0, 14);

          const pillarMat = new THREE.MeshStandardMaterial({
            color: 0xfb7185,
            emissive: 0xe11d48,
            emissiveIntensity: 0.45,
            roughness: 0.35,
          });
          disposables.push(pillarMat);

          for (const q of topQuakes) {
            const h = 0.05 + Math.max(0, q.magnitude - 2) * 0.055;
            const pGeo = new THREE.CylinderGeometry(0.012, 0.018, h, 8);
            const pillar = new THREE.Mesh(pGeo, pillarMat);
            const [qx, qy, qz] = latLonAltToCartesian(q.lat, q.lon, EARTH_R, h * 0.5);
            pillar.position.set(qx, qy, qz);
            _vecA.set(qx, qy, qz).normalize();
            pillar.quaternion.setFromUnitVectors(_up, _vecA);
            earthRoot.add(pillar);
            disposables.push(pGeo);
          }

          // Turf.js Great-Circle Geodesic Arcs from active Orbis site to top 5 global seismic sites
          for (const q of topQuakes.slice(0, 5)) {
            const { coords } = buildGeodesicArc(center, { lat: q.lat, lon: q.lon }, 28);
            if (coords.length < 3) continue;
            const arcPts = coords.map(([aLon, aLat], idx) => {
              const t = idx / (coords.length - 1);
              const lift = Math.sin(t * Math.PI) * 0.32;
              const [ax, ay, az] = latLonAltToCartesian(aLat, aLon, EARTH_R, 0.015 + lift);
              return new THREE.Vector3(ax, ay, az);
            });
            const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
            const arcMat = new THREE.LineBasicMaterial({
              color: 0x38bdf8,
              transparent: true,
              opacity: 0.6,
            });
            earthRoot.add(new THREE.Line(arcGeo, arcMat));
            disposables.push(arcGeo, arcMat);
          }
        }
      } else {
        // MODE 2: ProceduralTerrains (.GLB export) + 3DCityDB urban blocks + NASA 3DTilesRendererJS
        camera.position.set(7.8, 6.2, 8.8);
        controls.target.set(0, 0.4, 0);
        controls.update();

        const terrainGroup = new THREE.Group();
        terrainGroup.name = 'OrbisProceduralTerrain';
        scene.add(terrainGroup);
        terrainExportGroupRef.current = terrainGroup;

        const field = buildProceduralTerrainHeightfield(center.lat, center.lon, 72, 2.5);
        const span = 14;
        const planeGeo = new THREE.PlaneGeometry(span, span, field.gridSize - 1, field.gridSize - 1);
        planeGeo.rotateX(-Math.PI / 2);

        const pos = planeGeo.attributes.position;
        const colors = new Float32Array(pos.count * 3);
        const col = new THREE.Color();
        const range = Math.max(0.01, field.maxHeight - field.minHeight);

        for (let i = 0; i < pos.count; i++) {
          const h = field.heights[i] ?? 0;
          pos.setY(i, h);
          const norm = (h - field.minHeight) / range;
          if (norm < 0.28) {
            col.setHex(0x1f3a52); // submerged basin
          } else if (norm < 0.46) {
            col.setHex(0x3a5f46); // alluvial vegetation
          } else if (norm < 0.68) {
            col.setHex(0x7c6a51); // sedimentary rock strata
          } else if (norm < 0.86) {
            col.setHex(0x64748b); // alpine granite
          } else {
            col.setHex(0xdbeafe); // crest snow
          }
          colors[i * 3] = col.r;
          colors[i * 3 + 1] = col.g;
          colors[i * 3 + 2] = col.b;
        }
        planeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        planeGeo.computeVertexNormals();

        const terrainMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.86,
          metalness: 0.05,
        });
        const terrainMesh = new THREE.Mesh(planeGeo, terrainMat);
        terrainMesh.receiveShadow = true;
        terrainMesh.castShadow = !isSoftwareGl;
        terrainGroup.add(terrainMesh);
        disposables.push(planeGeo, terrainMat);

        // Realistic water plane extended with onBeforeCompile subtle wave ripples
        const waterGeo = new THREE.PlaneGeometry(span * 0.995, span * 0.995, 36, 36);
        waterGeo.rotateX(-Math.PI / 2);
        const waterMat = new THREE.MeshPhysicalMaterial({
          color: 0x0ea5e9,
          roughness: 0.16,
          metalness: 0.14,
          transparent: true,
          opacity: 0.72,
          clearcoat: 0.85,
        });
        waterMat.onBeforeCompile = (shader) => {
          shader.uniforms.uTime = { value: 0 };
          waterMatShader = shader as unknown as { uniforms: { uTime: { value: number } } };
          shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader;
          shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             transformed.y += sin(position.x * 1.8 + uTime * 1.4) * 0.025 + cos(position.z * 2.1 - uTime * 1.1) * 0.02;`
          );
        };
        const waterMesh = new THREE.Mesh(waterGeo, waterMat);
        waterMesh.position.y = field.waterLevel;
        terrainGroup.add(waterMesh);
        disposables.push(waterGeo, waterMat);

        // Grounded composite Geological Survey Beacon at center
        const midIdx = Math.floor(field.gridSize / 2) * field.gridSize + Math.floor(field.gridSize / 2);
        const centerGroundY = Math.max(field.waterLevel + 0.04, field.heights[midIdx] ?? 0);
        const beacon = buildSurveyBeacon();
        beacon.position.set(0, centerGroundY, 0);
        terrainGroup.add(beacon);

        // Grounded 3DCityDB / UD-Viz semantic architectural cluster on flat terrain bench (when no external tileset)
        if (!tilesetUrl) {
          const buildingCount = 26;
          const bGeo = new THREE.BoxGeometry(1, 1, 1);
          const bMat = new THREE.MeshStandardMaterial({
            color: 0x94a3b8,
            roughness: 0.35,
            metalness: 0.48,
          });
          const cityInst = new THREE.InstancedMesh(bGeo, bMat, buildingCount);
          const bColor = new THREE.Color();
          let placed = 0;
          for (let i = 0; i < 64 && placed < buildingCount; i++) {
            const gx = 16 + ((i * 7) % (field.gridSize - 32));
            const gz = 16 + ((i * 11) % (field.gridSize - 32));
            const gh = field.heights[gz * field.gridSize + gx] ?? 0;
            if (gh <= field.waterLevel + 0.08) continue;
            const wx = (gx / (field.gridSize - 1) - 0.5) * span;
            const wz = (gz / (field.gridSize - 1) - 0.5) * span;
            if (Math.hypot(wx, wz) < 1.1) continue;
            const bw = 0.22 + (placed % 4) * 0.07;
            const bh = 0.24 + ((placed * 3) % 7) * 0.11;
            const bd = 0.22 + ((placed * 5) % 4) * 0.06;
            _mat4.makeTranslation(wx, gh + bh * 0.5 - 0.04, wz);
            _mat4.scale(_vecB.set(bw, bh, bd));
            cityInst.setMatrixAt(placed, _mat4);
            bColor.setHex(placed % 3 === 0 ? 0x38bdf8 : placed % 2 === 0 ? 0x94a3b8 : 0x64748b);
            cityInst.setColorAt(placed, bColor);
            placed++;
          }
          cityInst.count = placed;
          cityInst.instanceMatrix.needsUpdate = true;
          if (cityInst.instanceColor) cityInst.instanceColor.needsUpdate = true;
          cityInst.computeBoundingSphere();
          terrainGroup.add(cityInst);
          disposables.push(bGeo, bMat);
          onTilesStatusRef.current?.({ state: 'idle' });
        } else {
          // Real NASA AMMOS 3DTilesRendererJS (#13) loading user-supplied OGC 3D Tiles tileset.json!
          onTilesStatusRef.current?.({ state: 'loading', message: 'Chargement OGC 3D Tiles...' });
          try {
            const tiles = new TilesRenderer(tilesetUrl);
            tiles.setCamera(camera);
            tiles.setResolutionFromRenderer(camera, renderer);
            tiles.addEventListener('load-tile-set', () => {
              if (!tilesFramed && tiles.getBoundingSphere(_sphere)) {
                tilesFramed = true;
                const centerVec = _sphere.center.clone();
                tiles.group.position.sub(centerVec);
                const r = Math.max(1, _sphere.radius);
                const scale = 6 / r;
                tiles.group.scale.setScalar(scale);
                tiles.group.position.y += 1.2;
                onTilesStatusRef.current?.({
                  state: 'loaded',
                  message: 'OGC 3D Tiles actif (NASA 3DTilesRendererJS)',
                });
              }
            });
            tiles.addEventListener('load-error', () => {
              onTilesStatusRef.current?.({
                state: 'error',
                message: 'Impossible de charger ce tileset.json (vérifiez CORS/URL).',
              });
            });
            scene.add(tiles.group);
            tilesRenderer = tiles;
          } catch (err) {
            onTilesStatusRef.current?.({
              state: 'error',
              message: err instanceof Error ? err.message : 'Erreur 3DTilesRendererJS',
            });
          }
        }
      }

      // Click raycast on Earth sphere to pick coordinates directly on the 3D Three.js globe
      let pointerDownX = 0;
      let pointerDownY = 0;
      const handlePointerDown = (e: PointerEvent) => {
        pointerDownX = e.clientX;
        pointerDownY = e.clientY;
      };
      const handlePointerUp = (e: PointerEvent) => {
        if (mode !== 'three-planet' || !earthMesh || !onSelectRef.current) return;
        if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 6) return;
        const rect = renderer.domElement.getBoundingClientRect();
        _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        _raycaster.setFromCamera(_pointer, camera);
        const hits = _raycaster.intersectObject(earthMesh, false);
        if (hits.length > 0 && earthRoot) {
          const localPt = earthRoot.worldToLocal(hits[0].point.clone());
          const { lat, lon } = cartesianToLatLon(localPt.x, localPt.y, localPt.z);
          onSelectRef.current(lat, lon);
        }
      };
      renderer.domElement.addEventListener('pointerdown', handlePointerDown);
      renderer.domElement.addEventListener('pointerup', handlePointerUp);

      // Software-WebGL-safe render loop (fenceSync + 80ms pause on SwiftShader, rAF on GPU)
      let disposed = false;
      let frameId = 0;
      const startTimeMs = performance.now();
      let lastFrameMs = startTimeMs;

      const afterDraw = (cb: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext | null;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      };

      const renderFrame = () => {
        if (disposed) return;
        const nowMs = performance.now();
        const dt = Math.min(0.1, (nowMs - lastFrameMs) / 1000);
        lastFrameMs = nowMs;
        const elapsed = (nowMs - startTimeMs) / 1000;

        if (!isSoftwareGl && earthRoot && siderealSpinRef.current) {
          earthRoot.rotation.y += dt * 0.045;
        }
        if (!isSoftwareGl && cloudsMesh && cloudsMesh.visible) {
          cloudsMesh.rotation.y += dt * 0.015;
        }
        if (waterMatShader) {
          waterMatShader.uniforms.uTime.value = elapsed;
        }
        if (tilesRenderer) {
          camera.updateMatrixWorld();
          tilesRenderer.update();
        }
        controls.update();
        renderer.render(scene, camera);
      };

      const tick = () => {
        if (disposed) return;
        renderFrame();
        if (isSoftwareGl) {
          // On software WebGL, only continuously loop if 3D tiles are actively streaming; otherwise on-demand!
          if (tilesRenderer) {
            afterDraw(tick);
          }
        } else {
          frameId = requestAnimationFrame(tick);
        }
      };

      let renderBusy = false;
      let renderDirty = false;
      const requestRender = () => {
        if (disposed) return;
        if (!isSoftwareGl) return; // continuous GPU loop already active
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          if (disposed) return;
          renderDirty = false;
          renderFrame();
          afterDraw(() => {
            renderBusy = false;
            if (renderDirty && !disposed) requestRender();
          });
        });
      };
      requestRenderRef.current = requestRender;

      controls.addEventListener('change', requestRender);

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
        tick();
      } else {
        requestRender();
      }

      const handleResize = () => {
        if (disposed || !host) return;
        const w = host.clientWidth || window.innerWidth;
        const h = host.clientHeight || window.innerHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        if (tilesRenderer) tilesRenderer.setResolutionFromRenderer(camera, renderer);
        requestRender();
      };
      window.addEventListener('resize', handleResize);

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        window.removeEventListener('resize', handleResize);
        controls.removeEventListener('change', requestRender);
        renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
        renderer.domElement.removeEventListener('pointerup', handlePointerUp);
        controls.dispose();
        if (tilesRenderer) {
          try {
            tilesRenderer.dispose();
          } catch {
            // Ignore disposal error
          }
        }
        for (const d of disposables) d.dispose();
        renderer.dispose();
        terrainExportGroupRef.current = null;
        sunLightRef.current = null;
        atmoMaterialRef.current = null;
        cloudsMeshRef.current = null;
        requestRenderRef.current = null;
      };
    }, [mode, center.lat, center.lon, osintFeed, showOsint, tilesetUrl]);

    return (
      <div
        ref={mountRef}
        data-testid={`three-studio-${mode}`}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label={
          mode === 'three-planet'
            ? 'Globe planétaire Three.js avec atmosphère GLSL, soleil temps réel et satellites'
            : 'Studio Terrain Procédural Three.js et lecteur NASA 3D Tiles'
        }
      />
    );
  }
);
