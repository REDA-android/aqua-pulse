import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getMobileSplashTimings } from '../../utils/mobileIntro';

interface Props {
  open: boolean;
  onComplete: () => void;
}

/**
 * Pure Mobile-Only Animated Splash Screen (< 768px):
 * - Branded AQUA-PULSE atmospheric reveal over #050811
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
      aria-label="Démarrage AQUA-PULSE"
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
      {/* Subtle deep-space & ocean ambient glow */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(68% 48% at 50% 44%, rgba(14, 165, 233, 0.20) 0%, rgba(16, 185, 129, 0.06) 44%, rgba(5, 8, 17, 0) 78%)',
        }}
      />

      {/* Centered Emblem + Wordmark */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 aq-splash-emblem">
        <div className="relative w-24 h-24 flex items-center justify-center mb-6">
          {/* Synchronized hydro-radar ripple */}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-sky-400/35 aq-splash-ripple"
          />

          {/* Liquid Glass medallion */}
          <span
            aria-hidden="true"
            className="absolute inset-2 rounded-full bg-gradient-to-b from-sky-400/20 via-sky-500/10 to-slate-950/60 border border-white/25 shadow-[0_0_40px_rgba(56,189,248,0.28),inset_0_1px_1px_rgba(255,255,255,0.4)] backdrop-blur-md"
          />

          {/* AQUA-PULSE Orbital Drop Emblem */}
          <svg
            viewBox="0 0 64 64"
            className="relative w-11 h-11"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="aqSplashDropFill" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#0284c7" stopOpacity="0.22" />
              </linearGradient>
              <linearGradient id="aqSplashDropStroke" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#e0f2fe" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
            </defs>
            <ellipse
              cx="32"
              cy="37"
              rx="22"
              ry="8.5"
              transform="rotate(-14 32 37)"
              fill="none"
              stroke="rgba(56, 189, 248, 0.35)"
              strokeWidth="1.4"
              strokeDasharray="3 3"
            />
            <path
              d="M32 10C32 10 17 28 17 38.5C17 46.8 23.7 53.5 32 53.5C40.3 53.5 47 46.8 47 38.5C47 28 32 10 32 10Z"
              fill="url(#aqSplashDropFill)"
              stroke="url(#aqSplashDropStroke)"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <circle cx="32" cy="39.5" r="4.2" fill="#34d399" />
          </svg>
        </div>

        <h1 className="font-display text-[30px] leading-none font-extrabold tracking-[-0.02em] text-white">
          AQUA-PULSE
        </h1>
        <p className="mt-2.5 text-[13px] font-medium tracking-[0.02em] text-sky-200/75">
          Intelligence hydrique spatiale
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
