import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  buildChromaticFilterConfig,
  getCachedDisplacementMapUrl,
  quantizeSurfaceSize,
} from '../utils/liquidGlassOptics';

export interface LiquidGlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Corner radius in px (matches CSS border-radius and SDF bezel map) */
  cornerRadius?: number;
  /** Width of the curved optical refraction bezel in px */
  bezelWidth?: number;
  /** Optical displacement strength (0..60). Default 26 */
  displacementScale?: number;
  /** Subtle R/G/B chromatic aberration edge dispersion (0..4). Default 1.6 */
  aberrationIntensity?: number;
  /** Frosted backdrop blur in px. Default 12 */
  blurPx?: number;
  /** Color saturation boost through the glass. Default 1.75 */
  saturation?: number;
  /** Slight luminance lift for crisp glass optics. Default 1.04 */
  brightness?: number;
  /** Glass surface intensity preset */
  tone?: 'regular' | 'elevated' | 'subtle';
  /** Keep outer container overflow-visible (required when hosting Glisse TabBar lenses or dropdowns) */
  overflowVisible?: boolean;
  /** Disable pointer-reactive sheen for static or dense containers */
  interactiveSheen?: boolean;
  /** Extra classes applied to the inner z-10 content wrapper */
  contentClassName?: string;
  children?: React.ReactNode;
}

function supportsSvgBackdropFilter(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (document.documentElement.dataset.perfTier === 'lite') return false;
  const ua = navigator.userAgent;
  const isChromium = /Chrome|Chromium|Edg\//i.test(ua) && !/Firefox/i.test(ua);
  return isChromium;
}

/**
 * Physically-inspired Apple Liquid Glass surface component combining:
 * - SDF + Snell's Law SVG `<feDisplacementMap>` edge refraction (rdev/liquid-glass-react style)
 * - Subtle R/G/B chromatic edge dispersion (`aberrationIntensity`)
 * - Multi-angle Fresnel specular rim lighting + pointer-reactive glass sheen
 * - Automatic graceful fallback on Safari/Firefox and low-end (`lite`) hardware
 */
export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = React.memo(
  ({
    cornerRadius = 18,
    bezelWidth = 20,
    displacementScale = 26,
    aberrationIntensity = 1.6,
    blurPx = 12,
    saturation = 1.75,
    brightness = 1.04,
    tone = 'regular',
    overflowVisible = false,
    interactiveSheen = true,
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
    const [size, setSize] = useState<{ width: number; height: number }>({ width: 320, height: 64 });
    const [canRefract] = useState<boolean>(() => supportsSvgBackdropFilter());

    useEffect(() => {
      const el = hostRef.current;
      if (!el || !canRefract || displacementScale <= 0) return;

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
    }, [canRefract, displacementScale]);

    const mapUrl = useMemo(() => {
      if (!canRefract || displacementScale <= 0) return null;
      return getCachedDisplacementMapUrl({
        width: size.width,
        height: size.height,
        cornerRadius,
        bezelWidth,
      });
    }, [canRefract, displacementScale, size.width, size.height, cornerRadius, bezelWidth]);

    const chroma = useMemo(
      () => buildChromaticFilterConfig(displacementScale, aberrationIntensity),
      [displacementScale, aberrationIntensity]
    );

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (interactiveSheen && hostRef.current) {
          const rect = hostRef.current.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const mx = ((e.clientX - rect.left) / rect.width) * 100;
            const my = ((e.clientY - rect.top) / rect.height) * 100;
            hostRef.current.style.setProperty('--lg-mx', `${mx.toFixed(1)}%`);
            hostRef.current.style.setProperty('--lg-my', `${my.toFixed(1)}%`);
          }
        }
        onPointerMove?.(e);
      },
      [interactiveSheen, onPointerMove]
    );

    const handlePointerLeave = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (interactiveSheen && hostRef.current) {
          hostRef.current.style.removeProperty('--lg-mx');
          hostRef.current.style.removeProperty('--lg-my');
        }
        onPointerLeave?.(e);
      },
      [interactiveSheen, onPointerLeave]
    );

    const backdropFilterValue =
      canRefract && mapUrl
        ? `url(#${filterId}) blur(${blurPx}px) saturate(${saturation}) brightness(${brightness})`
        : `blur(${blurPx}px) saturate(${saturation}) brightness(${brightness})`;

    const mergedStyle: React.CSSProperties = {
      borderRadius: `${cornerRadius}px`,
      ...style,
    };

    const backdropStyle: React.CSSProperties = {
      backdropFilter: backdropFilterValue,
      WebkitBackdropFilter: backdropFilterValue,
    };

    const hasExplicitPosition = /\b(fixed|absolute|sticky)\b/.test(className);

    return (
      <div
        ref={hostRef}
        data-liquid-glass={tone}
        data-liquid-refract={canRefract && mapUrl ? 'svg' : 'css'}
        className={`aq-liquid-surface ${hasExplicitPosition ? '' : 'relative'} ${
          overflowVisible ? 'overflow-visible' : 'overflow-hidden'
        } ${className}`}
        style={mergedStyle}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        {...rest}
      >
        {canRefract && mapUrl && (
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
                <feImage
                  href={mapUrl}
                  x="0"
                  y="0"
                  width="100%"
                  height="100%"
                  preserveAspectRatio="none"
                  result="dispMap"
                />
                {aberrationIntensity > 0 ? (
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

        {/* Optical SDF refraction & translucent oceanic tint layer */}
        <span aria-hidden="true" className="aq-liquid-backdrop" style={backdropStyle} />

        {/* Multi-directional Fresnel specular rim + pointer-reactive glass sheen */}
        <span aria-hidden="true" className="aq-liquid-rim" />

        {/* Crisp non-displaced content layer */}
        <div className={`relative z-10 w-full h-full ${contentClassName}`}>{children}</div>
      </div>
    );
  }
);
