import React, { useCallback, useRef, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import { RotateCcw, RotateCw } from 'lucide';
import {
  computeAngleFromDialCenter,
  formatCardinalDirection,
  normalizeBearing,
} from '../utils/compassMath';

interface Props {
  bearing: number;
  onChangeBearing: (next: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
  topClass?: string;
}

/**
 * Interactive Liquid Glass Geographic North Compass HUD.
 * - Shows real-time map azimuth relative to Geographic North (0° N)
 * - Supports dragging the dial ring, +/-15° fine rotation, and 1-click North reset
 */
export const MapCompass: React.FC<Props> = React.memo(
  ({ bearing, onChangeBearing, onDraggingChange, topClass = 'top-[68px] left-3' }) => {
    const dialRef = useRef<HTMLDivElement>(null);
    const [dragging, setDragging] = useState(false);

    const normalized = normalizeBearing(bearing);
    const cardinal = formatCardinalDirection(normalized);
    const isAlignedNorth = normalized === 0;

    const updateAngleFromPointer = useCallback(
      (clientX: number, clientY: number) => {
        const el = dialRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        onChangeBearing(computeAngleFromDialCenter(clientX, clientY, cx, cy));
      },
      [onChangeBearing]
    );

    const handlePointerDown = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        // Ignore clicks on the central North reset button
        if ((e.target as HTMLElement).closest('button[data-north-reset="true"]')) {
          return;
        }
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        onDraggingChange?.(true);
        updateAngleFromPointer(e.clientX, e.clientY);
      },
      [onDraggingChange, updateAngleFromPointer]
    );

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragging) return;
        e.stopPropagation();
        updateAngleFromPointer(e.clientX, e.clientY);
      },
      [dragging, updateAngleFromPointer]
    );

    const handlePointerUp = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragging) return;
        e.stopPropagation();
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore if already released
        }
        setDragging(false);
        onDraggingChange?.(false);
      },
      [dragging, onDraggingChange]
    );

    return (
      <div
        className={`absolute ${topClass} z-[25] pointer-events-auto flex items-center gap-1.5 select-none`}
        data-testid="map-compass-hud"
        data-bearing={normalized}
      >
        <div className="spatial-panel rounded-2xl p-1.5 flex items-center gap-1.5">
          {/* Interactive Compass Rose Dial */}
          <div
            ref={dialRef}
            role="slider"
            tabIndex={0}
            aria-label={`Boussole interactive : orientation ${normalized}° ${cardinal} par rapport au Nord géographique`}
            aria-valuemin={0}
            aria-valuemax={359}
            aria-valuenow={normalized}
            aria-valuetext={`${normalized} degrés ${cardinal}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onChangeBearing(normalizeBearing(normalized - 15));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                onChangeBearing(normalizeBearing(normalized + 15));
              } else if (e.key === 'Home' || e.key === '0') {
                e.preventDefault();
                onChangeBearing(0);
              }
            }}
            style={{ touchAction: 'none' }}
            className="relative w-12 h-12 rounded-full bg-[#060b16]/85 border border-white/15 cursor-grab active:cursor-grabbing flex items-center justify-center shadow-inner focus:outline-none"
            title="Glisser pour orienter la carte · Cliquer sur N pour réaligner au Nord"
          >
            {/* Rotating Rose + Cardinal Markers (counter-rotated by -bearing so N always points to Geographic North on screen) */}
            <svg
              viewBox="0 0 64 64"
              className="w-11 h-11 pointer-events-none"
              style={{
                transform: `rotate(${-normalized}deg)`,
                transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              aria-hidden="true"
            >
              <circle
                cx="32"
                cy="32"
                r="28"
                fill="none"
                stroke="rgba(148,163,184,0.22)"
                strokeWidth="1"
              />
              {/* Degree ticks every 45 deg */}
              {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                <line
                  key={deg}
                  x1="32"
                  y1="4"
                  x2="32"
                  y2={deg % 90 === 0 ? '8' : '6.5'}
                  stroke={deg === 0 ? '#fb7185' : 'rgba(203,213,225,0.45)'}
                  strokeWidth={deg === 0 ? '1.8' : '1'}
                  transform={`rotate(${deg} 32 32)`}
                />
              ))}
              {/* Cardinal Letters */}
              <text
                x="32"
                y="14.5"
                textAnchor="middle"
                fontSize="8"
                fontWeight="800"
                fill="#fb7185"
                fontFamily="JetBrains Mono, monospace"
              >
                N
              </text>
              <text
                x="53"
                y="34.5"
                textAnchor="middle"
                fontSize="6.5"
                fontWeight="600"
                fill="#94a3b8"
                fontFamily="JetBrains Mono, monospace"
              >
                E
              </text>
              <text
                x="32"
                y="56"
                textAnchor="middle"
                fontSize="6.5"
                fontWeight="600"
                fill="#94a3b8"
                fontFamily="JetBrains Mono, monospace"
              >
                S
              </text>
              <text
                x="11"
                y="34.5"
                textAnchor="middle"
                fontSize="6.5"
                fontWeight="600"
                fill="#94a3b8"
                fontFamily="JetBrains Mono, monospace"
              >
                O
              </text>

              {/* North / South Precision Needle */}
              <polygon points="32,16 35.2,32 28.8,32" fill="#fb7185" />
              <polygon points="32,48 35.2,32 28.8,32" fill="#38bdf8" fillOpacity="0.72" />
              <circle cx="32" cy="32" r="2.8" fill="#f8fafc" />
            </svg>

            {/* Clickable Central North Snap Button */}
            <button
              type="button"
              data-north-reset="true"
              onClick={() => onChangeBearing(0)}
              aria-label="Réorienter la carte vers le Nord géographique (0°)"
              title="Aligner au Nord géographique (0°)"
              className="absolute w-5 h-5 rounded-full focus:outline-none"
            />
          </div>

          {/* Azimuth Readout + Fine Controls */}
          <div className="flex flex-col gap-1 pr-0.5">
            <button
              type="button"
              onClick={() => onChangeBearing(0)}
              aria-label={`Orientation actuelle ${normalized}° ${cardinal} — cliquer pour réinitialiser au Nord`}
              className={`px-2 py-0.5 rounded-lg text-[10.5px] font-mono font-bold tabular-nums text-left phi-transition flex items-center gap-1 ${
                isAlignedNorth
                  ? 'text-slate-200 hover:bg-white/[0.08]'
                  : 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/40 hover:bg-rose-500/30'
              }`}
            >
              <span className={isAlignedNorth ? 'text-rose-400' : 'text-rose-300'}>N</span>
              <span>
                {normalized}° {cardinal}
              </span>
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onChangeBearing(normalizeBearing(normalized - 15))}
                aria-label="Pivoter la carte de 15° vers la gauche"
                title="-15°"
                className="w-6 h-5 rounded-md bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white phi-transition"
              >
                <MorphIcon icon={RotateCcw} size={11} reducedMotion="user" />
              </button>
              <button
                type="button"
                onClick={() => onChangeBearing(normalizeBearing(normalized + 15))}
                aria-label="Pivoter la carte de 15° vers la droite"
                title="+15°"
                className="w-6 h-5 rounded-md bg-white/[0.05] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white phi-transition"
              >
                <MorphIcon icon={RotateCw} size={11} reducedMotion="user" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
