import React, { useCallback, useRef } from 'react';
import { computeSpotlightCoords } from '../../utils/appUiMotion';

export type SpotlightTone = 'sky' | 'emerald' | 'amber' | 'indigo' | 'rose';

const TONE_SPOTLIGHT_RGB: Record<SpotlightTone, string> = {
  sky: '56, 189, 248',
  emerald: '52, 211, 153',
  amber: '251, 191, 36',
  indigo: '129, 140, 248',
  rose: '251, 113, 133',
};

interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Ambient glare accent matching the card's telemetry domain */
  tone?: SpotlightTone;
  /** Disable pointer tracking on static or dense mobile rows */
  interactive?: boolean;
  children: React.ReactNode;
}

/**
 * React Bits Pro App UI SpotlightCard adapted to TERRA-PULSE's dark scientific
 * Liquid Glass aesthetic. Tracks pointer movement via CSS custom properties
 * (`--spot-x`, `--spot-y`) with zero React re-renders and automatic degradation
 * on touch devices, `lite` tier, and `prefers-reduced-motion`.
 */
export const SpotlightCard: React.FC<SpotlightCardProps> = React.memo(
  ({
    tone = 'sky',
    interactive = true,
    className = '',
    style,
    onPointerMove,
    onPointerLeave,
    children,
    ...rest
  }) => {
    const cardRef = useRef<HTMLDivElement>(null);
    const rafRef = useRef<number | null>(null);

    const handlePointerMove = useCallback(
      (ev: React.PointerEvent<HTMLDivElement>) => {
        onPointerMove?.(ev);
        if (!interactive || ev.pointerType === 'touch') return;
        const el = cardRef.current;
        if (!el) return;
        const clientX = ev.clientX;
        const clientY = ev.clientY;
        if (rafRef.current !== null) return;
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          const node = cardRef.current;
          if (!node) return;
          const rect = node.getBoundingClientRect();
          const { xPct, yPct } = computeSpotlightCoords(clientX, clientY, rect);
          node.style.setProperty('--spot-x', `${xPct}%`);
          node.style.setProperty('--spot-y', `${yPct}%`);
          node.dataset.spotActive = 'true';
        });
      },
      [interactive, onPointerMove]
    );

    const handlePointerLeave = useCallback(
      (ev: React.PointerEvent<HTMLDivElement>) => {
        onPointerLeave?.(ev);
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        const el = cardRef.current;
        if (el) {
          delete el.dataset.spotActive;
        }
      },
      [onPointerLeave]
    );

    const mergedStyle: React.CSSProperties = {
      ...style,
      ['--spot-rgb' as string]: TONE_SPOTLIGHT_RGB[tone],
    };

    return (
      <div
        ref={cardRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        style={mergedStyle}
        className={`spatial-card aq-spotlight-card relative overflow-hidden ${className}`}
        {...rest}
      >
        <span aria-hidden="true" className="aq-spotlight-glare" />
        <div className="relative z-[1]">{children}</div>
      </div>
    );
  }
);
