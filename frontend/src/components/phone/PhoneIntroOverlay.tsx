import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APP_BRAND } from '../../config/brand';
import { getMobileSplashTimings } from '../../utils/mobileIntro';

interface Props {
  open: boolean;
  onComplete: () => void;
}

/**
 * Pure Mobile-Only Animated Splash Screen (< 768px):
 * - Branded Orbis atmospheric orbital reveal over #050811
 * - Auto-dissolves seamlessly onto the pre-mounted live satellite map
 * - Tap anywhere for immediate dismissal; honors prefers-reduced-motion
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
        transitionDuration: '360ms',
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden select-none bg-[#050811] transition-[opacity,transform] cursor-pointer ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle deep-space & spectral ambient glow */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(68% 48% at 50% 44%, rgba(14, 165, 233, 0.20) 0%, rgba(16, 185, 129, 0.08) 44%, rgba(5, 8, 17, 0) 78%)',
        }}
      />

      {/* Centered Planetary Emblem + Wordmark */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 aq-splash-emblem">
        <div className="relative w-24 h-24 flex items-center justify-center mb-6">
          {/* Synchronized orbital pulse ripple */}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-sky-400/35 aq-splash-ripple"
          />

          {/* Liquid Glass medallion */}
          <span
            aria-hidden="true"
            className="absolute inset-2 rounded-full bg-gradient-to-b from-sky-400/20 via-sky-500/10 to-slate-950/60 border border-white/25 shadow-[0_0_40px_rgba(56,189,248,0.28),inset_0_1px_1px_rgba(255,255,255,0.4)] backdrop-blur-md"
          />

          {/* Orbis Planetary & Geological Orbital Emblem */}
          <svg
            viewBox="0 0 64 64"
            className="relative w-12 h-12"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="orbisSplashGlobeFill" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.38" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0.18" />
              </linearGradient>
              <linearGradient id="orbisSplashGlobeStroke" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#e0f2fe" />
                <stop offset="55%" stopColor="#38bdf8" />
                <stop offset="100%" stopColor="#34d399" />
              </linearGradient>
            </defs>
            {/* Tilted satellite orbit ring */}
            <ellipse
              cx="32"
              cy="32"
              rx="25"
              ry="9.5"
              transform="rotate(-22 32 32)"
              fill="none"
              stroke="rgba(125, 211, 252, 0.55)"
              strokeWidth="1.5"
              strokeDasharray="3.5 3"
            />
            {/* Stylized planetary sphere */}
            <circle
              cx="32"
              cy="32"
              r="15.5"
              fill="url(#orbisSplashGlobeFill)"
              stroke="url(#orbisSplashGlobeStroke)"
              strokeWidth="2.2"
            />
            {/* Meridian & Equator lines */}
            <ellipse
              cx="32"
              cy="32"
              rx="7.5"
              ry="15.5"
              fill="none"
              stroke="rgba(224, 242, 254, 0.35)"
              strokeWidth="1.2"
            />
            <line
              x1="16.8"
              y1="32"
              x2="47.2"
              y2="32"
              stroke="rgba(224, 242, 254, 0.35)"
              strokeWidth="1.2"
            />
            {/* Planetary core node */}
            <circle cx="32" cy="32" r="3.4" fill="#34d399" />
            {/* Orbiting satellite node */}
            <circle cx="52" cy="23.8" r="2.6" fill="#7dd3fc" />
          </svg>
        </div>

        <h1 className="font-display text-[30px] leading-none font-extrabold tracking-[-0.02em] text-white">
          {APP_BRAND.name}
        </h1>
        <p className="mt-2.5 text-[13px] font-medium tracking-[0.02em] text-sky-200/75">
          {APP_BRAND.subtitleFr}
        </p>

        {/* Minimal GPU-composited progress sweep */}
        <div
          aria-hidden="true"
          className="mt-7 w-28 h-[2.5px] rounded-full bg-white/10 overflow-hidden"
        >
          <div className="h-full w-full rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 aq-splash-progress-fill" />
        </div>
      </div>
    </div>
  );
};
