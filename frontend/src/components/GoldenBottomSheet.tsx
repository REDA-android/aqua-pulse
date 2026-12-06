import React, { useCallback, useRef, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import { ChevronUp, Loader2, Maximize2, Minimize2, RotateCcw, X } from 'lucide';
import { AnalysisResponse, StudioTab } from '../types';
import {
  computeGoldenSheetMetrics,
  resolveNextDetentFromDrag,
  SheetDetent,
  toggleOpenGoldenDetent,
} from '../utils/viewportLayout';

interface Props {
  viewportHeight: number;
  detent: SheetDetent;
  onChangeDetent: (next: SheetDetent) => void;
  activeTab: StudioTab;
  analysis: AnalysisResponse | null;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  isLoading: boolean;
  onReset: () => void;
  children: React.ReactNode;
}

const TAB_TITLES: Record<StudioTab, string> = {
  telemetry: 'Analyse Terrain',
  satellite: 'Satellite',
  monitoring: 'Veille & AOI',
  catalog: 'Catalogue',
  lab: 'Labo Science',
  assistant: 'Assistant IA',
};

export const GoldenBottomSheet: React.FC<Props> = React.memo(
  ({
    viewportHeight,
    detent,
    onChangeDetent,
    activeTab,
    analysis,
    selectedCoords,
    isLoading,
    onReset,
    children,
  }) => {
    const metrics = computeGoldenSheetMetrics(viewportHeight, detent);

    // Drag gesture tracking (GPU transform only during drag)
    const [dragOffsetY, setDragOffsetY] = useState(0);
    const [dragging, setDragging] = useState(false);
    const dragStateRef = useRef<{
      pointerId: number;
      startY: number;
      lastY: number;
      lastTime: number;
      velocityY: number;
      startDetent: SheetDetent;
    } | null>(null);

    const handlePointerDown = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragStateRef.current = {
          pointerId: e.pointerId,
          startY: e.clientY,
          lastY: e.clientY,
          lastTime: performance.now(),
          velocityY: 0,
          startDetent: detent,
        };
        setDragging(true);
        setDragOffsetY(0);
      },
      [detent]
    );

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        const state = dragStateRef.current;
        if (!state || state.pointerId !== e.pointerId) return;

        const now = performance.now();
        const dt = Math.max(1, now - state.lastTime);
        state.velocityY = (e.clientY - state.lastY) / dt;
        state.lastY = e.clientY;
        state.lastTime = now;

        const rawDelta = e.clientY - state.startY;
        // Clamp visual drag so sheet stays comfortably within bounds
        const maxUp = -(metrics.majorHeightPx - metrics.sheetHeightPx + 24);
        const maxDown = metrics.sheetHeightPx + 48;
        setDragOffsetY(Math.max(maxUp, Math.min(maxDown, rawDelta)));
      },
      [metrics.majorHeightPx, metrics.sheetHeightPx]
    );

    const finishDrag = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        const state = dragStateRef.current;
        if (!state || state.pointerId !== e.pointerId) return;

        const totalDeltaY = e.clientY - state.startY;
        const next = resolveNextDetentFromDrag(
          state.startDetent,
          totalDeltaY,
          state.velocityY,
          metrics.usableHeight
        );

        dragStateRef.current = null;
        setDragging(false);
        setDragOffsetY(0);
        onChangeDetent(next);
      },
      [metrics.usableHeight, onChangeDetent]
    );

    const locationTitle =
      analysis?.location.name || selectedCoords?.name || TAB_TITLES[activeTab];

    const isCompact = detent === 'compact';
    const isMajor = detent === 'major';
    const showPeekPill = isCompact && Boolean(selectedCoords || analysis);
    const renderedSheetHeightPx = isCompact ? metrics.minorHeightPx : metrics.sheetHeightPx;
    const sheetTransform = isCompact
      ? 'translate3d(0, calc(100% + 16px), 0)'
      : dragOffsetY !== 0
      ? `translate3d(0, ${dragOffsetY}px, 0)`
      : 'translate3d(0, 0, 0)';

    return (
      <>
        {/* COMPACT DETENT PEEK PILL: smoothly glides above bottom nav when a zone is active */}
        <div
          aria-hidden={!showPeekPill}
          style={{ bottom: 'calc(68px + env(safe-area-inset-bottom))' }}
          className={`fixed inset-x-2.5 z-30 phi-panel-transition ${
            showPeekPill
              ? 'translate-y-0 opacity-100 pointer-events-auto visible'
              : 'translate-y-4 opacity-0 pointer-events-none invisible'
          }`}
        >
          <div className="spatial-panel rounded-2xl px-phi-3 py-phi-2 flex items-center justify-between gap-phi-2">
            <button
              type="button"
              onClick={() => onChangeDetent('minor')}
              tabIndex={showPeekPill ? 0 : -1}
              aria-label="Ouvrir le résumé hydrique (38.2%)"
              className="flex items-center gap-phi-2 min-w-0 flex-1 text-left min-h-[40px] phi-transition"
            >
              <MorphIcon
                icon={isLoading ? Loader2 : ChevronUp}
                size={16}
                className={isLoading ? 'animate-spin text-sky-400 shrink-0' : 'text-sky-400 shrink-0'}
                reducedMotion="user"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold text-white truncate leading-tight">
                  {locationTitle}
                </p>
                <p className="text-[11px] text-slate-400 truncate mt-0.5 tabular-nums">
                  {analysis
                    ? `Score ${analysis.risk.score}/100 · ${analysis.risk.label}`
                    : 'Analyse satellitaire en cours...'}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={onReset}
              tabIndex={showPeekPill ? 0 : -1}
              aria-label="Réinitialiser la zone"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 phi-transition shrink-0"
            >
              <MorphIcon icon={RotateCcw} size={14} reducedMotion="user" />
            </button>
          </div>
        </div>

        {/* GOLDEN RATIO 3-DETENT TACTILE BOTTOM SHEET (always mounted for --motion-phi-curve glide) */}
        <aside
          aria-label="Panneau Studio TERRA-PULSE"
          aria-hidden={isCompact}
          data-detent={detent}
          data-ratio={`${metrics.sheetRatioPct}`}
          style={{
            bottom: 'calc(60px + env(safe-area-inset-bottom))',
            height: `${renderedSheetHeightPx}px`,
            transform: sheetTransform,
          }}
          className={`fixed inset-x-0 z-30 spatial-panel rounded-t-3xl rounded-b-none border-b-0 flex flex-col overflow-hidden ${
            dragging ? '' : 'phi-sheet-transition'
          } ${
            isCompact
              ? 'opacity-0 pointer-events-none invisible'
              : 'opacity-100 pointer-events-auto visible'
          }`}
        >
          {/* Tactile Centered Drag Handle (Pointer Swipe + Tap) */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            className="flex flex-col items-center pt-2.5 pb-1.5 cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
            role="slider"
            aria-label="Glisser pour ajuster la hauteur du panneau (38.2% ou 61.8%)"
            aria-valuemin={0}
            aria-valuemax={62}
            aria-valuenow={Math.round(metrics.sheetRatioPct)}
            tabIndex={isCompact ? -1 : 0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') onChangeDetent('major');
              if (e.key === 'ArrowDown') onChangeDetent(detent === 'major' ? 'minor' : 'compact');
            }}
          >
            <span className="w-10 h-1 rounded-full bg-white/30" aria-hidden="true" />
          </div>

          {/* Sheet Header: Active Location/Section + Golden Detent Switch + Close */}
          <div className="flex items-center justify-between gap-phi-2 px-phi-3 pb-phi-2 border-b border-white/[0.07] shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-phi-1 text-[13px] font-bold text-white">
                <span className="truncate">{locationTitle}</span>
                <span className="text-[11px] font-mono font-normal text-slate-400 shrink-0 tabular-nums">
                  · {metrics.sheetRatioPct}%
                </span>
              </div>
            </div>

            <div className="flex items-center gap-phi-1 shrink-0">
              <button
                type="button"
                onClick={() => onChangeDetent(toggleOpenGoldenDetent(detent))}
                tabIndex={isCompact ? -1 : 0}
                aria-label={isMajor ? 'Réduire au cran 38.2%' : 'Agrandir au cran 61.8%'}
                title={isMajor ? 'Cran 38.2%' : 'Cran 61.8%'}
                className="h-9 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 inline-flex items-center gap-1 text-[11px] font-mono tabular-nums phi-transition"
              >
                <MorphIcon icon={isMajor ? Minimize2 : Maximize2} size={13} reducedMotion="user" />
                <span>{isMajor ? '38%' : '62%'}</span>
              </button>

              {selectedCoords && (
                <button
                  type="button"
                  onClick={onReset}
                  tabIndex={isCompact ? -1 : 0}
                  aria-label="Réinitialiser la zone"
                  title="Réinitialiser"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 phi-transition"
                >
                  <MorphIcon icon={RotateCcw} size={14} reducedMotion="user" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onChangeDetent('compact')}
                tabIndex={isCompact ? -1 : 0}
                aria-label="Fermer le panneau Studio"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 phi-transition"
              >
                <MorphIcon icon={X} size={15} reducedMotion="user" />
              </button>
            </div>
          </div>

          {/* Loading Indicator inside Sheet */}
          {isLoading && (
            <div
              role="status"
              aria-live="polite"
              className="mx-phi-3 mt-phi-2 px-phi-3 py-phi-2 rounded-xl bg-sky-500/10 border border-sky-400/30 flex items-center gap-phi-2 text-phi-caption shrink-0"
            >
              <MorphIcon icon={Loader2} size={15} className="text-sky-400 animate-spin shrink-0" reducedMotion="user" />
              <div className="min-w-0">
                <p className="font-semibold text-sky-200 truncate">Analyse satellitaire en cours...</p>
                <p className="text-phi-micro text-sky-300/75 truncate">NASA POWER (30j) · WeatherNext (7j) · GIBS</p>
              </div>
            </div>
          )}

          {/* Scrollable Studio Body */}
          <main
            role="main"
            className="flex-1 overflow-y-auto overflow-x-hidden scroller p-phi-3 space-y-phi-3"
          >
            {children}
          </main>
        </aside>
      </>
    );
  }
);
