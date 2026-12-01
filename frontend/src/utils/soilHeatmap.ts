import type { SoilMoistureHeatmapData } from '../types';

export const SOIL_HEATMAP_GRADIENT =
  'linear-gradient(to right, #7f1d1d, #ea580c, #facc15, #2dd4bf, #0ea5e9, #1d4ed8)';

interface ColorStop {
  stop: number;
  rgb: [number, number, number];
}

const HEATMAP_STOPS: ColorStop[] = [
  { stop: 0.0, rgb: [127, 29, 29] },
  { stop: 0.2, rgb: [234, 88, 12] },
  { stop: 0.4, rgb: [250, 204, 21] },
  { stop: 0.6, rgb: [45, 212, 191] },
  { stop: 0.8, rgb: [14, 165, 233] },
  { stop: 1.0, rgb: [29, 78, 216] },
];

export function soilWetnessToRgba(wetness: number, alpha = 212): [number, number, number, number] {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(wetness) ? wetness : 0));

  for (let i = 0; i < HEATMAP_STOPS.length - 1; i++) {
    const a = HEATMAP_STOPS[i];
    const b = HEATMAP_STOPS[i + 1];
    if (clamped >= a.stop && clamped <= b.stop) {
      const t = (clamped - a.stop) / (b.stop - a.stop);
      const r = Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t);
      const g = Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t);
      const bl = Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t);
      return [r, g, bl, alpha];
    }
  }

  const last = HEATMAP_STOPS[HEATMAP_STOPS.length - 1].rgb;
  return [last[0], last[1], last[2], alpha];
}

function latToMercatorY(latDeg: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, latDeg));
  const rad = (clamped * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

function mercatorYToLat(mercY: number): number {
  return ((2 * Math.atan(Math.exp(mercY)) - Math.PI / 2) * 180) / Math.PI;
}

function findBracket(arr: number[], target: number): [number, number, number] {
  if (arr.length <= 1) return [0, 0, 0];
  if (target <= arr[0]) return [0, 0, 0];
  const last = arr.length - 1;
  if (target >= arr[last]) return [last, last, 0];

  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= target) lo = mid;
    else hi = mid;
  }
  const span = arr[hi] - arr[lo];
  const frac = span > 0 ? (target - arr[lo]) / span : 0;
  return [lo, hi, frac];
}

export function sampleBilinearWetnessWithCoverage(
  data: SoilMoistureHeatmapData,
  lat: number,
  lon: number
): { value: number; coverage: number } | null {
  const { lats, lons, values } = data;
  if (lats.length === 0 || lons.length === 0) return null;

  const [r0, r1, fy] = findBracket(lats, lat);
  const [c0, c1, fx] = findBracket(lons, lon);

  const corners: Array<{ val: number | null; weight: number }> = [
    { val: values[r0]?.[c0] ?? null, weight: (1 - fy) * (1 - fx) },
    { val: values[r0]?.[c1] ?? null, weight: (1 - fy) * fx },
    { val: values[r1]?.[c0] ?? null, weight: fy * (1 - fx) },
    { val: values[r1]?.[c1] ?? null, weight: fy * fx },
  ];

  let wSum = 0;
  let vSum = 0;
  for (const c of corners) {
    if (c.val !== null && Number.isFinite(c.val) && c.weight > 0) {
      wSum += c.weight;
      vSum += c.val * c.weight;
    }
  }

  if (wSum <= 0.02) {
    return null;
  }

  return {
    value: vSum / wSum,
    coverage: Math.max(0, Math.min(1, wSum)),
  };
}

export function sampleBilinearWetness(
  data: SoilMoistureHeatmapData,
  lat: number,
  lon: number
): number | null {
  return sampleBilinearWetnessWithCoverage(data, lat, lon)?.value ?? null;
}

/**
 * Generates an RGBA pixel buffer georeferenced in Web Mercator Y so Leaflet's
 * L.imageOverlay aligns with sub-pixel precision across any latitude.
 */
export function buildSoilHeatmapPixelBuffer(
  data: SoilMoistureHeatmapData,
  width = 160,
  height = 160
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  const { lats, lons, values } = data;
  if (lats.length === 0 || lons.length === 0) return buf;

  const [west, south, east, north] = data.bbox;
  const mercSouth = latToMercatorY(south);
  const mercNorth = latToMercatorY(north);
  const lonSpan = Math.max(0.0001, east - west);
  const mercSpan = Math.max(0.0001, mercNorth - mercSouth);
  const stopLast = HEATMAP_STOPS.length - 1;

  // Precompute column brackets once per X column instead of per-pixel binary search
  const colR0 = new Uint16Array(width);
  const colR1 = new Uint16Array(width);
  const colFx = new Float32Array(width);
  const colEdgeFade = new Float32Array(width);

  for (let px = 0; px < width; px++) {
    const tx = width > 1 ? px / (width - 1) : 0;
    const lon = west + tx * lonSpan;
    const [c0, c1, fx] = findBracket(lons, lon);
    colR0[px] = c0;
    colR1[px] = c1;
    colFx[px] = fx;
    const edgeX = tx < 1 - tx ? tx : 1 - tx;
    colEdgeFade[px] = edgeX < 0.06 ? edgeX / 0.06 : 1;
  }

  for (let py = 0; py < height; py++) {
    const ty = height > 1 ? py / (height - 1) : 0;
    const mercY = mercNorth - ty * mercSpan;
    const lat = mercatorYToLat(mercY);
    const [r0, r1, fy] = findBracket(lats, lat);
    const invFy = 1 - fy;
    const row0 = values[r0];
    const row1 = values[r1];

    const edgeY = ty < 1 - ty ? ty : 1 - ty;
    const fadeY = edgeY < 0.06 ? edgeY / 0.06 : 1;

    for (let px = 0; px < width; px++) {
      const c0 = colR0[px];
      const c1 = colR1[px];
      const fx = colFx[px];
      const invFx = 1 - fx;

      let wSum = 0;
      let vSum = 0;

      const v00 = row0?.[c0];
      if (v00 !== null && v00 !== undefined && Number.isFinite(v00)) {
        const w = invFy * invFx;
        wSum += w;
        vSum += v00 * w;
      }
      const v01 = row0?.[c1];
      if (v01 !== null && v01 !== undefined && Number.isFinite(v01)) {
        const w = invFy * fx;
        wSum += w;
        vSum += v01 * w;
      }
      const v10 = row1?.[c0];
      if (v10 !== null && v10 !== undefined && Number.isFinite(v10)) {
        const w = fy * invFx;
        wSum += w;
        vSum += v10 * w;
      }
      const v11 = row1?.[c1];
      if (v11 !== null && v11 !== undefined && Number.isFinite(v11)) {
        const w = fy * fx;
        wSum += w;
        vSum += v11 * w;
      }

      const idx = (py * width + px) * 4;
      if (wSum <= 0.02) {
        buf[idx + 3] = 0;
        continue;
      }

      const val = vSum / wSum;
      const coverage = wSum < 1 ? wSum : 1;
      const fadeX = colEdgeFade[px];
      const edgeFade = fadeX < fadeY ? fadeX : fadeY;
      const smoothCoverage = coverage * Math.sqrt(coverage);
      const baseAlpha = Math.round(205 * edgeFade * smoothCoverage);

      const clamped = val < 0 ? 0 : val > 1 ? 1 : val;
      let r = HEATMAP_STOPS[stopLast].rgb[0];
      let g = HEATMAP_STOPS[stopLast].rgb[1];
      let b = HEATMAP_STOPS[stopLast].rgb[2];

      for (let i = 0; i < stopLast; i++) {
        const a = HEATMAP_STOPS[i];
        const next = HEATMAP_STOPS[i + 1];
        if (clamped >= a.stop && clamped <= next.stop) {
          const t = (clamped - a.stop) / (next.stop - a.stop);
          r = Math.round(a.rgb[0] + (next.rgb[0] - a.rgb[0]) * t);
          g = Math.round(a.rgb[1] + (next.rgb[1] - a.rgb[1]) * t);
          b = Math.round(a.rgb[2] + (next.rgb[2] - a.rgb[2]) * t);
          break;
        }
      }

      const modStep = Math.abs(((val * 5) % 1) - 0.5);
      const isContour = modStep > 0.47 && coverage > 0.75;

      buf[idx] = isContour ? Math.min(255, Math.round(r * 0.86 + 34)) : r;
      buf[idx + 1] = isContour ? Math.min(255, Math.round(g * 0.86 + 34)) : g;
      buf[idx + 2] = isContour ? Math.min(255, Math.round(b * 0.86 + 34)) : b;
      buf[idx + 3] = baseAlpha;
    }
  }

  return buf;
}

export function renderSoilHeatmapToDataUrl(
  data: SoilMoistureHeatmapData,
  width = 160,
  height = 160
): string | null {
  if (typeof document === 'undefined' || data.point_count === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const pixels = buildSoilHeatmapPixelBuffer(data, width, height);
  const imgData = ctx.createImageData(width, height);
  imgData.data.set(pixels);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}
