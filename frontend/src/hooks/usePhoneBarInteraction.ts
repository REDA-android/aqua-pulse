import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StudioTab } from '../types';
import {
  computePhoneNavMetrics,
  computeStudioScrollHidden,
  getPhoneBarMotionTarget,
  getPhoneFabMotionTarget,
  PhoneBarMotionTarget,
  PhoneBarVisualMode,
  PhoneFabMotionTarget,
  PhoneNavMetrics,
  resolvePhoneBarMode,
  shouldCollapseFromSwipe,
} from '../utils/mobileNavBehavior';

export interface UsePhoneBarInteractionOptions {
  viewportWidth: number;
  viewportHeight: number;
  isMapView: boolean;
  activeTab: StudioTab;
  voiceFullscreenActive: boolean;
  splashActive: boolean;
  basemapPickerOpen: boolean;
  mapSheetExpanded: boolean;
  aoiDrawModeActive: boolean;
  isMapInteracting: boolean;
  onBarModeChange?: (mode: PhoneBarVisualMode) => void;
}

export interface UsePhoneBarInteractionResult {
  barMode: PhoneBarVisualMode;
  navMetrics: PhoneNavMetrics;
  barMotionTarget: PhoneBarMotionTarget;
  fabMotionTarget: PhoneFabMotionTarget;
  showCompactPill: boolean;
  userMinimized: boolean;
  setUserMinimized: React.Dispatch<React.SetStateAction<boolean>>;
  expandBar: () => void;
  studioMainRef: React.RefObject<HTMLElement | null>;
  handleStudioScroll: (e: React.UIEvent<HTMLElement>) => void;
  handleNavPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  handleNavPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  handleNavPointerUp: () => void;
  handleNavClickCapture: (e: React.MouseEvent<HTMLElement>) => void;
}

/**
 * Coordinates X-style mobile PhoneBar collapse behavior:
 * - On Map interaction (pan/zoom), downward swipe, or re-tapping the active tab, collapses into a bottom-left circle and stays collapsed until tapped
 * - On Studio scroll down, collapses into the same bottom-left circle (showing active tab icon) and expands on upward scroll or tap
 * - Computes GPU-composited spring transform targets and responsive compact dimensions
 */
export function usePhoneBarInteraction({
  viewportWidth,
  viewportHeight,
  isMapView,
  activeTab,
  voiceFullscreenActive,
  splashActive,
  basemapPickerOpen,
  mapSheetExpanded,
  aoiDrawModeActive,
  isMapInteracting,
  onBarModeChange,
}: UsePhoneBarInteractionOptions): UsePhoneBarInteractionResult {
  const [userMinimized, setUserMinimized] = useState(false);
  const [studioScrolledDown, setStudioScrolledDown] = useState(false);

  const studioMainRef = useRef<HTMLElement | null>(null);
  const studioLastScrollTopRef = useRef(0);
  const studioScrollAnchorRef = useRef(0);
  const studioScrollDirectionRef = useRef<'up' | 'down'>('down');
  const studioScrolledDownRef = useRef(false);
  const prevMapInteractingRef = useRef(false);
  const navSwipeRef = useRef<{
    x: number;
    y: number;
    time: number;
    wasMapView: boolean;
    didDragX: boolean;
    didMinimize: boolean;
  } | null>(null);

  const navMetrics = useMemo(
    () => computePhoneNavMetrics(viewportWidth, viewportHeight),
    [viewportWidth, viewportHeight]
  );

  const barMode = useMemo(
    () =>
      resolvePhoneBarMode({
        isMapView,
        voiceFullscreenActive,
        splashActive,
        basemapPickerOpen,
        mapSheetExpanded,
        aoiDrawModeActive,
        isMapInteracting,
        userMinimized,
        studioScrolledDown,
        activeTab,
      }),
    [
      isMapView,
      voiceFullscreenActive,
      splashActive,
      basemapPickerOpen,
      mapSheetExpanded,
      aoiDrawModeActive,
      isMapInteracting,
      userMinimized,
      studioScrolledDown,
      activeTab,
    ]
  );

  const barMotionTarget = useMemo(
    () => getPhoneBarMotionTarget(barMode, navMetrics),
    [barMode, navMetrics]
  );

  const fabMotionTarget = useMemo(
    () => getPhoneFabMotionTarget(barMode, navMetrics),
    [barMode, navMetrics]
  );

  const showCompactPill = barMode === 'minimized';

  const expandBar = useCallback(() => {
    setUserMinimized(false);
    studioScrolledDownRef.current = false;
    studioScrollAnchorRef.current = studioLastScrollTopRef.current;
    setStudioScrolledDown(false);
  }, []);

  useEffect(() => {
    onBarModeChange?.(barMode);
  }, [barMode, onBarModeChange]);

  // Collapse into the bottom-left circular button when user interacts with the map and keep it collapsed until tapped
  useEffect(() => {
    const wasInteracting = prevMapInteractingRef.current;
    prevMapInteractingRef.current = isMapInteracting;
    if (
      !wasInteracting &&
      isMapInteracting &&
      isMapView &&
      !mapSheetExpanded &&
      !basemapPickerOpen &&
      !aoiDrawModeActive
    ) {
      setUserMinimized(true);
    }
  }, [isMapInteracting, isMapView, mapSheetExpanded, basemapPickerOpen, aoiDrawModeActive]);

  useEffect(() => {
    if (!isMapView) {
      setUserMinimized(false);
    }
  }, [isMapView]);

  useEffect(() => {
    studioScrolledDownRef.current = false;
    setStudioScrolledDown(false);
    studioLastScrollTopRef.current = 0;
    studioScrollAnchorRef.current = 0;
    studioScrollDirectionRef.current = 'down';
    if (studioMainRef.current) {
      studioMainRef.current.scrollTop = 0;
    }
  }, [activeTab, isMapView]);

  const handleStudioScroll = useCallback((e: React.UIEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const nextTop = el.scrollTop;
    const prevTop = studioLastScrollTopRef.current;

    if (nextTop > prevTop) {
      if (studioScrollDirectionRef.current !== 'down') {
        studioScrollDirectionRef.current = 'down';
        studioScrollAnchorRef.current = prevTop;
      }
    } else if (nextTop < prevTop) {
      if (studioScrollDirectionRef.current !== 'up') {
        studioScrollDirectionRef.current = 'up';
        studioScrollAnchorRef.current = prevTop;
      }
    }
    studioLastScrollTopRef.current = nextTop;

    const nextHidden = computeStudioScrollHidden(
      studioScrollAnchorRef.current,
      nextTop,
      el.clientHeight,
      el.scrollHeight,
      studioScrolledDownRef.current,
      studioScrollDirectionRef.current
    );

    if (nextHidden !== studioScrolledDownRef.current) {
      studioScrolledDownRef.current = nextHidden;
      setStudioScrolledDown(nextHidden);
      if (!nextHidden) {
        setUserMinimized(false);
      }
    }
  }, []);

  const handleNavPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      navSwipeRef.current = {
        x: e.clientX,
        y: e.clientY,
        time: performance.now(),
        wasMapView: isMapView,
        didDragX: false,
        didMinimize: false,
      };
    },
    [isMapView]
  );

  const handleNavPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const st = navSwipeRef.current;
      if (!st || !st.wasMapView || !isMapView || st.didMinimize) return;
      const dx = e.clientX - st.x;
      const dy = e.clientY - st.y;
      if (Math.abs(dx) > 10) {
        st.didDragX = true;
      }
      const elapsed = Math.max(16, performance.now() - st.time);
      const velocityY = dy / elapsed;
      if (shouldCollapseFromSwipe(dx, dy, velocityY)) {
        st.didMinimize = true;
        setUserMinimized(true);
      }
    },
    [isMapView]
  );

  const handleNavPointerUp = useCallback(() => {
    window.setTimeout(() => {
      navSwipeRef.current = null;
    }, 0);
  }, []);

  const handleNavClickCapture = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (!isMapView || barMode !== 'expanded') return;
      if (!navSwipeRef.current?.wasMapView || navSwipeRef.current?.didDragX) return;
      const tabEl = (e.target as HTMLElement).closest('[role="tab"]');
      if (!tabEl) return;
      const tabs = tabEl.parentElement?.querySelectorAll('[role="tab"]');
      if (tabs && tabs[0] === tabEl) {
        setUserMinimized(true);
      }
    },
    [isMapView, barMode]
  );

  return {
    barMode,
    navMetrics,
    barMotionTarget,
    fabMotionTarget,
    showCompactPill,
    userMinimized,
    setUserMinimized,
    expandBar,
    studioMainRef,
    handleStudioScroll,
    handleNavPointerDown,
    handleNavPointerMove,
    handleNavPointerUp,
    handleNavClickCapture,
  };
}

