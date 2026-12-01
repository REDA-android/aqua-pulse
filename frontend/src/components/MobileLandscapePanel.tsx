import React from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Activity,
  ArrowLeftRight,
  Database,
  Loader2,
  MessageSquare,
  RotateCcw,
  Satellite,
  X,
} from 'lucide';
import { StudioTab } from '../types';
import { computeLandscapeSplit, LandscapeSplitMode } from '../utils/viewportLayout';

interface Props {
  splitMode: LandscapeSplitMode;
  onChangeSplitMode: (mode: LandscapeSplitMode) => void;
  activeTab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
  hasSelectedCoords: boolean;
  isLoading: boolean;
  onReset: () => void;
  children: React.ReactNode;
}

const LANDSCAPE_TABS: Array<{ id: StudioTab; label: string; icon: any }> = [
  { id: 'telemetry', label: 'Hydrique', icon: Activity },
  { id: 'satellite', label: 'Satellite', icon: Satellite },
  { id: 'catalog', label: 'Catalogue', icon: Database },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare },
];

export const MobileLandscapePanel: React.FC<Props> = React.memo(
  ({
    splitMode,
    onChangeSplitMode,
    activeTab,
    onChangeTab,
    hasSelectedCoords,
    isLoading,
    onReset,
    children,
  }) => {
    const split = computeLandscapeSplit(splitMode);
    const isHidden = splitMode === 'map-only';
    const nextInvertMode: LandscapeSplitMode =
      splitMode === 'map-major' ? 'panel-major' : 'map-major';
    const renderedWidthPct = isHidden ? 38.2 : split.panelPct;

    return (
      <aside
        aria-label="Panneau Studio Paysage AQUA-PULSE"
        aria-hidden={isHidden}
        data-landscape-split={splitMode}
        style={{ width: `${renderedWidthPct}%` }}
        className={`fixed top-0 right-0 bottom-0 z-30 bg-[#070b15]/96 backdrop-blur-xl border-l border-white/[0.08] flex flex-col overflow-hidden phi-split-transition ${
          isHidden
            ? 'translate-x-full opacity-0 pointer-events-none invisible'
            : 'translate-x-0 opacity-100 pointer-events-auto visible'
        }`}
      >
        {/* Compact Landscape Header: 4 Studio Tabs + Golden Invert Toggle + Close */}
        <div className="flex items-center gap-phi-1 px-phi-2 py-phi-1 border-b border-white/[0.07] shrink-0">
          <nav
            aria-label="Sections du Studio"
            className="grid grid-cols-4 gap-0.5 p-0.5 rounded-xl bg-[#050811]/90 border border-white/[0.06] flex-1 min-w-0"
          >
            {LANDSCAPE_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const showLabel = splitMode === 'panel-major';
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeTab(tab.id)}
                  tabIndex={isHidden ? -1 : 0}
                  aria-label={tab.label}
                  title={tab.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`h-phi-control rounded-lg flex items-center justify-center gap-phi-1 text-[11px] font-semibold phi-transition px-1.5 min-w-0 ${
                    isActive
                      ? 'bg-white/[0.12] text-white ring-1 ring-white/10'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <MorphIcon
                    icon={tab.icon}
                    size={showLabel ? 13 : 14}
                    strokeWidth={isActive ? 2.3 : 1.8}
                    className={isActive ? 'text-sky-400 shrink-0' : 'shrink-0'}
                    reducedMotion="user"
                  />
                  {showLabel && <span className="truncate">{tab.label}</span>}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => onChangeSplitMode(nextInvertMode)}
            tabIndex={isHidden ? -1 : 0}
            aria-label={`Inverser le ratio d'or (${split.ratioLabel})`}
            title={`Inverser ${split.ratioLabel}`}
            className="h-phi-control px-phi-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-sky-300 inline-flex items-center gap-1 text-phi-micro font-mono tabular-nums shrink-0 phi-transition"
          >
            <MorphIcon icon={ArrowLeftRight} size={12} reducedMotion="user" />
            <span>{split.panelPct}%</span>
          </button>

          {hasSelectedCoords && (
            <button
              type="button"
              onClick={onReset}
              tabIndex={isHidden ? -1 : 0}
              aria-label="Réinitialiser la zone"
              className="w-8 h-phi-control rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 shrink-0 phi-transition"
            >
              <MorphIcon icon={RotateCcw} size={13} reducedMotion="user" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onChangeSplitMode('map-only')}
            tabIndex={isHidden ? -1 : 0}
            aria-label="Masquer le panneau Studio"
            className="w-8 h-phi-control rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 shrink-0 phi-transition"
          >
            <MorphIcon icon={X} size={14} reducedMotion="user" />
          </button>
        </div>

        {isLoading && (
          <div
            role="status"
            aria-live="polite"
            className="mx-phi-2 mt-phi-2 px-phi-2 py-phi-1 rounded-xl bg-sky-500/10 border border-sky-400/30 flex items-center gap-phi-2 text-[11px] shrink-0"
          >
            <MorphIcon icon={Loader2} size={13} className="text-sky-400 animate-spin shrink-0" reducedMotion="user" />
            <span className="font-semibold text-sky-200 truncate">Analyse satellitaire en cours...</span>
          </div>
        )}

        <main
          role="main"
          className="flex-1 overflow-y-auto overflow-x-hidden scroller p-phi-3 space-y-phi-3"
        >
          {!isHidden ? children : null}
        </main>
      </aside>
    );
  }
);
