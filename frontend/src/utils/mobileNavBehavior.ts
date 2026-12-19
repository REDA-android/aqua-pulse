import { StudioTab } from '../types';

export type PhoneBarVisualMode = 'expanded' | 'minimized' | 'retracted';

export interface PhoneNavMetrics {
  isCompactPhone: boolean;
  isTinyPhone: boolean;
  isLandscapePhone: boolean;
  tabHeightPx: number;
  tabInsetPx: number;
  barHeightPx: number;
  barBottomOffsetPx: number;
  fabSizePx: number;
  floatingGapPx: number;
  overlayBottomPx: number;
  retractedShiftPx: number;
  panDropOffsetPx: number;
}

export interface PhoneTopBarLayout {
  isUltraNarrow: boolean;
  isLandscape: boolean;
  showEcoInTopBar: boolean;
  showAuthLabelInTopBar: boolean;
  searchPlaceholder: string;
  gapPx: number;
}

export interface ResolvePhoneBarModeInput {
  isMapView: boolean;
  voiceFullscreenActive: boolean;
  splashActive: boolean;
  basemapPickerOpen: boolean;
  mapSheetExpanded: boolean;
  aoiDrawModeActive: boolean;
  isMapInteracting: boolean;
  userMinimized: boolean;
  studioScrolledDown: boolean;
  activeTab: StudioTab;
}

/**
 * Computes responsive phone top-bar control visibility & labels so Search, 3D Map,
 * Layers, Eco, and Connection never overflow or clip on any smartphone display (320px..920px).
 */
export function computePhoneTopBarLayout(
  viewportWidth: number,
  viewportHeight: number
): PhoneTopBarLayout {
  const safeW = Math.max(280, Number.isFinite(viewportWidth) ? viewportWidth : 375);
  const safeH = Math.max(320, Number.isFinite(viewportHeight) ? viewportHeight : 667);
  const isLandscape = safeW > safeH && safeH < 500;
  const isUltraNarrow = safeW < 360;
  const showEcoInTopBar = safeW >= 360;
  const showAuthLabelInTopBar = safeW >= 412;
  const searchPlaceholder = isUltraNarrow
    ? 'Lieu...'
    : safeW >= 430
    ? 'Rechercher lieu, GPS...'
    : 'Rechercher...';

  return {
    isUltraNarrow,
    isLandscape,
    showEcoInTopBar,
    showAuthLabelInTopBar,
    searchPlaceholder,
    gapPx: isUltraNarrow ? 4 : 6,
  };
}

/**
 * Computes compact, thumb-friendly phone navigation & overlay geometry
 * calibrated for small viewports (<= 375px wide, <= 680px tall, or landscape phones)
 * while maintaining >= 44px portrait touch targets and staying under the 15% sticky height cap.
 */
export function computePhoneNavMetrics(
  viewportWidth: number,
  viewportHeight: number
): PhoneNavMetrics {
  const safeW = Math.max(280, Number.isFinite(viewportWidth) ? viewportWidth : 375);
  const safeH = Math.max(320, Number.isFinite(viewportHeight) ? viewportHeight : 667);

  const isLandscapePhone = safeW > safeH && safeH < 500;
  const isTinyPhone = safeW <= 345 || safeH <= 600;
  const isCompactPhone = isLandscapePhone || safeW <= 375 || safeH <= 680;

  const tabHeightPx = isLandscapePhone ? 40 : 44;
  const tabInsetPx = isCompactPhone ? 2 : 3;
  const barHeightPx = tabHeightPx + tabInsetPx * 2;
  const barBottomOffsetPx = isLandscapePhone ? 6 : isTinyPhone ? 8 : isCompactPhone ? 10 : 12;
  const fabSizePx = isLandscapePhone ? 42 : isCompactPhone ? 44 : 46;
  const floatingGapPx = isLandscapePhone ? 6 : isCompactPhone ? 8 : 10;
  const overlayBottomPx = barBottomOffsetPx + barHeightPx + floatingGapPx;
  const retractedShiftPx = barHeightPx + barBottomOffsetPx + 24;
  const panDropOffsetPx = barHeightPx + floatingGapPx - 2;

  return {
    isCompactPhone,
    isTinyPhone,
    isLandscapePhone,
    tabHeightPx,
    tabInsetPx,
    barHeightPx,
    barBottomOffsetPx,
    fabSizePx,
    floatingGapPx,
    overlayBottomPx,
    retractedShiftPx,
    panDropOffsetPx,
  };
}

/**
 * Resolves the active visual state of the mobile bottom navigation bar:
 * - 'retracted': hidden only when fullscreen Voice, Splash, or AOI drawing tools occupy the screen
 * - 'minimized': collapsed into a single circular icon button docked at bottom-left (X-style compact mode)
 * - 'expanded': normal 5-tab Liquid Glass bottom bar
 */
export function resolvePhoneBarMode(input: ResolvePhoneBarModeInput): PhoneBarVisualMode {
  if (input.voiceFullscreenActive || input.splashActive) {
    return 'retracted';
  }

  if (input.isMapView) {
    if (input.aoiDrawModeActive) {
      return 'retracted';
    }
    if (input.userMinimized && !input.mapSheetExpanded && !input.basemapPickerOpen) {
      return 'minimized';
    }
    return 'expanded';
  }

  if (
    input.activeTab !== 'assistant' &&
    (input.studioScrolledDown || input.userMinimized) &&
    !input.basemapPickerOpen
  ) {
    return 'minimized';
  }

  return 'expanded';
}

/**
 * Determines whether the Studio scroller should collapse the bottom bar into its circular button
 * on downward scroll and keep it collapsed all the way to the bottom (e.g., "Charger plus"),
 * only re-expanding on deliberate upward scroll (>= 28px) or returning to the top.
 */
export function computeStudioScrollHidden(
  anchorScrollTop: number,
  nextScrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  currentlyHidden: boolean,
  direction: 'up' | 'down' = nextScrollTop >= anchorScrollTop ? 'down' : 'up'
): boolean {
  if (scrollHeight <= clientHeight + 36) {
    return false;
  }
  if (nextScrollTop <= 16) {
    return false;
  }

  if (direction === 'down') {
    if (nextScrollTop - anchorScrollTop >= 14 || nextScrollTop >= 48) {
      return true;
    }
    return currentlyHidden;
  }

  if (anchorScrollTop - nextScrollTop >= 28) {
    return false;
  }
  return currentlyHidden;
}

export type PhoneBarMotionTarget = {
  opacity: number;
  scale: number;
  scaleY: number;
  y: number;
};

export type PhoneFabMotionTarget = {
  opacity: number;
  scale: number;
  y: number;
};

export const PHONE_BAR_SPRING = {
  type: 'spring' as const,
  stiffness: 430,
  damping: 32,
  mass: 0.78,
};

/**
 * Computes GPU-composited transform & opacity targets for the mobile bottom navigation container.
 * In 'minimized' mode, the bar stays docked cleanly at bottom-left as a circular icon button (no off-screen drop).
 */
export function getPhoneBarMotionTarget(
  barMode: PhoneBarVisualMode,
  navMetrics: PhoneNavMetrics
): PhoneBarMotionTarget {
  if (barMode === 'minimized') {
    return {
      opacity: 1,
      scale: 1,
      scaleY: 1,
      y: 0,
    };
  }
  if (barMode === 'retracted') {
    return {
      opacity: 0,
      scale: 0.9,
      scaleY: 0.82,
      y: navMetrics.retractedShiftPx,
    };
  }
  return {
    opacity: 1,
    scale: 1,
    scaleY: 1,
    y: 0,
  };
}

/**
 * Computes GPU-composited transform & opacity targets for the floating map action button
 * so it tracks the bottom bar cleanly between expanded, minimized, and retracted modes.
 */
export function getPhoneFabMotionTarget(
  barMode: PhoneBarVisualMode,
  navMetrics: PhoneNavMetrics
): PhoneFabMotionTarget {
  if (barMode === 'minimized') {
    return {
      opacity: 1,
      scale: 0.96,
      y: navMetrics.overlayBottomPx - navMetrics.barBottomOffsetPx,
    };
  }
  if (barMode === 'retracted') {
    return {
      opacity: 0.84,
      scale: 0.92,
      y: navMetrics.panDropOffsetPx,
    };
  }
  return {
    opacity: 1,
    scale: 1,
    y: 0,
  };
}

/**
 * Checks whether a touch/pointer swipe on the bottom bar intends to minimize it.
 */
export function shouldCollapseFromSwipe(
  deltaX: number,
  deltaY: number,
  velocityY = 0
): boolean {
  if (deltaY < 14) return false;
  if (Math.abs(deltaX) > deltaY * 0.85) return false;
  return deltaY >= 24 || velocityY >= 0.35;
}

