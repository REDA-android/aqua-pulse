import React, { useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import { SlidersHorizontal } from 'lucide';
import type { LiveSpectralTile } from '../types';
import { getSpectralLegendSpec } from '../utils/spectralAdvisor';

interface Props {
  activeIndex: string;
  spectralTile: LiveSpectralTile | null;
  compareMode?: boolean;
  compareRightIndex?: string;
  compareRightTile?: LiveSpectralTile | null;
}

export const DynamicSpectralLegend: React.FC<Props> = React.memo(
  ({
    activeIndex,
    spectralTile,
    compareMode = false,
    compareRightIndex = 'NDVI',
    compareRightTile = null,
  }) => {
    const [legendTab, setLegendTab] = useState<'left' | 'right'>('left');

    const showingRight = compareMode && legendTab === 'right';
    const targetCode = showingRight ? compareRightIndex : activeIndex;
    const targetTile = showingRight ? compareRightTile : spectralTile;
    const spec = getSpectralLegendSpec(targetCode, targetTile);

    return (
      <div
        className="spatial-card rounded-2xl p-3.5 space-y-3"
        aria-label={`Légende dynamique pour l'indice ${spec.index}`}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-white flex items-center gap-1.5 min-w-0">
            <MorphIcon icon={SlidersHorizontal} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
            <span className="truncate">Légende Dynamique</span>
          </h3>
          <span className="font-mono text-[11px] font-semibold text-sky-300 tabular-nums whitespace-nowrap shrink-0">
            {spec.index} : {spec.fullRange}
          </span>
        </div>

        {compareMode && (
          <div
            role="tablist"
            aria-label="Choisir la légende à afficher"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#050811]/85 border border-white/[0.08]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!showingRight}
              onClick={() => setLegendTab('left')}
              className={`h-7 px-2 rounded-lg font-mono text-[11px] font-semibold phi-transition whitespace-nowrap truncate ${
                !showingRight
                  ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-400/35'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Gauche · {activeIndex}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={showingRight}
              onClick={() => setLegendTab('right')}
              className={`h-7 px-2 rounded-lg font-mono text-[11px] font-semibold phi-transition whitespace-nowrap truncate ${
                showingRight
                  ? 'bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-400/35'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Droite · {compareRightIndex}
            </button>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-200 font-medium truncate">{spec.title}</span>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
              Plage {spec.displayRange}
            </span>
          </div>
          <div
            className="h-2.5 w-full rounded-full ring-1 ring-white/20"
            style={{ background: spec.gradient }}
          />
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-300 tabular-nums">
            <span>{spec.minLabel}</span>
            <span>{spec.maxLabel}</span>
          </div>
        </div>

        <ul className="space-y-1.5 pt-1 border-t border-white/[0.08]" aria-label="Seuils d'interprétation">
          {spec.thresholds.map((stop) => (
            <li key={stop.range} className="flex items-center justify-between gap-2 text-[11px]">
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-[3px] ring-1 ring-white/25 shrink-0"
                  style={{ backgroundColor: stop.swatch }}
                  aria-hidden="true"
                />
                <span className="text-slate-200 truncate">{stop.label}</span>
              </span>
              <span className="font-mono text-[10.5px] font-semibold text-slate-300 tabular-nums shrink-0">
                {stop.range}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
);
