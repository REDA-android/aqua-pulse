import React, { useEffect, useRef, useState } from 'react';
import {
  formatAnimatedMetric,
  interpolateMetric,
  resolveMetricAnimationDuration,
} from '../../utils/appUiMotion';

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  signed?: boolean;
  locale?: string;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
}

/**
 * React Bits Pro-inspired smooth tabular-nums numeric counter for scientific KPIs.
 * Uses requestAnimationFrame with exponential ease-out settling and automatically
 * snaps immediately under `prefers-reduced-motion` or hardware `data-perf-tier="lite"`.
 */
export const AnimatedNumber: React.FC<AnimatedNumberProps> = React.memo(
  ({
    value,
    decimals = 0,
    signed = false,
    locale,
    prefix = '',
    suffix = '',
    durationMs = 460,
    className = '',
  }) => {
    const [displayValue, setDisplayValue] = useState<number>(value);
    const prevRef = useRef<number>(value);
    const rafRef = useRef<number | null>(null);

    useEffect(() => {
      if (!Number.isFinite(value)) {
        prevRef.current = value;
        setDisplayValue(value);
        return;
      }

      const perfTier =
        typeof document !== 'undefined'
          ? document.documentElement.getAttribute('data-perf-tier')
          : 'high';
      const prefersReduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const resolvedDuration = resolveMetricAnimationDuration(
        durationMs,
        perfTier,
        prefersReduced
      );

      const startVal = Number.isFinite(prevRef.current) ? prevRef.current : 0;
      if (resolvedDuration <= 0 || Math.abs(value - startVal) < 1e-6 || startVal === 0) {
        prevRef.current = value;
        setDisplayValue(value);
        return;
      }

      let startTs: number | null = null;
      const tick = (now: number) => {
        if (startTs === null) startTs = now;
        const progress = Math.min(1, (now - startTs) / resolvedDuration);
        const next = interpolateMetric(startVal, value, progress);
        setDisplayValue(next);
        if (progress < 1) {
          rafRef.current = window.requestAnimationFrame(tick);
        } else {
          prevRef.current = value;
          setDisplayValue(value);
          rafRef.current = null;
        }
      };

      rafRef.current = window.requestAnimationFrame(tick);

      return () => {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        prevRef.current = value;
      };
    }, [value, durationMs]);

    const formatted = formatAnimatedMetric(displayValue, {
      decimals,
      signed,
      locale,
      prefix,
      suffix,
    });

    return <span className={`tabular-nums ${className}`}>{formatted}</span>;
  }
);
