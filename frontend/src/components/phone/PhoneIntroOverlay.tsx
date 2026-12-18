import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APP_BRAND } from '../../config/brand';
import { getMobileSplashTimings } from '../../utils/mobileIntro';
import {
  ORBIS_GLYPH_PATHS,
  ORBIS_WORDMARK_LEAVES,
  ORBIS_WORDMARK_VIEWBOX,
} from '../../utils/orbisSplashGeometry';

interface Props {
  open: boolean;
  onComplete: () => void;
}

const LEAF_TONES = ['#68be1c', '#4ca013', '#84d42b'] as const;

/**
 * Botanical stem SVG swept across the pure white canvas in Act 1
 * using GPU-composited CSS transforms.
 */
const BotanicalVineSweep: React.FC<{
  gradientId: string;
  className: string;
}> = ({ gradientId, className }) => (
  <svg
    viewBox="0 0 420 420"
    aria-hidden="true"
    className={className}
  >
    <defs>
      <linearGradient id={`${gradientId}_leaf`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#a3e635" />
        <stop offset="48%" stopColor="#58b818" />
        <stop offset="100%" stopColor="#1e6f24" />
      </linearGradient>
      <linearGradient id={`${gradientId}_stem`} x1="0%" y1="100%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#3c8d14" />
        <stop offset="100%" stopColor="#84d42b" />
      </linearGradient>
    </defs>

    {/* Curved primary stem */}
    <path
      d="M 28 392 C 118 308 214 210 388 38"
      fill="none"
      stroke={`url(#${gradientId}_stem)`}
      strokeWidth="4.2"
      strokeLinecap="round"
    />

    {/* Alternating lustrous leaves tapering toward the shoot tip */}
    {[
      { x: 64, y: 358, rot: -18, s: 1.08 },
      { x: 96, y: 326, rot: -82, s: 1.12 },
      { x: 126, y: 298, rot: -12, s: 1.05 },
      { x: 158, y: 266, rot: -86, s: 1.06 },
      { x: 188, y: 238, rot: -14, s: 0.98 },
      { x: 218, y: 206, rot: -84, s: 0.94 },
      { x: 248, y: 178, rot: -16, s: 0.86 },
      { x: 278, y: 148, rot: -84, s: 0.78 },
      { x: 306, y: 120, rot: -18, s: 0.68 },
      { x: 332, y: 94, rot: -84, s: 0.56 },
      { x: 356, y: 70, rot: -20, s: 0.44 },
      { x: 376, y: 50, rot: -52, s: 0.34 },
    ].map((leaf, idx) => (
      <g
        key={idx}
        transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.rot}) scale(${leaf.s})`}
      >
        <path
          d="M 0 0 C 16 -24 54 -30 78 -14 C 54 14 20 18 0 0 Z"
          fill={`url(#${gradientId}_leaf)`}
        />
        <path
          d="M 4 -1 C 28 -10 52 -13 72 -13"
          fill="none"
          stroke="rgba(236, 253, 213, 0.55)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </g>
    ))}
  </svg>
);

/**
 * Mobile-Only Launch Animation (< 768px):
 * - Pure crisp white canvas with zero progress-bar clutter
 * - Act 1: Two organic botanical stems sweep across the viewport
 * - Act 2: Foliage particles trace and assemble the "orbis" wordmark
 * - Act 3: Seamless cross-dissolve into solid editorial "orbis" shifting
 *   from botanical green to deep mineral teal (#064E4B) with a live green
 *   sprouting leaf above the "i"
 * - Tap anywhere for instant dismissal; honors prefers-reduced-motion
 */
export const PhoneIntroOverlay: React.FC<Props> = ({ open, onComplete }) => {
  const [exiting, setExiting] = useState(false);
  const completedRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const triggerExit = useCallback((exitMs: number) => {
    if (completedRef.current) return;
    setExiting(true);
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
    }
    exitTimerRef.current = window.setTimeout(() => {
      if (completedRef.current) return;
      completedRef.current = true;
      onCompleteRef.current();
    }, exitMs);
  }, []);

  useEffect(() => {
    if (!open) return;
    completedRef.current = false;
    setExiting(false);

    const prefersReduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const { holdMs, exitMs } = getMobileSplashTimings(prefersReduced);

    const holdTimer = window.setTimeout(() => {
      triggerExit(exitMs);
    }, holdMs);

    return () => {
      window.clearTimeout(holdTimer);
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [open, triggerExit]);

  if (!open) return null;

  const handleTapDismiss = () => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const { exitMs } = getMobileSplashTimings(prefersReduced);
    triggerExit(Math.min(exitMs, 220));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Démarrage ${APP_BRAND.name}`}
      data-testid="phone-splash-screen"
      data-splash-state={exiting ? 'exiting' : 'visible'}
      onClick={handleTapDismiss}
      style={{
        transitionDuration: '380ms',
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden select-none bg-white transition-[opacity,transform] cursor-pointer ${
        exiting ? 'opacity-0 scale-[1.02] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle sunlit paper vignette */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(90% 65% at 50% 45%, #ffffff 0%, #f7faf8 100%)',
        }}
      />

      {/* Act 1: Kinetic sweeping botanical vine passes */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none overflow-hidden"
      >
        <BotanicalVineSweep
          gradientId="orbisSweepA"
          className="absolute -left-24 -bottom-16 w-[360px] h-[360px] aq-splash-sweep-a"
        />
        <BotanicalVineSweep
          gradientId="orbisSweepB"
          className="absolute -right-24 -top-12 w-[340px] h-[340px] aq-splash-sweep-b"
        />
      </div>

      {/* Act 2 & Act 3: Centered Leaf-to-Editorial "orbis" Wordmark */}
      <div className="relative z-10 flex flex-col items-center justify-center px-8 w-full max-w-[320px]">
        <svg
          viewBox={ORBIS_WORDMARK_VIEWBOX}
          className="w-[210px] h-auto overflow-visible"
          role="img"
          aria-label={APP_BRAND.name}
        >
          <defs>
            {/* Single lightweight leaf motif reused via <use> for the foliage-woven stage */}
            <g id="orbis-mini-leaf">
              <path d="M 0 0 C 2.2 -3.4 6.6 -3.8 9.2 -0.8 C 6.4 2.4 2.4 2.6 0 0 Z" />
            </g>
            <linearGradient id="orbisAccentSprout" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#3fa112" />
              <stop offset="55%" stopColor="#65c41f" />
              <stop offset="100%" stopColor="#9be23a" />
            </linearGradient>
          </defs>

          {/* Act 2: Foliage-woven "orbis" forming from leaves, then fading smoothly out */}
          <g className="aq-splash-foliage-word">
            {ORBIS_WORDMARK_LEAVES.map((leaf) => (
              <g
                key={leaf.id}
                transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.angleDeg}) scale(${leaf.scale})`}
              >
                <use
                  href="#orbis-mini-leaf"
                  fill={LEAF_TONES[leaf.toneIndex]}
                  className="aq-splash-leaf-node"
                  style={{ animationDelay: `${leaf.delayMs}ms` }}
                />
              </g>
            ))}
          </g>

          {/* Act 3: Crisp solid editorial "orbis" cross-fading from botanical green to deep mineral teal */}
          <g className="aq-splash-wordmark-solid">
            <path d={ORBIS_GLYPH_PATHS.o} fillRule="evenodd" />
            <path d={ORBIS_GLYPH_PATHS.r} />
            <path d={ORBIS_GLYPH_PATHS.b} fillRule="evenodd" />
            <path d={ORBIS_GLYPH_PATHS.i} />
            <path d={ORBIS_GLYPH_PATHS.s} />
          </g>

          {/* Signature vibrant green leaf accent sprouting above the "i" */}
          <g transform="translate(184 34) rotate(-32)">
            <g className="aq-splash-sprout-dot">
              <path
                d="M 0 0 C 3.4 -7.5 11.4 -9.5 15.8 -3.4 C 12.2 4.2 4.4 5.2 0 0 Z"
                fill="url(#orbisAccentSprout)"
              />
              <path
                d="M 1.8 -0.4 C 6.2 -2.2 10.2 -3.1 13.8 -3.2"
                fill="none"
                stroke="rgba(255,255,255,0.55)"
                strokeWidth="0.9"
                strokeLinecap="round"
              />
            </g>
          </g>
        </svg>

        {/* Accessible hidden title so screen readers & snapshots retain brand context cleanly */}
        <h1 className="sr-only">{APP_BRAND.name}</h1>
      </div>
    </div>
  );
};
