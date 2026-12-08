import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  buildChromaticFilterConfig,
  getCachedOpticalMapUrls,
  LiquidGlassTone,
  quantizeSurfaceSize,
  resolveLiquidGlassOpticalPreset,
} from '../utils/liquidGlassOptics';

export interface LiquidGlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Corner radius in px (matches CSS border-radius and SDF bezel map) */
  cornerRadius?: number;
  /** Width of the curved optical refraction bezel in px */
  bezelWidth?: number;
  /** Optical displacement strength (0..60). Overrides tone preset when provided */
  displacementScale?: number;
  /** Subtle R/G/B chromatic aberration edge dispersion (0..4). Overrides tone preset when provided */
  aberrationIntensity?: number;
  /** Frosted backdrop blur in px. Overrides tone preset when provided */
  blurPx?: number;
  /** Color saturation boost through the glass. Overrides tone preset when provided */
  saturation?: number;
  /** Slight luminance lift for crisp glass optics. Overrides tone preset when provided */
  brightness?: number;
  /** Glass surface optical intensity preset */
  tone?: LiquidGlassTone;
  /** Keep outer container overflow-visible (required when hosting Glisse TabBar lenses or dropdowns) */
  overflowVisible?: boolean;
  /** Disable pointer-reactive sheen for static or dense containers */
  interactiveSheen?: boolean;
  /** Enable springy elastic hover/active micro-scale for clickable capsules */
  interactive?: boolean;
  /** Extra classes applied to the inner z-10 content wrapper */
  contentClassName?: string;
  children?: React.ReactNode;
}

function getRuntimePerfTier(): 'high' | 'lite' {
  if (typeof document === 'undefined') return 'high';
  return document.documentElement.dataset.perfTier === 'lite' ? 'lite' : 'high';
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Physically-inspired Apple iOS 26 / macOS Tahoe Liquid Glass surface component combining:
 * - Pre-blurred SDF + Snell's Law SVG `<feDisplacementMap>` convex bezel refraction
 * - Subtle R/G/B chromatic prism dispersion along curved edges (`aberrationIntensity`)
 * - Dual-light SDF Fresnel specular caustic overlay + CSS mask molten-glass rim
 * - rAF-throttled pointer-reactive specular glare & rim azimuth tracking
 * - Automatic graceful fallback on Safari/Firefox and low-end (`lite`) hardware
 */
export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = React.memo(
  ({
    cornerRadius = 18,
    bezelWidth = 20,
    displacementScale,
    aberrationIntensity,
    blurPx,
    saturation,
    brightness,
    tone = 'regular',
    overflowVisible = false,
    interactiveSheen = true,
    interactive = false,
    className = '',
    contentClassName = '',
    style,
    onPointerMove,
    onPointerLeave,
    children,
    ...rest
  }) => {
    const rawId = useId();
    const filterId = useMemo(() => `aq-lg-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [rawId]);
    const hostRef = useRef<HTMLDivElement>(null);
    const rafRef = useRef<number | null>(null);
    const [size, setSize] = useState<{ width: number; height: number }>({ width: 320, height: 64 });
    const [perfTier, setPerfTier] = useState<'high' | 'lite'>(() => getRuntimePerfTier());
    const [isChromiumEngine] = useState<boolean>(() => {
      if (typeof navigator === 'undefined') return false;
      const ua = navigator.userAgent;
      return /Chrome|Chromium|Edg\//i.test(ua) && !/Firefox/i.test(ua);
    });
    const [reducedMotion] = useState<boolean>(() => prefersReducedMotion());

    useEffect(() => {
      if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
      const observer = new MutationObserver(() => {
        setPerfTier(getRuntimePerfTier());
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-perf-tier'],
      });
      return () => observer.disconnect();
    }, []);

    const canRefract = isChromiumEngine && perfTier !== 'lite';

    const preset = useMemo(
      () =>
        resolveLiquidGlassOpticalPreset({
          tone,
          perfTier,
          reducedMotion,
        }),
      [tone, perfTier, reducedMotion]
    );

    const effDisplacement = displacementScale ?? preset.displacementScale;
    const effAberration = aberrationIntensity ?? preset.aberrationIntensity;
    const effBlurPx = blurPx ?? preset.backdropBlurPx;
    const effSaturation = saturation ?? preset.saturation;
    const effBrightness = brightness ?? preset.brightness;
    const effContrast = preset.contrast;
    // Large elevated panels (Studio Dock, Search Dropdown, Mobile Sheets) stay razor-sharp without
    // rectangular filter-bounds creases; floating capsules keep full Snell SDF bezel refraction.
    const useRefractionPass =
      canRefract && effDisplacement > 0 && (displacementScale !== undefined || tone !== 'elevated');
    // CSS pre-blur BEFORE url(#filterId) avoids Chromium's SVG feGaussianBlur edgeMode rectangular seam
    const cssPreBlurPx = useMemo(
      () => Math.max(2, Math.round(effBlurPx * 0.65)),
      [effBlurPx]
    );

    useEffect(() => {
      const el = hostRef.current;
      if (!el || !useRefractionPass) return;

      const updateSize = (w: number, h: number) => {
        if (w < 16 || h < 16) return;
        const q = quantizeSurfaceSize(w, h, 16);
        setSize((prev) => (prev.width === q.width && prev.height === q.height ? prev : q));
      };

      const rect = el.getBoundingClientRect();
      updateSize(rect.width, rect.height);

      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        updateSize(entry.contentRect.width, entry.contentRect.height);
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, [useRefractionPass]);

    useEffect(() => {
      return () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
        }
      };
    }, []);

    const opticalMaps = useMemo(() => {
      if (!useRefractionPass) return null;
      return getCachedOpticalMapUrls({
        width: size.width,
        height: size.height,
        cornerRadius,
        bezelWidth,
      });
    }, [useRefractionPass, size.width, size.height, cornerRadius, bezelWidth]);

    const chroma = useMemo(() => {
      const minDim = Math.min(size.width, size.height);
      // Cap displacement to <= 38% of shortest dimension so compact pills never sample past feImage bounds
      const safeScale = Math.min(effDisplacement, Math.max(8, minDim * 0.38));
      const safeAberration = minDim < 56 ? Math.min(effAberration, 1.35) : effAberration;
      return buildChromaticFilterConfig(safeScale, safeAberration);
    }, [effDisplacement, effAberration, size.width, size.height]);

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (interactiveSheen && !reducedMotion && hostRef.current) {
          const clientX = e.clientX;
          const clientY = e.clientY;
          if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
          rafRef.current = requestAnimationFrame(() => {
            const el = hostRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              const rx = (clientX - rect.left) / rect.width;
              const ry = (clientY - rect.top) / rect.height;
              const mx = rx * 100;
              const my = ry * 100;
              const angleDeg = (Math.atan2(ry - 0.5, rx - 0.5) * 180) / Math.PI + 90;
              el.style.setProperty('--lg-mx', `${mx.toFixed(1)}%`);
              el.style.setProperty('--lg-my', `${my.toFixed(1)}%`);
              el.style.setProperty('--lg-rim-angle', `${angleDeg.toFixed(1)}deg`);
            }
          });
        }
        onPointerMove?.(e);
      },
      [interactiveSheen, reducedMotion, onPointerMove]
    );

    const handlePointerLeave = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        if (interactiveSheen && hostRef.current) {
          hostRef.current.style.removeProperty('--lg-mx');
          hostRef.current.style.removeProperty('--lg-my');
          hostRef.current.style.removeProperty('--lg-rim-angle');
        }
        onPointerLeave?.(e);
      },
      [interactiveSheen, onPointerLeave]
    );

    const useSvgRefraction = Boolean(useRefractionPass && opticalMaps);

    // Crucial optical order: CSS pre-blur -> SVG SDF Snell refraction & chromatic split ->
    // color vibrancy & contrast, clipped cleanly to cornerRadius via clipPath.
    const backdropFilterValue = useSvgRefraction
      ? `blur(${cssPreBlurPx}px) url(#${filterId}) saturate(${effSaturation}) brightness(${effBrightness}) contrast(${effContrast})`
      : `blur(${effBlurPx}px) saturate(${effSaturation}) brightness(${effBrightness}) contrast(${effContrast})`;

    const mergedStyle: React.CSSProperties = {
      borderRadius: `${cornerRadius}px`,
      ...style,
    };

    const roundedClipPath = `inset(0 round ${cornerRadius}px)`;
    const backdropStyle: React.CSSProperties = {
      backdropFilter: backdropFilterValue,
      WebkitBackdropFilter: backdropFilterValue,
      clipPath: roundedClipPath,
    };
    const rimStyle: React.CSSProperties = {
      clipPath: roundedClipPath,
    };

    const hasExplicitPosition = /\b(fixed|absolute|sticky)\b/.test(className);

    return (
      <div
        ref={hostRef}
        data-liquid-glass={tone}
        data-liquid-refract={useSvgRefraction ? 'svg' : 'css'}
        className={`aq-liquid-surface ${interactive ? 'aq-liquid-interactive' : ''} ${
          hasExplicitPosition ? '' : 'relative'
        } ${overflowVisible ? 'overflow-visible' : 'overflow-hidden'} ${className}`}
        style={mergedStyle}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        {...rest}
      >
        {useSvgRefraction && opticalMaps && (
          <svg
            aria-hidden="true"
            focusable="false"
            width="0"
            height="0"
            className="pointer-events-none absolute w-0 h-0 overflow-hidden"
          >
            <defs>
              <filter
                id={filterId}
                x="0%"
                y="0%"
                width="100%"
                height="100%"
                colorInterpolationFilters="sRGB"
              >
                {/* 1. Exact rounded-rect SDF + Snell's Law bezel displacement map */}
                <feImage
                  href={opticalMaps.displacementUrl}
                  x="0"
                  y="0"
                  width="100%"
                  height="100%"
                  preserveAspectRatio="none"
                  result="dispMap"
                />

                {/* 2. Chromatic R/G/B edge prism dispersion or unified optical displacement */}
                {effAberration > 0 ? (
                  <>
                    <feDisplacementMap
                      in="SourceGraphic"
                      in2="dispMap"
                      scale={chroma.redScale}
                      xChannelSelector="R"
                      yChannelSelector="G"
                      result="rDisp"
                    />
                    <feColorMatrix
                      in="rDisp"
                      type="matrix"
                      values={chroma.redMatrix}
                      result="rChan"
                    />
                    <feDisplacementMap
                      in="SourceGraphic"
                      in2="dispMap"
                      scale={chroma.greenScale}
                      xChannelSelector="R"
                      yChannelSelector="G"
                      result="gDisp"
                    />
                    <feColorMatrix
                      in="gDisp"
                      type="matrix"
                      values={chroma.greenMatrix}
                      result="gChan"
                    />
                    <feDisplacementMap
                      in="SourceGraphic"
                      in2="dispMap"
                      scale={chroma.blueScale}
                      xChannelSelector="R"
                      yChannelSelector="G"
                      result="bDisp"
                    />
                    <feColorMatrix
                      in="bDisp"
                      type="matrix"
                      values={chroma.blueMatrix}
                      result="bChan"
                    />
                    <feBlend in="rChan" in2="gChan" mode="screen" result="rgChan" />
                    <feBlend in="rgChan" in2="bChan" mode="screen" />
                  </>
                ) : (
                  <feDisplacementMap
                    in="SourceGraphic"
                    in2="dispMap"
                    scale={chroma.greenScale}
                    xChannelSelector="R"
                    yChannelSelector="G"
                  />
                )}
              </filter>
            </defs>
          </svg>
        )}

        {/* Optical SDF refraction + luminous translucent crystal tint layer */}
        <span aria-hidden="true" className="aq-liquid-backdrop" style={backdropStyle} />

        {/* Molten-glass directional Fresnel specular border (CSS mask edge + pointer caustic) */}
        <span aria-hidden="true" className="aq-liquid-rim" style={rimStyle} />

        {/* Crisp non-displaced content layer */}
        <div className={`relative z-10 w-full h-full ${contentClassName}`}>{children}</div>
      </div>
    );
  }
);
