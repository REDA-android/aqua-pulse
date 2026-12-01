export const PHI = 1.61803398875;
export const PHI_MAJOR_RATIO = 0.618;
export const PHI_MINOR_RATIO = 0.382;

export const MOBILE_BOTTOM_NAV_HEIGHT = 60;
export const MOBILE_TOP_BAR_HEIGHT = 56;

export type ViewportMode = 'mobile-portrait' | 'mobile-landscape' | 'desktop';
export type DeviceShell = 'phone' | 'tablet' | 'desktop';
export type SheetDetent = 'compact' | 'minor' | 'major';
export type LandscapeSplitMode = 'map-major' | 'panel-major' | 'map-only';

export interface GoldenSheetMetrics {
  usableHeight: number;
  sheetHeightPx: number;
  mapVisiblePx: number;
  mapRatioPct: number;
  sheetRatioPct: number;
  minorHeightPx: number;
  majorHeightPx: number;
}

export interface LandscapeSplitMetrics {
  mapPct: number;
  panelPct: number;
  ratioLabel: string;
}

/**
 * Classifies the active viewport into one of three completely independent UI shells:
 * - 'phone': Smartphones in portrait (< 768px) or compact landscape (< 920px wide & < 500px tall)
 * - 'tablet': Tablets in portrait or landscape (768px..1179px) & large phablets in landscape
 * - 'desktop': PCs & laptops (>= 1180px wide with desktop vertical space >= 540px)
 */
export function resolveDeviceShell(width: number, height: number): DeviceShell {
  const safeW = Math.max(0, width);
  const safeH = Math.max(0, height);

  if (safeW < 768) {
    return 'phone';
  }

  if (safeW < 920 && safeW > safeH && safeH < 500) {
    return 'phone';
  }

  if (safeW < 1180 || safeH < 540) {
    return 'tablet';
  }

  return 'desktop';
}

/**
 * Classifies the active viewport orientation mode for layout metrics:
 * - mobile-portrait: Phones in vertical orientation (width < 768 and height >= width)
 * - mobile-landscape: Phones rotated horizontally (width > height, compact height < 540, width < 1024)
 * - desktop: Tablets & Desktops (>= 768px with desktop-class vertical space)
 */
export function resolveViewportMode(width: number, height: number): ViewportMode {
  const safeW = Math.max(0, width);
  const safeH = Math.max(0, height);

  if (safeW < 1024 && safeW > safeH && safeH < 540) {
    return 'mobile-landscape';
  }

  if (safeW < 768) {
    return safeW > safeH && safeH < 640 ? 'mobile-landscape' : 'mobile-portrait';
  }

  return 'desktop';
}

/**
 * Computes exact Golden Ratio (1.61 -> 61.8% / 38.2%) sheet & map heights
 * for the mobile portrait 3-detent bottom sheet.
 */
export function computeGoldenSheetMetrics(
  viewportHeight: number,
  detent: SheetDetent
): GoldenSheetMetrics {
  const usableHeight = Math.max(240, Math.round(viewportHeight - MOBILE_BOTTOM_NAV_HEIGHT));
  const minorHeightPx = Math.round(usableHeight * PHI_MINOR_RATIO);
  const majorHeightPx = Math.round(usableHeight * PHI_MAJOR_RATIO);

  if (detent === 'compact') {
    return {
      usableHeight,
      sheetHeightPx: 0,
      mapVisiblePx: usableHeight,
      mapRatioPct: 100,
      sheetRatioPct: 0,
      minorHeightPx,
      majorHeightPx,
    };
  }

  if (detent === 'minor') {
    return {
      usableHeight,
      sheetHeightPx: minorHeightPx,
      mapVisiblePx: Math.max(0, usableHeight - minorHeightPx),
      mapRatioPct: 61.8,
      sheetRatioPct: 38.2,
      minorHeightPx,
      majorHeightPx,
    };
  }

  return {
    usableHeight,
    sheetHeightPx: majorHeightPx,
    mapVisiblePx: Math.max(0, usableHeight - majorHeightPx),
    mapRatioPct: 38.2,
    sheetRatioPct: 61.8,
    minorHeightPx,
    majorHeightPx,
  };
}

/**
 * Resolves the magnetic target detent after a vertical touch drag on the bottom sheet handle.
 * Negative deltaY / velocityY indicates dragging UP (expanding the sheet).
 */
export function resolveNextDetentFromDrag(
  startDetent: SheetDetent,
  deltaY: number,
  velocityY: number,
  usableHeight: number
): SheetDetent {
  const order: SheetDetent[] = ['compact', 'minor', 'major'];
  const startIdx = order.indexOf(startDetent);

  // Fast vertical flick steps cleanly one detent in the flick direction
  if (Math.abs(velocityY) >= 0.45 && Math.abs(deltaY) >= 24) {
    if (velocityY < 0) {
      return order[Math.min(order.length - 1, startIdx + 1)];
    }
    return order[Math.max(0, startIdx - 1)];
  }

  const heights: Record<SheetDetent, number> = {
    compact: 0,
    minor: usableHeight * PHI_MINOR_RATIO,
    major: usableHeight * PHI_MAJOR_RATIO,
  };

  const projectedHeight = Math.max(
    0,
    Math.min(heights.major, heights[startDetent] - deltaY)
  );

  let closest: SheetDetent = startDetent;
  let minDistance = Infinity;
  for (const detent of order) {
    const dist = Math.abs(projectedHeight - heights[detent]);
    if (dist < minDistance) {
      minDistance = dist;
      closest = detent;
    }
  }

  return closest;
}

/**
 * Toggles between the two open Golden Ratio detents (38.2% <-> 61.8%).
 */
export function toggleOpenGoldenDetent(current: SheetDetent): SheetDetent {
  return current === 'major' ? 'minor' : 'major';
}

/**
 * Computes exact Golden Ratio horizontal column splits for Mobile Landscape mode.
 */
export function computeLandscapeSplit(mode: LandscapeSplitMode): LandscapeSplitMetrics {
  if (mode === 'panel-major') {
    return { mapPct: 38.2, panelPct: 61.8, ratioLabel: '38.2 / 61.8' };
  }
  if (mode === 'map-only') {
    return { mapPct: 100, panelPct: 0, ratioLabel: '100% Carte' };
  }
  return { mapPct: 61.8, panelPct: 38.2, ratioLabel: '61.8 / 38.2' };
}
