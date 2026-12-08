/**
 * Pure deterministic UI motion & interaction helpers for React Bits Pro App UI
 * primitives (AnimatedNumber tickers, SpotlightCard glare coordinates, platform
 * keyboard shortcut labels, and calibrated MorphIcon spring physics).
 */

export type MorphSpringPreset = 'snappy' | 'smooth' | 'bouncy';

export interface SpotlightCoords {
  /** Normalized X percentage [0, 100] */
  xPct: number;
  /** Normalized Y percentage [0, 100] */
  yPct: number;
  /** Distance from card center [0, 1] */
  radialNorm: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Clamp a numeric value to [min, max].
 */
export function clampUnit(value: number, min = 0, max = 1): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Exponential ease-out curve (React Bits Pro CountUp / numeric ticker settling curve).
 */
export function easeOutExpo(t: number): number {
  const clamped = clampUnit(t);
  if (clamped >= 1) return 1;
  if (clamped <= 0) return 0;
  return 1 - Math.pow(2, -10 * clamped);
}

/**
 * Smooth cubic ease-out curve for micro-transitions.
 */
export function easeOutCubic(t: number): number {
  const clamped = clampUnit(t);
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Interpolate a numeric KPI metric from `from` to `to` at progress `t` in [0, 1].
 */
export function interpolateMetric(from: number, to: number, t: number): number {
  if (!Number.isFinite(to)) return 0;
  if (!Number.isFinite(from)) return to;
  const eased = easeOutExpo(t);
  return from + (to - from) * eased;
}

/**
 * Format an animated scientific metric cleanly with fixed decimals, optional
 * explicit '+' sign, locale grouping, and unit suffix.
 */
export function formatAnimatedMetric(
  value: number,
  options?: {
    decimals?: number;
    signed?: boolean;
    locale?: string;
    prefix?: string;
    suffix?: string;
  }
): string {
  if (!Number.isFinite(value)) return '—';
  const decimals = Math.max(0, Math.min(4, Math.trunc(options?.decimals ?? 0)));
  const rounded = Number(value.toFixed(decimals));
  // Avoid displaying "-0" or "-0.0"
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  const sign = options?.signed && normalized > 0 ? '+' : '';
  const body = options?.locale
    ? normalized.toLocaleString(options.locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : decimals > 0
    ? normalized.toFixed(decimals)
    : String(Math.round(normalized));
  return `${options?.prefix ?? ''}${sign}${body}${options?.suffix ?? ''}`;
}

/**
 * Compute normalized pointer spotlight coordinates [0..100]% relative to a card rect.
 */
export function computeSpotlightCoords(
  clientX: number,
  clientY: number,
  rect: RectLike
): SpotlightCoords {
  const safeW = rect.width > 0 ? rect.width : 1;
  const safeH = rect.height > 0 ? rect.height : 1;
  const nx = clampUnit((clientX - rect.left) / safeW);
  const ny = clampUnit((clientY - rect.top) / safeH);
  const dx = (nx - 0.5) * 2;
  const dy = (ny - 0.5) * 2;
  const radialNorm = clampUnit(Math.hypot(dx, dy) / Math.SQRT2);
  return {
    xPct: Math.round(nx * 1000) / 10,
    yPct: Math.round(ny * 1000) / 10,
    radialNorm: Math.round(radialNorm * 1000) / 1000,
  };
}

/**
 * Resolve keyboard shortcut hint badge for desktop Omni-Search (`⌘K` on Apple
 * platforms, `Ctrl K` on Windows/Linux).
 */
export function resolvePlatformShortcut(platformOrUa: string | undefined): string {
  const raw = (platformOrUa || '').toLowerCase();
  const isApple = /\b(mac|iphone|ipad|ipod|darwin)/.test(raw);
  return isApple ? '⌘K' : 'Ctrl K';
}

/**
 * Resolve calibrated animation duration for rAF metric counters, returning 0ms
 * when hardware lite mode or prefers-reduced-motion is active.
 */
export function resolveMetricAnimationDuration(
  baseMs: number,
  perfTier: string | null | undefined,
  reducedMotion: boolean
): number {
  if (reducedMotion || perfTier === 'lite') return 0;
  if (!Number.isFinite(baseMs) || baseMs <= 0) return 0;
  return Math.min(1200, Math.max(120, Math.round(baseMs)));
}

/**
 * Resolve `morphicons` reducedMotion policy respecting both OS reduced-motion
 * preference and TERRA-PULSE hardware `lite` perf tier.
 */
export function resolveMorphReducedMotion(
  perfTier: string | null | undefined
): 'user' | 'always' {
  return perfTier === 'lite' ? 'always' : 'user';
}
