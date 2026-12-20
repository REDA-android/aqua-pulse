import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { TilesRenderer } from '3d-tiles-renderer';
import {
  fetchRealTerrainPatch,
  type OsintFeedData,
  type RealTerrainPatchData,
} from '../services/api';
import {
  buildGeodesicArc,
  cartesianToLatLon,
  computeSolarEphemeris,
  latLonAltToCartesian,
} from '../utils/geospatial3DEngine';

export interface ThreeTilesStatus {
  state: 'idle' | 'loading' | 'loaded' | 'error';
  message?: string;
}

export interface TerrainBlockStats {
  loading: boolean;
  error?: string;
  minElevM?: number;
  maxElevM?: number;
  meanElevM?: number;
  spanMeters?: number;
  zoom?: number;
}

interface Props {
  mode: 'three-planet' | 'three-terrain-tiles';
  center: { lat: number; lon: number; name?: string };
  osintFeed: OsintFeedData | null;
  solarHour: number;
  siderealSpin: boolean;
  showClouds?: boolean;
  showOsint?: boolean;
  terrainZoom?: number;
  terrainExaggeration?: number;
  tilesetUrl?: string | null;
  exportGlbSeq?: number;
  onSelectLocation?: (lat: number, lon: number) => void;
  onTilesStatus?: (status: ThreeTilesStatus) => void;
  onTerrainStats?: (stats: TerrainBlockStats) => void;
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

const earthImageCache = new Map<'day' | 'night', Promise<HTMLImageElement>>();

function loadCachedEarthImage(layer: 'day' | 'night'): Promise<HTMLImageElement> {
  const existing = earthImageCache.get(layer);
  if (existing) return existing;
  const promise = fetch(`/api/3d/earth-texture?layer=${layer}`)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.blob();
    })
    .then(
      (blob) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.decoding = 'async';
          img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
          };
          img.onerror = (err) => {
            URL.revokeObjectURL(url);
            reject(err);
          };
          img.src = url;
        })
    )
    .catch((err) => {
      earthImageCache.delete(layer);
      throw err;
    });
  earthImageCache.set(layer, promise);
  return promise;
}

function computePlanetCameraDist(aspect: number): number {
  if (aspect >= 1) return 5.75;
  const halfTanV = Math.tan(THREE.MathUtils.degToRad(20));
  return Math.min(16.8, 2.55 / (halfTanV * Math.max(0.42, aspect)));
}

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
 * Generates a delicate, wispy procedural cloud alpha texture (value-noise FBM bands)
 * that complements real NASA Blue Marble imagery without hiding coastlines.
 */
function createSubtleCloudTexture(maxAniso: number): THREE.DataTexture {
  const width = 512;
  const height = 256;
  const data = new Uint8Array(width * height * 4);

  const hash = (ix: number, iy: number): number => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  const smoothNoise = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const latFactor = Math.sin(v * Math.PI); // softer near poles
    for (let x = 0; x < width; x++) {
      const u = x / width;
      // Seamless longitude wrap using periodic angle projection
      const ang = u * Math.PI * 2;
      const sx = Math.cos(ang) * 2.8 + 4.2;
      const sz = Math.sin(ang) * 2.8 + 4.2;
      const sy = v * 6.5;

      let fbm = 0;
      let amp = 0.52;
      let freq = 1.0;
      for (let o = 0; o < 4; o++) {
        fbm +=
          smoothNoise(sx * freq + sy * 0.45 * freq, sz * freq + sy * 1.15 * freq) * amp;
        freq *= 2.08;
        amp *= 0.48;
      }

      // ITCZ + mid-latitude cyclone wispy bands
      const band = 0.78 + 0.22 * Math.sin(v * Math.PI * 4.0);
      const density = Math.max(0, (fbm * band - 0.56) * 2.35) * (0.35 + 0.65 * latFactor);
      const alpha = Math.min(255, Math.round(Math.pow(Math.min(1, density), 1.35) * 185));

      const idx = (y * width + x) * 4;
      data[idx] = 248;
      data[idx + 1] = 250;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a clean 1x1 fallback placeholder DataTexture until real NASA textures stream in.
 */
function createSolidPlaceholderTexture(r: number, g: number, b: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a composite 4-part orbital satellite (gold foil bus + dual solar arrays + sensor dish).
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
    roughness: 0.42,
    emissive: colorHex,
    emissiveIntensity: 0.28,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.65,
    roughness: 0.2,
  });

  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.028, 0.036), busMat);
  const wingLeft = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.005, 0.03), panelMat);
  wingLeft.position.set(-0.068, 0, 0);
  const wingRight = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.005, 0.03), panelMat);
  wingRight.position.set(0.068, 0, 0);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.016, 0.014, 10), dishMat);
  dish.position.set(0, -0.02, 0);

  sat.add(bus, wingLeft, wingRight, dish);
  return sat;
}

/**
 * Builds a sleek 3-part coordinate locator pin anchored flush at y = 0.
 */
function buildLocationPin(scale = 1): THREE.Group {
  const pin = new THREE.Group();
  pin.name = 'OrbisCoordinatePin';

  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.5,
    roughness: 0.3,
    metalness: 0.4,
  });
  const stemMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.25,
    metalness: 0.85,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.65,
    roughness: 0.18,
    metalness: 0.15,
  });

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18 * scale, 0.024 * scale, 10, 24), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.02 * scale;

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018 * scale, 0.028 * scale, 0.56 * scale, 10),
    stemMat
  );
  stem.position.y = 0.28 * scale;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.085 * scale, 16, 12), headMat);
  head.position.y = 0.6 * scale;

  pin.add(ring, stem, head);
  return pin;
}

/**
 * Builds solid geological cross-section skirt walls + flat base underneath a displaced
 * PlaneGeometry so the 3D DEM relief block looks like a museum-grade GIS cut-out model.
 */
function buildTerrainSkirtGeometry(
  topPlane: THREE.PlaneGeometry,
  gridSize: number,
  baseY: number
): THREE.BufferGeometry {
  const topPos = topPlane.attributes.position;
  const positions: number[] = [];

  const pushQuad = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number
  ) => {
    // Outward-facing quad from top edge (a -> b) down to baseY
    positions.push(
      ax, ay, az,
      ax, baseY, az,
      bx, by, bz,
      bx, by, bz,
      ax, baseY, az,
      bx, baseY, bz
    );
  };

  // North edge (row = 0, col = 0..gridSize-1)
  for (let c = 0; c < gridSize - 1; c++) {
    const i0 = c;
    const i1 = c + 1;
    pushQuad(
      topPos.getX(i1), topPos.getY(i1), topPos.getZ(i1),
      topPos.getX(i0), topPos.getY(i0), topPos.getZ(i0)
    );
  }
  // South edge (row = gridSize-1)
  const lastRow = (gridSize - 1) * gridSize;
  for (let c = 0; c < gridSize - 1; c++) {
    const i0 = lastRow + c;
    const i1 = lastRow + c + 1;
    pushQuad(
      topPos.getX(i0), topPos.getY(i0), topPos.getZ(i0),
      topPos.getX(i1), topPos.getY(i1), topPos.getZ(i1)
    );
  }
  // West edge (col = 0)
  for (let r = 0; r < gridSize - 1; r++) {
    const i0 = r * gridSize;
    const i1 = (r + 1) * gridSize;
    pushQuad(
      topPos.getX(i0), topPos.getY(i0), topPos.getZ(i0),
      topPos.getX(i1), topPos.getY(i1), topPos.getZ(i1)
    );
  }
  // East edge (col = gridSize-1)
  for (let r = 0; r < gridSize - 1; r++) {
    const i0 = r * gridSize + (gridSize - 1);
    const i1 = (r + 1) * gridSize + (gridSize - 1);
    pushQuad(
      topPos.getX(i1), topPos.getY(i1), topPos.getZ(i1),
      topPos.getX(i0), topPos.getY(i0), topPos.getZ(i0)
    );
  }

  // Bottom cap
  const xMin = topPos.getX(0);
  const xMax = topPos.getX(gridSize - 1);
  const zMin = topPos.getZ(0);
  const zMax = topPos.getZ(lastRow);
  positions.push(
    xMin, baseY, zMin,
    xMax, baseY, zMin,
    xMax, baseY, zMax,
    xMin, baseY, zMin,
    xMax, baseY, zMax,
    xMin, baseY, zMax
  );

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  return geom;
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
    terrainZoom = 11,
    terrainExaggeration = 2.2,
    tilesetUrl = null,
    exportGlbSeq = 0,
    onSelectLocation,
    onTilesStatus,
    onTerrainStats,
  }) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const onSelectRef = useRef(onSelectLocation);
    const onTilesStatusRef = useRef(onTilesStatus);
    const onTerrainStatsRef = useRef(onTerrainStats);
    const terrainExportGroupRef = useRef<THREE.Group | null>(null);
    const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
    const earthMaterialRef = useRef<THREE.ShaderMaterial | null>(null);
    const atmoMaterialRef = useRef<THREE.ShaderMaterial | null>(null);
    const cloudsMeshRef = useRef<THREE.Mesh | null>(null);
    const osintGroupRef = useRef<THREE.Group | null>(null);
    const requestRenderRef = useRef<(() => void) | null>(null);
    const siderealSpinRef = useRef(siderealSpin);

    useEffect(() => {
      onSelectRef.current = onSelectLocation;
      onTilesStatusRef.current = onTilesStatus;
      onTerrainStatsRef.current = onTerrainStats;
    }, [onSelectLocation, onTilesStatus, onTerrainStats]);

    useEffect(() => {
      siderealSpinRef.current = siderealSpin;
    }, [siderealSpin]);

    // Real binary .GLB export of the real satellite-draped DEM relief block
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
          a.download = `orbis-relief-dem-${latTag}_${lonTag}.${isBinary ? 'glb' : 'gltf'}`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
        },
        () => {},
        { binary: true }
      );
    }, [exportGlbSeq, center.lat, center.lon]);

    // Live solar ephemeris updates without rebuilding WebGL scene
    useEffect(() => {
      const eph = computeSolarEphemeris(new Date(), solarHour);
      const [sx, sy, sz] = eph.directionVec3;
      if (sunLightRef.current) {
        if (mode === 'three-terrain-tiles') {
          const dayAngle = ((solarHour - 6) / 12) * Math.PI;
          const elev = Math.max(0.28, Math.sin(dayAngle));
          const az = (solarHour / 24) * Math.PI * 2 - Math.PI * 0.5;
          sunLightRef.current.position.set(Math.cos(az) * 16, elev * 16, Math.sin(az) * 16);
        } else {
          sunLightRef.current.position.set(sx * 14, sy * 14, sz * 14);
        }
      }
      if (earthMaterialRef.current) {
        earthMaterialRef.current.uniforms.uSunDir.value.set(sx, sy, sz).normalize();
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
      renderer.toneMappingExposure = mode === 'three-planet' ? 1.05 : 1.08;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      host.innerHTML = '';
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(mode === 'three-planet' ? 0x02050c : 0x070e1a);
      if (mode === 'three-terrain-tiles') {
        scene.fog = new THREE.FogExp2(0x070e1a, 0.018);
      }

      const disposables: Array<{ dispose: () => void }> = [];
      if (mode === 'three-terrain-tiles' && !isSoftwareGl) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = 0.42;
        pmrem.dispose();
        disposables.push(envTarget);
      }

      const camera = new THREE.PerspectiveCamera(
        mode === 'three-planet' ? 40 : 42,
        width / height,
        0.05,
        2000
      );

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.06;
      controls.minDistance = mode === 'three-planet' ? 2.95 : 4.2;
      controls.maxDistance = mode === 'three-planet' ? 20 : 36;
      if (mode === 'three-terrain-tiles') {
        controls.maxPolarAngle = Math.PI * 0.47;
      }

      const eph = computeSolarEphemeris(new Date(), solarHour);
      const [sx, sy, sz] = eph.directionVec3;
      const sunLight = new THREE.DirectionalLight(0xfff5e4, mode === 'three-planet' ? 2.1 : 2.35);
      if (mode === 'three-terrain-tiles') {
        sunLight.position.set(11, 13, 9);
      } else {
        sunLight.position.set(sx * 14, sy * 14, sz * 14);
      }
      if (!isSoftwareGl && mode === 'three-terrain-tiles') {
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.set(2048, 2048);
        sunLight.shadow.camera.left = -10;
        sunLight.shadow.camera.right = 10;
        sunLight.shadow.camera.top = 10;
        sunLight.shadow.camera.bottom = -10;
        sunLight.shadow.bias = -0.0004;
        sunLight.shadow.normalBias = 0.02;
      }
      scene.add(sunLight);
      sunLightRef.current = sunLight;

      const hemiLight = new THREE.HemisphereLight(
        mode === 'three-terrain-tiles' ? 0xbae6fd : 0x7dd3fc,
        0x0f172a,
        mode === 'three-terrain-tiles' ? 0.72 : 0.45
      );
      scene.add(hemiLight);

      const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.35);
      rimLight.position.set(-10, 4, -10);
      scene.add(rimLight);

      let earthMesh: THREE.Mesh | null = null;
      let earthRoot: THREE.Group | null = null;
      let cloudsMesh: THREE.Mesh | null = null;
      let tilesRenderer: TilesRenderer | null = null;
      let tilesFramed = false;
      let disposed = false;

      // Forward-declared render trigger so async texture/DEM fetches immediately redraw
      let triggerRedraw = () => {};

      const aspect = width / Math.max(1, height);

      if (mode === 'three-planet') {
        // =========================================================================
        // MODE 1: PHOTOREALISTIC ORBITAL EARTH (NASA Blue Marble + VIIRS Black Marble)
        // =========================================================================
        const planetDist = computePlanetCameraDist(aspect);
        const [tx, ty, tz] = latLonAltToCartesian(center.lat, center.lon, planetDist, 0);
        camera.position.set(tx, ty, tz);
        controls.target.set(0, 0, 0);
        controls.update();

        // Crisp instanced starfield (700 stars with realistic spectral tints)
        const starCount = 700;
        const starGeo = new THREE.IcosahedronGeometry(0.036, 0);
        const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        const starInst = new THREE.InstancedMesh(starGeo, starMat, starCount);
        const starColor = new THREE.Color();
        for (let i = 0; i < starCount; i++) {
          const u = (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1;
          const v = (((Math.sin(i * 78.233) * 19341.123) % 1) + 1) % 1;
          const theta = u * Math.PI * 2;
          const phi = Math.acos(2 * v - 1);
          const dist = 42 + (i % 24);
          _vecA.set(
            dist * Math.sin(phi) * Math.cos(theta),
            dist * Math.cos(phi),
            dist * Math.sin(phi) * Math.sin(theta)
          );
          const sc = 0.45 + (i % 5) * 0.2;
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
        const dayPlaceholder = createSolidPlaceholderTexture(14, 34, 62);
        const nightPlaceholder = createSolidPlaceholderTexture(0, 0, 0);
        disposables.push(dayPlaceholder, nightPlaceholder);

        const EARTH_R = 2.15;
        const earthGeo = new THREE.SphereGeometry(EARTH_R, 96, 64);

        // Photorealistic Day/Night Earth ShaderMaterial blending NASA Blue Marble + VIIRS Black Marble
        const earthMat = new THREE.ShaderMaterial({
          uniforms: {
            uDayMap: { value: dayPlaceholder },
            uNightMap: { value: nightPlaceholder },
            uSunDir: { value: new THREE.Vector3(sx, sy, sz).normalize() },
            uHasDay: { value: 0.0 },
            uHasNight: { value: 0.0 },
          },
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vWorldNormal;
            varying vec3 vWorldPos;
            void main() {
              vUv = uv;
              vec4 worldPos = modelMatrix * vec4(position, 1.0);
              vWorldPos = worldPos.xyz;
              vWorldNormal = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * viewMatrix * worldPos;
            }
          `,
          fragmentShader: `
            uniform sampler2D uDayMap;
            uniform sampler2D uNightMap;
            uniform vec3 uSunDir;
            uniform float uHasDay;
            uniform float uHasNight;
            varying vec2 vUv;
            varying vec3 vWorldNormal;
            varying vec3 vWorldPos;

            void main() {
              vec3 N = normalize(vWorldNormal);
              vec3 L = normalize(uSunDir);
              vec3 V = normalize(cameraPosition - vWorldPos);

              vec3 dayRaw = texture2D(uDayMap, vUv).rgb;
              vec3 nightRaw = texture2D(uNightMap, vUv).rgb;

              // Vibrant sunlit NASA Blue Marble photography
              vec3 dayAlbedo = mix(vec3(0.05, 0.13, 0.25), pow(dayRaw, vec3(0.9)) * 1.24, uHasDay);

              // Ocean specular sun glint on water only (blue channel > red/green)
              float oceanMask = smoothstep(0.02, 0.14, dayRaw.b - max(dayRaw.r, dayRaw.g)) * uHasDay;

              float sunDot = dot(N, L);
              float dayFactor = smoothstep(-0.14, 0.22, sunDot);
              float diffuse = max(sunDot, 0.0);
              float litIntensity = 0.28 + 0.96 * pow(diffuse, 0.72);

              vec3 H = normalize(L + V);
              float spec = pow(max(dot(N, H), 0.0), 38.0) * oceanMask * dayFactor * 0.48;

              vec3 dayColor = dayAlbedo * litIntensity + vec3(0.95, 0.98, 1.0) * spec;

              // Warm atmospheric twilight along the solar terminator
              float twilight = exp(-pow((sunDot + 0.02) * 8.0, 2.0));
              vec3 twilightTint = vec3(0.92, 0.42, 0.14) * twilight * 0.24;

              // Night hemisphere: deep moonlit Earth + glowing golden NASA VIIRS Black Marble city lights
              float cityLum = max(nightRaw.r, max(nightRaw.g, nightRaw.b));
              vec3 cityLights = pow(nightRaw, vec3(0.76)) * vec3(1.55, 1.15, 0.72) * smoothstep(0.05, 0.28, cityLum) * 2.25 * uHasNight;
              vec3 nightBase = dayAlbedo * vec3(0.08, 0.115, 0.19);
              vec3 nightColor = nightBase + cityLights;

              vec3 surface = mix(nightColor, dayColor, dayFactor) + twilightTint;

              // Crisp Rayleigh blue atmospheric limb scattering at grazing angles
              float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
              vec3 atmoRim = mix(vec3(0.14, 0.36, 0.72), vec3(0.34, 0.76, 1.0), dayFactor);
              surface += atmoRim * fresnel * (0.28 + 0.55 * dayFactor);

              gl_FragColor = vec4(surface, 1.0);
            }
          `,
        });
        earthMesh = new THREE.Mesh(earthGeo, earthMat);
        earthMesh.name = 'OrbisEarthGlobe';
        earthRoot.add(earthMesh);
        earthMaterialRef.current = earthMat;
        disposables.push(earthGeo, earthMat);

        // Stream & cache real NASA GIBS Blue Marble & VIIRS Black Marble from same-origin server endpoint
        loadCachedEarthImage('day')
          .then((img) => {
            if (disposed) return;
            const tex = new THREE.Texture(img);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = Math.min(8, maxAniso);
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.needsUpdate = true;
            earthMat.uniforms.uDayMap.value = tex;
            earthMat.uniforms.uHasDay.value = 1.0;
            earthMat.uniformsNeedUpdate = true;
            disposables.push(tex);
            triggerRedraw();
          })
          .catch(() => {});

        loadCachedEarthImage('night')
          .then((img) => {
            if (disposed) return;
            const tex = new THREE.Texture(img);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = Math.min(8, maxAniso);
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.needsUpdate = true;
            earthMat.uniforms.uNightMap.value = tex;
            earthMat.uniforms.uHasNight.value = 1.0;
            earthMat.uniformsNeedUpdate = true;
            disposables.push(tex);
            triggerRedraw();
          })
          .catch(() => {});

        // Subtle wispy atmospheric cloud shell (lightweight, never hides real coastlines)
        const cloudTex = createSubtleCloudTexture(maxAniso);
        disposables.push(cloudTex);
        const cloudGeo = new THREE.SphereGeometry(EARTH_R * 1.012, 64, 48);
        const cloudMat = new THREE.MeshStandardMaterial({
          map: cloudTex,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
          roughness: 0.95,
          metalness: 0.0,
        });
        cloudsMesh = new THREE.Mesh(cloudGeo, cloudMat);
        cloudsMesh.visible = showClouds;
        cloudsMesh.renderOrder = 2;
        earthRoot.add(cloudsMesh);
        cloudsMeshRef.current = cloudsMesh;
        disposables.push(cloudGeo, cloudMat);

        // Refined thin Rayleigh outer atmosphere halo
        const atmoGeo = new THREE.SphereGeometry(EARTH_R * 1.045, 64, 48);
        const atmoMat = new THREE.ShaderMaterial({
          uniforms: {
            uSunDir: { value: new THREE.Vector3(sx, sy, sz).normalize() },
            uDayColor: { value: new THREE.Color(0x4ea8ff) },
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
              float rim = pow(clamp(0.56 - dot(vNormalWorld, viewDir), 0.0, 1.0), 3.6);
              float sunAmt = dot(vNormalWorld, normalize(uSunDir));
              float dayFactor = smoothstep(-0.22, 0.42, sunAmt);
              float twilight = exp(-pow((sunAmt + 0.04) * 5.5, 2.0));
              vec3 col = mix(uDayColor * 0.16, uDayColor, dayFactor) + uTwilightColor * twilight * 0.4;
              gl_FragColor = vec4(col, rim * (0.22 + 0.58 * dayFactor));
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

        // Sleek coordinate pin at active site
        const [bx, by, bz] = latLonAltToCartesian(center.lat, center.lon, EARTH_R, 0.008);
        const pin = buildLocationPin(0.24);
        pin.position.set(bx, by, bz);
        _vecA.set(bx, by, bz).normalize();
        _quat.setFromUnitVectors(_up, _vecA);
        pin.quaternion.copy(_quat);
        earthRoot.add(pin);

        // Dedicated OSINT group updated independently without rebuilding Earth scene
        const osintGroup = new THREE.Group();
        osintGroup.name = 'OrbisOsintGroup';
        earthRoot.add(osintGroup);
        osintGroupRef.current = osintGroup;
      } else {
        // =========================================================================
        // MODE 2: REAL SATELLITE-DRAPED AWS TERRARIUM DEM TOPOGRAPHIC BLOCK + NASA 3D TILES
        // =========================================================================
        const camScale = aspect < 1 ? 1.55 : 1.0;
        camera.position.set(10.8 * camScale, 8.2 * camScale, 11.4 * camScale);
        controls.target.set(0, 0.65, 0);
        controls.update();

        const terrainGroup = new THREE.Group();
        terrainGroup.name = 'OrbisRealDemTerrainBlock';
        scene.add(terrainGroup);
        terrainExportGroupRef.current = terrainGroup;

        if (tilesetUrl) {
          // Real NASA AMMOS 3DTilesRendererJS loading user-supplied OGC 3D Tiles tileset.json
          onTerrainStatsRef.current?.({ loading: false });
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
                triggerRedraw();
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
        } else {
          onTilesStatusRef.current?.({ state: 'idle' });
          onTerrainStatsRef.current?.({ loading: true });

          const buildRealTerrainBlock = (patch: RealTerrainPatchData) => {
            if (disposed) return;

            const spanWorld = 14.0;
            const g = patch.gridSize;
            const planeGeo = new THREE.PlaneGeometry(spanWorld, spanWorld, g - 1, g - 1);
            planeGeo.rotateX(-Math.PI / 2);

            const elevSpanM = Math.max(1, patch.maxElevM - patch.minElevM);
            // Physical vertical scale in scene units with controlled exaggeration capped so peaks never clip
            const physicalMetersPerUnit = Math.max(100, patch.spanMeters / spanWorld);
            const rawPeakUnits = (elevSpanM / physicalMetersPerUnit) * terrainExaggeration;
            const targetPeakUnits = Math.max(0.28, Math.min(3.8, rawPeakUnits));
            const heightFactor = targetPeakUnits / elevSpanM;

            const pos = planeGeo.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              const elevM = patch.elevationsM[i] ?? patch.minElevM;
              const y = (elevM - patch.minElevM) * heightFactor;
              pos.setY(i, y);
            }
            planeGeo.computeVertexNormals();

            const maxAniso = renderer.capabilities.getMaxAnisotropy();
            const texLoader = new THREE.TextureLoader();
            const satTex = texLoader.load(patch.imageryDataUrl, () => {
              if (!disposed) triggerRedraw();
            });
            satTex.colorSpace = THREE.SRGBColorSpace;
            satTex.anisotropy = Math.min(8, maxAniso);
            satTex.wrapS = THREE.ClampToEdgeWrapping;
            satTex.wrapT = THREE.ClampToEdgeWrapping;

            const terrainMat = new THREE.MeshStandardMaterial({
              map: satTex,
              color: 0xffffff,
              roughness: 0.88,
              metalness: 0.02,
            });
            const terrainMesh = new THREE.Mesh(planeGeo, terrainMat);
            terrainMesh.receiveShadow = true;
            terrainMesh.castShadow = !isSoftwareGl;
            terrainGroup.add(terrainMesh);
            disposables.push(planeGeo, satTex, terrainMat);

            // Solid dark geological cross-section skirt walls
            const baseY = -0.88;
            const skirtGeo = buildTerrainSkirtGeometry(planeGeo, g, baseY);
            const skirtMat = new THREE.MeshStandardMaterial({
              color: 0x162032,
              roughness: 0.84,
              metalness: 0.14,
            });
            const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
            skirtMesh.receiveShadow = true;
            terrainGroup.add(skirtMesh);
            disposables.push(skirtGeo, skirtMat);

            // Subtle slate framing line around the bottom pedestal
            const rimGeo = new THREE.BoxGeometry(spanWorld + 0.08, 0.08, spanWorld + 0.08);
            const rimMat = new THREE.MeshStandardMaterial({
              color: 0x1e293b,
              roughness: 0.65,
              metalness: 0.35,
            });
            const rimMesh = new THREE.Mesh(rimGeo, rimMat);
            rimMesh.position.y = baseY - 0.02;
            terrainGroup.add(rimMesh);
            disposables.push(rimGeo, rimMat);

            // Single sleek coordinate locator pin anchored flush at exact center elevation
            const midIdx = Math.floor(g / 2) * g + Math.floor(g / 2);
            const centerElevM = patch.elevationsM[midIdx] ?? patch.meanElevM;
            const centerY = (centerElevM - patch.minElevM) * heightFactor;
            const pin = buildLocationPin(0.85);
            pin.position.set(0, centerY, 0);
            terrainGroup.add(pin);

            // Frame camera cleanly onto the relief peak height
            controls.target.set(0, targetPeakUnits * 0.35, 0);
            controls.update();

            onTerrainStatsRef.current?.({
              loading: false,
              minElevM: Math.round(patch.minElevM),
              maxElevM: Math.round(patch.maxElevM),
              meanElevM: Math.round(patch.meanElevM),
              spanMeters: patch.spanMeters,
              zoom: patch.zoom,
            });
            triggerRedraw();
          };

          fetchRealTerrainPatch(center.lat, center.lon, terrainZoom)
            .then(buildRealTerrainBlock)
            .catch((err) => {
              if (disposed) return;
              onTerrainStatsRef.current?.({
                loading: false,
                error: err instanceof Error ? err.message : 'Relief DEM indisponible',
              });
            });
        }
      }

      // Click raycast on Earth sphere to pick coordinates directly on the 3D orbital globe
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

      // Software-WebGL-safe render loop (bounded fenceSync + 80ms pause on SwiftShader, rAF on GPU)
      let rafId = 0;
      let timerId = 0;
      const startTimeMs = performance.now();
      let lastFrameMs = startTimeMs;

      const afterDraw = (cb: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext | null;
        if (!gl || typeof gl.fenceSync !== 'function') {
          timerId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const started = performance.now();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED && performance.now() - started < 180) {
            timerId = window.setTimeout(poll, 10);
          } else {
            if (sync) gl.deleteSync(sync);
            timerId = window.setTimeout(cb, 65);
          }
        };
        timerId = window.setTimeout(poll, 10);
      };

      const renderFrame = () => {
        if (disposed) return;
        const nowMs = performance.now();
        const dt = Math.min(0.1, (nowMs - lastFrameMs) / 1000);
        lastFrameMs = nowMs;

        if (!isSoftwareGl && earthRoot && siderealSpinRef.current) {
          earthRoot.rotation.y += dt * 0.04;
        }
        if (!isSoftwareGl && cloudsMesh && cloudsMesh.visible) {
          cloudsMesh.rotation.y += dt * 0.012;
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
          if (tilesRenderer) {
            afterDraw(tick);
          }
        } else {
          rafId = requestAnimationFrame(tick);
        }
      };

      let renderBusy = false;
      let renderDirty = false;
      const requestRender = () => {
        if (disposed) return;
        if (!isSoftwareGl) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        rafId = requestAnimationFrame(() => {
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
      triggerRedraw = requestRender;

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
        const nextAspect = w / Math.max(1, h);
        camera.aspect = nextAspect;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        if (mode === 'three-planet') {
          const dist = computePlanetCameraDist(nextAspect);
          camera.position.setLength(dist);
          controls.update();
        }
        if (tilesRenderer) tilesRenderer.setResolutionFromRenderer(camera, renderer);
        requestRender();
      };
      window.addEventListener('resize', handleResize);

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        window.clearTimeout(timerId);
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
        earthMaterialRef.current = null;
        atmoMaterialRef.current = null;
        cloudsMeshRef.current = null;
        osintGroupRef.current = null;
        requestRenderRef.current = null;
      };
    }, [mode, center.lat, center.lon, terrainZoom, terrainExaggeration, tilesetUrl]);

    // Sync live GodsEye OSINT satellites, earthquakes, and geodesic arcs AFTER main WebGL scene mount
    useEffect(() => {
      const group = osintGroupRef.current;
      if (!group || mode !== 'three-planet') return;

      while (group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
            obj.geometry?.dispose();
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material?.dispose();
          }
        });
      }

      if (!showOsint || !osintFeed) {
        requestRenderRef.current?.();
        return;
      }

      const EARTH_R = 2.15;
      for (const sat of osintFeed.satellites.slice(0, 8)) {
        const altNorm = 0.16 + Math.min(0.42, (sat.altitudeKm / 1200) * 0.25);
        const [px, py, pz] = latLonAltToCartesian(sat.lat, sat.lon, EARTH_R, altNorm);
        const satModel = buildCompositeSatellite(
          sat.category === 'station' ? 0xf59e0b : sat.category === 'weather' ? 0x34d399 : 0x38bdf8
        );
        satModel.position.set(px, py, pz);
        satModel.lookAt(0, 0, 0);
        group.add(satModel);

        if (sat.orbitTrack.length >= 2) {
          const pts = sat.orbitTrack.map(([oLon, oLat]) => {
            const [ox, oy, oz] = latLonAltToCartesian(oLat, oLon, EARTH_R, altNorm);
            return new THREE.Vector3(ox, oy, oz);
          });
          const trackGeo = new THREE.BufferGeometry().setFromPoints(pts);
          const trackMat = new THREE.LineBasicMaterial({
            color: sat.category === 'station' ? 0xf59e0b : 0x38bdf8,
            transparent: true,
            opacity: 0.42,
          });
          group.add(new THREE.Line(trackGeo, trackMat));
        }
      }

      const topQuakes = [...osintFeed.quakes]
        .sort((a, b) => b.magnitude - a.magnitude)
        .slice(0, 14);

      const pillarMat = new THREE.MeshStandardMaterial({
        color: 0xfb7185,
        emissive: 0xe11d48,
        emissiveIntensity: 0.55,
        roughness: 0.32,
      });

      for (const q of topQuakes) {
        const h = 0.045 + Math.max(0, q.magnitude - 2) * 0.05;
        const pGeo = new THREE.CylinderGeometry(0.01, 0.016, h, 8);
        const pillar = new THREE.Mesh(pGeo, pillarMat);
        const [qx, qy, qz] = latLonAltToCartesian(q.lat, q.lon, EARTH_R, h * 0.5);
        pillar.position.set(qx, qy, qz);
        _vecA.set(qx, qy, qz).normalize();
        pillar.quaternion.setFromUnitVectors(_up, _vecA);
        group.add(pillar);
      }

      for (const q of topQuakes.slice(0, 5)) {
        const { coords } = buildGeodesicArc(center, { lat: q.lat, lon: q.lon }, 32);
        if (coords.length < 3) continue;
        const arcPts = coords.map(([aLon, aLat], idx) => {
          const t = idx / (coords.length - 1);
          const lift = Math.sin(t * Math.PI) * 0.3;
          const [ax, ay, az] = latLonAltToCartesian(aLat, aLon, EARTH_R, 0.012 + lift);
          return new THREE.Vector3(ax, ay, az);
        });
        const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
        const arcMat = new THREE.LineBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.58,
        });
        group.add(new THREE.Line(arcGeo, arcMat));
      }

      requestRenderRef.current?.();
    }, [mode, osintFeed, showOsint, center.lat, center.lon]);

    return (
      <div
        ref={mountRef}
        data-testid={`three-studio-${mode}`}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label={
          mode === 'three-planet'
            ? 'Terre spatiale HD NASA Blue Marble et lumières nocturnes VIIRS'
            : 'Bloc topographique 3D réel AWS Terrarium DEM et orthophoto satellite Esri'
        }
      />
    );
  }
);
