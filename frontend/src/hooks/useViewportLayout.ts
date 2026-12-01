import { useEffect, useState } from 'react';
import {
  DeviceShell,
  resolveDeviceShell,
  resolveViewportMode,
  ViewportMode,
} from '../utils/viewportLayout';

export interface ViewportLayoutState {
  width: number;
  height: number;
  mode: ViewportMode;
  deviceShell: DeviceShell;
  isPhone: boolean;
  isTablet: boolean;
  isDesktopShell: boolean;
  isMobilePortrait: boolean;
  isMobileLandscape: boolean;
  isDesktop: boolean;
}

function readViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 1440, height: 900 };
  }
  const vv = window.visualViewport;
  return {
    width: Math.round(vv?.width ?? window.innerWidth),
    height: Math.round(vv?.height ?? window.innerHeight),
  };
}

export function useViewportLayout(): ViewportLayoutState {
  const [size, setSize] = useState(readViewportSize);

  useEffect(() => {
    let rafId: number | null = null;
    const handleResize = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const next = readViewportSize();
        setSize((prev) =>
          prev.width === next.width && prev.height === next.height ? prev : next
        );
      });
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, []);

  const mode = resolveViewportMode(size.width, size.height);
  const deviceShell = resolveDeviceShell(size.width, size.height);

  return {
    width: size.width,
    height: size.height,
    mode,
    deviceShell,
    isPhone: deviceShell === 'phone',
    isTablet: deviceShell === 'tablet',
    isDesktopShell: deviceShell === 'desktop',
    isMobilePortrait: mode === 'mobile-portrait',
    isMobileLandscape: mode === 'mobile-landscape',
    isDesktop: mode === 'desktop',
  };
}
