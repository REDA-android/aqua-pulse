export interface Point2D {
  x: number;
  y: number;
}

export interface LeafletSplitClipResult {
  leftClipPath: string;
  rightClipPath: string;
  leftRectClip: string;
  rightRectClip: string;
}

export const MIN_SPLIT_PCT = 6;
export const MAX_SPLIT_PCT = 94;
export const DEFAULT_SPLIT_PCT = 50;

export function clampSplitPct(pct: number): number {
  if (!Number.isFinite(pct)) return DEFAULT_SPLIT_PCT;
  return Math.min(MAX_SPLIT_PCT, Math.max(MIN_SPLIT_PCT, pct));
}

export function computeSplitPctFromPointer(
  clientX: number,
  rectLeft: number,
  rectWidth: number
): number {
  if (!Number.isFinite(clientX) || !Number.isFinite(rectLeft) || !Number.isFinite(rectWidth) || rectWidth <= 0) {
    return DEFAULT_SPLIT_PCT;
  }
  const raw = ((clientX - rectLeft) / rectWidth) * 100;
  return Math.round(clampSplitPct(raw) * 10) / 10;
}

export function nudgeSplitPct(currentPct: number, delta: number): number {
  const base = Number.isFinite(currentPct) ? currentPct : DEFAULT_SPLIT_PCT;
  const step = Number.isFinite(delta) ? delta : 0;
  return Math.round(clampSplitPct(base + step) * 10) / 10;
}

export function pickDefaultCompareIndex(leftIndex: string, currentRight?: string | null): string {
  const normalizedLeft = (leftIndex || 'NDWI').trim();
  const normalizedRight = (currentRight || '').trim();
  if (normalizedRight && normalizedRight !== normalizedLeft) {
    return normalizedRight;
  }
  return normalizedLeft === 'NDWI' ? 'NDVI' : 'NDWI';
}

/**
 * Computes CSS polygon() and rect() clip coordinates in Leaflet layer-pane pixel space.
 * Using explicit pixel polygons avoids zero-box clipping issues on `.leaflet-layer` (width: 0; height: 0)
 * and remains exact across negative pan offsets and zoom animations.
 */
export function computeLeafletSplitPolygons(
  nw: Point2D,
  se: Point2D,
  clipX: number
): LeafletSplitClipResult {
  const x0 = Math.round(nw.x);
  const y0 = Math.round(nw.y);
  const x1 = Math.round(se.x);
  const y1 = Math.round(se.y);
  const cx = Math.round(Math.min(Math.max(clipX, x0), x1));

  return {
    leftClipPath: `polygon(${x0}px ${y0}px, ${cx}px ${y0}px, ${cx}px ${y1}px, ${x0}px ${y1}px)`,
    rightClipPath: `polygon(${cx}px ${y0}px, ${x1}px ${y0}px, ${x1}px ${y1}px, ${cx}px ${y1}px)`,
    leftRectClip: `rect(${y0}px, ${cx}px, ${y1}px, ${x0}px)`,
    rightRectClip: `rect(${y0}px, ${x1}px, ${y1}px, ${cx}px)`,
  };
}
