export const MOBILE_SPLASH_HOLD_MS = 3300;
export const MOBILE_SPLASH_EXIT_MS = 380;
export const MOBILE_SPLASH_REDUCED_HOLD_MS = 450;
export const MOBILE_SPLASH_REDUCED_EXIT_MS = 120;

export interface MobileSplashTimings {
  holdMs: number;
  exitMs: number;
}

export function shouldShowMobileSplashOnInit(params: {
  isPhone: boolean;
  search?: string;
}): boolean {
  const { isPhone, search = '' } = params;
  if (!isPhone) return false;

  const query = search.startsWith('?') ? search.slice(1) : search;
  const searchParams = new URLSearchParams(query);
  if (searchParams.get('autostart') === '1') return false;

  return true;
}

export function getMobileSplashTimings(
  prefersReducedMotion: boolean
): MobileSplashTimings {
  if (prefersReducedMotion) {
    return {
      holdMs: MOBILE_SPLASH_REDUCED_HOLD_MS,
      exitMs: MOBILE_SPLASH_REDUCED_EXIT_MS,
    };
  }
  return {
    holdMs: MOBILE_SPLASH_HOLD_MS,
    exitMs: MOBILE_SPLASH_EXIT_MS,
  };
}
