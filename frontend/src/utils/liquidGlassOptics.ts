/**
 * Pure optical physics & Signed Distance Field (SDF) math for authentic Apple iOS 26 / macOS Tahoe
 * Liquid Glass refraction (inspired by rdev/liquid-glass-react, ybouane/liquidglass,
 * Kyant0/AndroidLiquidGlass, liquidglassdesign.com, YeSuX/liquid-glass, and nikdelvin/liquid-glass).
 *
 * Computes:
 * 1. Exact rounded-rectangle Signed Distance Field (SDF) and unit outward surface normals
 * 2. Convex squircle glass bezel profile & Snell's Law refraction displacement vectors
 * 3. Deterministic RGBA displacement map pixel buffers (R = dx, G = dy, neutral 128)
 * 4. Dual-light directional Fresnel specular rim caustic buffers (top-left key + bottom-right bounce)
 * 5. Chromatic prism dispersion SVG filter configs & adaptive optical tone presets
 *
 * Zero DOM dependencies in core math so every invariant is verified via node:test.
 */

export type LiquidGlassTone = 'regular' | 'elevated' | 'subtle' | 'clear';

export interface OpticalMapParams {
  width: number;
  height: number;
  cornerRadius: number;
  bezelWidth: number;
  /** Index of refraction (optical crown glass ~ 1.50 - 1.54) */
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

export interface SpecularMapBuffer {
  width: number;
  height: number;
  /** RGBA Uint8ClampedArray encoding dual-light Fresnel specular caustic rim */
  data: Uint8ClampedArray;
  /** Peak alpha observed along the specular rim (0..255) */
  peakAlpha: number;
}

export interface ChromaticFilterConfig {
  redScale: number;
  greenScale: number;
  blueScale: number;
  redMatrix: string;
  greenMatrix: string;
  blueMatrix: string;
}

export interface OpticalPreset {
  preBlurStdDev: number;
  backdropBlurPx: number;
  displacementScale: number;
  aberrationIntensity: number;
  saturation: number;
  brightness: number;
  contrast: number;
  specularOpacity: number;
  enableRefraction: boolean;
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
 *   dh/dt and applies Snell's Law bending for crown glass (IOR ~ 1.52), maintaining strong
 *   peripheral lens refraction right near the curved rim.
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

  // Smooth C1 fade into the flat interior (t -> 1) while preserving crisp outer-rim bending
  const interiorFade = Math.pow(Math.cos(clamp(t * Math.PI * 0.5, 0, Math.PI * 0.5)), 0.7);
  const outerAntiAlias = clamp(t / 0.06, 0.25, 1);
  const raw = Math.tan(deflection) * (0.35 + 0.65 * interiorFade) * outerAntiAlias;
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
          // Convex lens pulls peripheral rays inward along -normal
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
 * Generates a dual-light directional Fresnel specular rim caustic buffer from the rounded-box SDF.
 * Models an upper-left studio key light (-0.72, -0.69) and a lower-right cool sky caustic bounce
 * (0.68, 0.73), producing the unmistakable Apple Liquid Glass curved-edge luminance gleam.
 * Flat interior pixels remain completely transparent (alpha = 0).
 */
export function computeSpecularHighlightBuffer(params: OpticalMapParams): SpecularMapBuffer {
  const width = Math.max(8, Math.round(params.width));
  const height = Math.max(8, Math.round(params.height));
  const halfW = width / 2;
  const halfH = height / 2;
  const radius = clamp(params.cornerRadius, 0, Math.min(halfW, halfH));
  const rimWidth = clamp(Math.min(params.bezelWidth * 0.42, 6), 2, Math.min(halfW, halfH));

  const data = new Uint8ClampedArray(width * height * 4);
  let peakAlpha = 0;

  // Normalized key light (top-left) and secondary caustic bounce (bottom-right)
  const keyX = -0.72;
  const keyY = -0.69;
  const bounceX = 0.68;
  const bounceY = 0.73;

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const sdf = roundedBoxSdf(px, py, halfW, halfH, radius);
      const offset = (y * width + x) * 4;

      if (sdf <= 0) {
        const distFromEdge = -sdf;
        if (distFromEdge < rimWidth) {
          const { nx, ny } = roundedBoxNormal(px, py, halfW, halfH, radius);
          // Strong Fresnel grazing falloff right along outer 2-5px curved rim
          const u = clamp(distFromEdge / rimWidth, 0, 1);
          const fresnelBand = Math.pow(1 - u, 2.2);

          const keyDot = Math.max(0, nx * keyX + ny * keyY);
          const bounceDot = Math.max(0, nx * bounceX + ny * bounceY);

          const keySpec = Math.pow(keyDot, 1.4) * 0.92;
          const bounceSpec = Math.pow(bounceDot, 1.7) * 0.56;
          const ambientEdge = 0.14;

          const intensity = clamp((ambientEdge + keySpec + bounceSpec) * fresnelBand, 0, 1);
          const alpha = Math.round(intensity * 255);
          if (alpha > peakAlpha) peakAlpha = alpha;

          // Key light is crisp pure white; bottom-right caustic bounce shifts slightly toward ice-cyan
          const bounceMix = clamp(bounceSpec / Math.max(0.01, keySpec + bounceSpec + 0.1), 0, 1);
          data[offset] = Math.round(255 - bounceMix * 52); // R: 255 -> 203
          data[offset + 1] = Math.round(255 - bounceMix * 16); // G: 255 -> 239
          data[offset + 2] = 255; // B: 255
          data[offset + 3] = alpha;
          continue;
        }
      }

      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
      data[offset + 3] = 0;
    }
  }

  return { width, height, data, peakAlpha };
}

/**
 * Generates an SVG chromatic aberration configuration (R/G/B dispersion scales + channel matrices)
 * used by `<LiquidGlassSurface>` to split prism edge colors subtly like optical crown glass.
 */
export function buildChromaticFilterConfig(
  displacementScale: number,
  aberrationIntensity: number
): ChromaticFilterConfig {
  const base = clamp(displacementScale, 0, 80);
  const delta = clamp(aberrationIntensity, 0, 6) * 1.85;
  return {
    redScale: Number((base + delta).toFixed(2)),
    greenScale: Number(base.toFixed(2)),
    blueScale: Number(Math.max(0, base - delta).toFixed(2)),
    redMatrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
    greenMatrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
    blueMatrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
  };
}

/**
 * Resolves balanced Liquid Glass optical parameters per surface tone & hardware capability.
 * Keeps floating pills crystal-refractive while guaranteeing WCAG AA readability inside panels.
 */
export function resolveLiquidGlassOpticalPreset(options: {
  tone: LiquidGlassTone;
  perfTier: 'high' | 'lite';
  reducedMotion?: boolean;
}): OpticalPreset {
  if (options.perfTier === 'lite') {
    return {
      preBlurStdDev: 0,
      backdropBlurPx: 0,
      displacementScale: 0,
      aberrationIntensity: 0,
      saturation: 1,
      brightness: 1,
      contrast: 1,
      specularOpacity: 0,
      enableRefraction: false,
    };
  }

  const damp = options.reducedMotion ? 0.6 : 1;

  switch (options.tone) {
    case 'clear':
      return {
        preBlurStdDev: 0.7,
        backdropBlurPx: 6,
        displacementScale: Math.round(34 * damp),
        aberrationIntensity: Number((2.2 * damp).toFixed(2)),
        saturation: 2.05,
        brightness: 1.12,
        contrast: 1.06,
        specularOpacity: 0.92,
        enableRefraction: true,
      };
    case 'subtle':
      return {
        preBlurStdDev: 0.9,
        backdropBlurPx: 8,
        displacementScale: Math.round(28 * damp),
        aberrationIntensity: Number((1.7 * damp).toFixed(2)),
        saturation: 1.88,
        brightness: 1.08,
        contrast: 1.04,
        specularOpacity: 0.78,
        enableRefraction: true,
      };
    case 'elevated':
      return {
        preBlurStdDev: 1.2,
        backdropBlurPx: 14,
        displacementScale: Math.round(30 * damp),
        aberrationIntensity: Number((1.9 * damp).toFixed(2)),
        saturation: 1.92,
        brightness: 1.07,
        contrast: 1.05,
        specularOpacity: 0.88,
        enableRefraction: true,
      };
    case 'regular':
    default:
      return {
        preBlurStdDev: 0.85,
        backdropBlurPx: 10,
        displacementScale: Math.round(32 * damp),
        aberrationIntensity: Number((2.0 * damp).toFixed(2)),
        saturation: 1.98,
        brightness: 1.1,
        contrast: 1.05,
        specularOpacity: 0.86,
        enableRefraction: true,
      };
  }
}

export interface OpticalMapUrls {
  displacementUrl: string;
  specularUrl: string;
}

// Browser-only LRU data-URL caches (never touches DOM during SSR/tests)
const opticalUrlsCache = new Map<string, OpticalMapUrls>();
const MAX_CACHE_ENTRIES = 64;

function renderBufferToPngDataUrl(width: number, height: number, data: Uint8ClampedArray): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imgData = ctx.createImageData(width, height);
  imgData.data.set(data);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Renders both the SDF Snell refraction displacement buffer AND the dual-light Fresnel
 * specular caustic rim buffer into cached PNG data URLs for `<feImage />`.
 */
export function getCachedOpticalMapUrls(params: OpticalMapParams): OpticalMapUrls | null {
  if (typeof document === 'undefined') return null;

  const q = quantizeSurfaceSize(params.width, params.height, 16);
  const scale = Math.min(1, 256 / Math.max(q.width, q.height));
  const mapW = Math.max(32, Math.round(q.width * scale));
  const mapH = Math.max(24, Math.round(q.height * scale));
  const scaledRadius = Math.round(params.cornerRadius * scale);
  const scaledBezel = Math.max(4, Math.round(params.bezelWidth * scale));
  const ior = Number((params.ior ?? DEFAULT_IOR).toFixed(2));

  const key = `${mapW}x${mapH}:r${scaledRadius}:b${scaledBezel}:i${ior}`;
  const cached = opticalUrlsCache.get(key);
  if (cached) return cached;

  const dispBuffer = computeDisplacementMapBuffer({
    width: mapW,
    height: mapH,
    cornerRadius: scaledRadius,
    bezelWidth: scaledBezel,
    ior,
  });
  const specBuffer = computeSpecularHighlightBuffer({
    width: mapW,
    height: mapH,
    cornerRadius: scaledRadius,
    bezelWidth: scaledBezel,
    ior,
  });

  const displacementUrl = renderBufferToPngDataUrl(mapW, mapH, dispBuffer.data);
  const specularUrl = renderBufferToPngDataUrl(mapW, mapH, specBuffer.data);
  if (!displacementUrl || !specularUrl) return null;

  const entry: OpticalMapUrls = { displacementUrl, specularUrl };
  if (opticalUrlsCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = opticalUrlsCache.keys().next().value;
    if (oldestKey) opticalUrlsCache.delete(oldestKey);
  }
  opticalUrlsCache.set(key, entry);
  return entry;
}

/**
 * Backwards-compatible helper returning only the displacement PNG data URL.
 */
export function getCachedDisplacementMapUrl(params: OpticalMapParams): string | null {
  return getCachedOpticalMapUrls(params)?.displacementUrl ?? null;
}
