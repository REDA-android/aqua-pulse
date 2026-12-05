/**
 * Pure optical physics & Signed Distance Field (SDF) math for true Apple-style
 * Liquid Glass refraction (inspired by rdev/liquid-glass-react, lucaperullo/simple-liquid-glass,
 * and nikdelvin/liquid-glass).
 *
 * Computes:
 * 1. Exact rounded-rectangle Signed Distance Field (SDF) and unit outward surface normals
 * 2. Convex squircle glass bezel profile & Snell's Law refraction displacement vectors
 * 3. Deterministic RGBA displacement map pixel buffers (R = dx, G = dy, neutral 128)
 * 4. Fresnel specular rim highlight buffers and chromatic aberration SVG color matrices
 *
 * Zero DOM dependencies in core math so every invariant is verified via node:test.
 */

export interface OpticalMapParams {
  width: number;
  height: number;
  cornerRadius: number;
  bezelWidth: number;
  /** Index of refraction (glass ~ 1.48 - 1.55) */
  ior?: number;
}

export interface OpticalMapBuffer {
  width: number;
  height: number;
  /** RGBA Uint8ClampedArray (length = width * height * 4) for feDisplacementMap */
  data: Uint8ClampedArray;
  /** Maximum normalized displacement magnitude observed (0..1) */
  maxMagnitude: number;
}

export interface ChromaticFilterConfig {
  redScale: number;
  greenScale: number;
  blueScale: number;
  redMatrix: string;
  greenMatrix: string;
  blueMatrix: string;
}

const DEFAULT_IOR = 1.52;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Quantizes layout dimensions into 16px buckets (clamped to safe bounds) so
 * ResizeObserver does not regenerate displacement canvases on sub-pixel jitter.
 */
export function quantizeSurfaceSize(
  width: number,
  height: number,
  step = 16
): { width: number; height: number } {
  const safeStep = Math.max(4, Math.round(step));
  const w = clamp(Math.ceil(width / safeStep) * safeStep, 48, 512);
  const h = clamp(Math.ceil(height / safeStep) * safeStep, 32, 512);
  return { width: w, height: h };
}

/**
 * Exact Signed Distance Field for a centered axis-aligned rounded rectangle.
 * Negative values are inside the shape, 0 on the boundary, positive outside.
 */
export function roundedBoxSdf(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  radius: number
): number {
  const r = clamp(radius, 0, Math.min(halfW, halfH));
  const qx = Math.abs(px) - (halfW - r);
  const qy = Math.abs(py) - (halfH - r);
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  const outsideDist = Math.hypot(outX, outY);
  const insideDist = Math.min(Math.max(qx, qy), 0);
  return outsideDist + insideDist - r;
}

/**
 * Analytical outward unit normal of the rounded-box SDF via central differences.
 */
export function roundedBoxNormal(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  radius: number
): { nx: number; ny: number } {
  const eps = 0.75;
  const dx =
    roundedBoxSdf(px + eps, py, halfW, halfH, radius) -
    roundedBoxSdf(px - eps, py, halfW, halfH, radius);
  const dy =
    roundedBoxSdf(px, py + eps, halfW, halfH, radius) -
    roundedBoxSdf(px, py - eps, halfW, halfH, radius);
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { nx: 0, ny: 0 };
  return { nx: dx / len, ny: dy / len };
}

/**
 * Smooth convex squircle bezel height profile h(t) for t in [0, 1] where
 * t = 0 is the outer edge and t = 1 is the flat interior plateau.
 * Matches Apple Liquid Glass steep-edge lens curvature: h(t) = (1 - (1 - t)^4)^(1/4).
 */
export function convexBezelHeight(t: number): number {
  const u = clamp(t, 0, 1);
  const inv = 1 - u;
  return Math.pow(Math.max(0, 1 - inv * inv * inv * inv), 0.25);
}

/**
 * Computes normalized Snell's Law refraction displacement magnitude (0..1) at a distance
 * `distFromEdge` pixels inside the rounded glass border.
 *
 * - In the flat interior (`distFromEdge >= bezelWidth`), returns 0 so text & data stay razor-sharp.
 * - Along the curved bezel (`0 <= distFromEdge < bezelWidth`), computes the optical slope
 *   dh/dt and applies Snell's Law bending for glass (IOR ~ 1.52).
 */
export function computeSnellRefractionMagnitude(
  distFromEdge: number,
  bezelWidth: number,
  ior = DEFAULT_IOR
): number {
  if (bezelWidth <= 0 || distFromEdge < 0 || distFromEdge >= bezelWidth) {
    return 0;
  }
  const t = clamp(distFromEdge / bezelWidth, 0.002, 0.998);
  const dt = 0.002;
  const h0 = convexBezelHeight(Math.max(0, t - dt));
  const h1 = convexBezelHeight(Math.min(1, t + dt));
  const slope = Math.max(0, (h1 - h0) / (2 * dt));

  // Angle of incidence relative to vertical incoming light ray
  const incidentAngle = Math.atan(slope);
  const sinTheta1 = Math.sin(incidentAngle);
  const sinTheta2 = clamp(sinTheta1 / Math.max(1.05, ior), -0.999, 0.999);
  const refractedAngle = Math.asin(sinTheta2);
  const deflection = Math.max(0, incidentAngle - refractedAngle);

  // Taper smoothly to 0 right at the interior boundary (t -> 1) and outer edge (t -> 0)
  const edgeSmooth = Math.sin(clamp(t * Math.PI, 0, Math.PI));
  const raw = Math.tan(deflection) * (0.45 + 0.55 * edgeSmooth);
  return clamp(raw, 0, 1);
}

/**
 * Generates a deterministic RGBA displacement map buffer for SVG `<feDisplacementMap>`.
 * - Neutral (zero refraction) encodes to R = 128, G = 128.
 * - Positive/negative horizontal refraction encodes into R (0..255).
 * - Positive/negative vertical refraction encodes into G (0..255).
 */
export function computeDisplacementMapBuffer(params: OpticalMapParams): OpticalMapBuffer {
  const width = Math.max(8, Math.round(params.width));
  const height = Math.max(8, Math.round(params.height));
  const halfW = width / 2;
  const halfH = height / 2;
  const radius = clamp(params.cornerRadius, 0, Math.min(halfW, halfH));
  const bezelWidth = clamp(params.bezelWidth, 2, Math.min(halfW, halfH));
  const ior = params.ior ?? DEFAULT_IOR;

  const data = new Uint8ClampedArray(width * height * 4);
  const rawDx = new Float32Array(width * height);
  const rawDy = new Float32Array(width * height);
  let maxMag = 0;

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const sdf = roundedBoxSdf(px, py, halfW, halfH, radius);
      const idx = y * width + x;

      if (sdf <= 0) {
        const distFromEdge = -sdf;
        const mag = computeSnellRefractionMagnitude(distFromEdge, bezelWidth, ior);
        if (mag > 0) {
          const { nx, ny } = roundedBoxNormal(px, py, halfW, halfH, radius);
          // Convex lens pulls peripheral rays slightly inward along -normal
          const dx = -nx * mag;
          const dy = -ny * mag;
          rawDx[idx] = dx;
          rawDy[idx] = dy;
          const absMag = Math.hypot(dx, dy);
          if (absMag > maxMag) maxMag = absMag;
        }
      }
    }
  }

  const norm = maxMag > 1e-4 ? 1 / maxMag : 1;

  for (let i = 0; i < width * height; i++) {
    const dx = clamp(rawDx[i] * norm, -1, 1);
    const dy = clamp(rawDy[i] * norm, -1, 1);
    const offset = i * 4;
    data[offset] = Math.round(128 + dx * 127);
    data[offset + 1] = Math.round(128 + dy * 127);
    data[offset + 2] = 128;
    data[offset + 3] = 255;
  }

  return { width, height, data, maxMagnitude: maxMag };
}

/**
 * Generates an SVG chromatic aberration configuration (R/G/B dispersion scales + channel matrices)
 * used by `<LiquidGlassSurface>` to split prism edge colors subtly like physical glass.
 */
export function buildChromaticFilterConfig(
  displacementScale: number,
  aberrationIntensity: number
): ChromaticFilterConfig {
  const base = clamp(displacementScale, 0, 80);
  const delta = clamp(aberrationIntensity, 0, 6) * 1.45;
  return {
    redScale: Number((base + delta).toFixed(2)),
    greenScale: Number(base.toFixed(2)),
    blueScale: Number(Math.max(0, base - delta).toFixed(2)),
    redMatrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
    greenMatrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
    blueMatrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
  };
}

// Browser-only LRU data-URL cache for displacement maps (never touches DOM during SSR/tests)
const displacementUrlCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 48;

/**
 * Renders the SDF Snell refraction displacement buffer into a cached PNG data URL
 * for use inside `<feImage href={...} />`. Returns null if Canvas 2D is unavailable.
 */
export function getCachedDisplacementMapUrl(params: OpticalMapParams): string | null {
  if (typeof document === 'undefined') return null;

  const q = quantizeSurfaceSize(params.width, params.height, 16);
  // Scale down map canvas to max 256px on longest edge for instant GPU upload & crisp interpolation
  const scale = Math.min(1, 256 / Math.max(q.width, q.height));
  const mapW = Math.max(32, Math.round(q.width * scale));
  const mapH = Math.max(24, Math.round(q.height * scale));
  const scaledRadius = Math.round(params.cornerRadius * scale);
  const scaledBezel = Math.max(4, Math.round(params.bezelWidth * scale));
  const ior = Number((params.ior ?? DEFAULT_IOR).toFixed(2));

  const key = `${mapW}x${mapH}:r${scaledRadius}:b${scaledBezel}:i${ior}`;
  const cached = displacementUrlCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = mapW;
  canvas.height = mapH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const buffer = computeDisplacementMapBuffer({
    width: mapW,
    height: mapH,
    cornerRadius: scaledRadius,
    bezelWidth: scaledBezel,
    ior,
  });

  const imgData = ctx.createImageData(mapW, mapH);
  imgData.data.set(buffer.data);
  ctx.putImageData(imgData, 0, 0);

  const dataUrl = canvas.toDataURL('image/png');
  if (displacementUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = displacementUrlCache.keys().next().value;
    if (oldestKey) displacementUrlCache.delete(oldestKey);
  }
  displacementUrlCache.set(key, dataUrl);
  return dataUrl;
}
