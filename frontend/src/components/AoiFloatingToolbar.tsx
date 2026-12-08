import React, { useRef } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  BarChart3,
  Check,
  Pentagon,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide';
import { AoiDrawMode, AoiPolygon } from '../types';
import { LiquidGlassSurface } from './LiquidGlassSurface';
import { AnimatedNumber } from './ui/AnimatedNumber';

interface Props {
  drawMode: AoiDrawMode;
  onChangeDrawMode: (mode: AoiDrawMode) => void;
  draftVertexCount: number;
  onUndoDraftVertex: () => void;
  onFinishPolygon: () => void;
  onCancelDraw: () => void;
  activeAoi: AoiPolygon | null;
  onClearAoi: () => void;
  onImportGeoJsonFile: (file: File) => void;
  onOpenZonalStats: () => void;
  topOffsetClass: string;
  hidden?: boolean;
}

export const AoiFloatingToolbar: React.FC<Props> = React.memo(
  ({
    drawMode,
    onChangeDrawMode,
    draftVertexCount,
    onUndoDraftVertex,
    onFinishPolygon,
    onCancelDraw,
    activeAoi,
    onClearAoi,
    onImportGeoJsonFile,
    onOpenZonalStats,
    topOffsetClass,
    hidden = false,
  }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);

    if (hidden) return null;

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        onImportGeoJsonFile(file);
      }
      e.target.value = '';
    };

    const isDrawing = drawMode !== 'none';

    return (
      <div
        className={`fixed z-[24] pointer-events-none flex flex-col items-start gap-2 ${topOffsetClass}`}
        data-testid="aoi-floating-toolbar"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".geojson,.json,application/geo+json,application/json"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />

        <LiquidGlassSurface
          cornerRadius={20}
          bezelWidth={16}
          tone="clear"
          className="pointer-events-auto"
          contentClassName="p-1.5 flex items-center gap-1"
        >
          <button
            type="button"
            onClick={() => onChangeDrawMode(drawMode === 'polygon' ? 'none' : 'polygon')}
            aria-pressed={drawMode === 'polygon'}
            aria-label="Dessiner un polygone AOI libre"
            title="Polygone AOI libre"
            className={`h-8 px-2.5 rounded-xl text-[11px] font-medium flex items-center gap-1.5 phi-transition ${
              drawMode === 'polygon'
                ? 'bg-sky-500/30 text-sky-100 ring-1 ring-sky-400/50'
                : 'text-slate-200 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <MorphIcon
              icon={drawMode === 'polygon' ? X : Pentagon}
              size={13}
              spring="snappy"
              reducedMotion="user"
            />
            <span className="hidden sm:inline">Polygone</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeDrawMode(drawMode === 'rectangle' ? 'none' : 'rectangle')}
            aria-pressed={drawMode === 'rectangle'}
            aria-label="Dessiner un rectangle AOI"
            title="Rectangle AOI rapide"
            className={`h-8 px-2.5 rounded-xl text-[11px] font-medium flex items-center gap-1.5 phi-transition ${
              drawMode === 'rectangle'
                ? 'bg-sky-500/30 text-sky-100 ring-1 ring-sky-400/50'
                : 'text-slate-200 hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <MorphIcon
              icon={drawMode === 'rectangle' ? X : Square}
              size={13}
              spring="snappy"
              reducedMotion="user"
            />
            <span className="hidden sm:inline">Rectangle</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Importer un polygone GeoJSON"
            title="Importer un fichier GeoJSON"
            className="h-8 px-2 rounded-xl text-[11px] font-medium text-slate-200 hover:text-white hover:bg-white/[0.08] flex items-center gap-1.5 phi-transition"
          >
            <MorphIcon icon={Upload} size={13} spring="snappy" reducedMotion="user" />
            <span className="hidden md:inline">GeoJSON</span>
          </button>

          {activeAoi && !isDrawing && (
            <>
              <span className="w-px h-5 bg-white/15 mx-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={onOpenZonalStats}
                aria-label="Ouvrir les statistiques zonales de l'AOI"
                className="h-8 px-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-[11px] font-semibold flex items-center gap-1.5 phi-transition"
              >
                <MorphIcon icon={BarChart3} size={13} className="text-emerald-300" spring="snappy" reducedMotion="user" />
                <span className="font-mono tabular-nums">
                  {activeAoi.areaKm2 >= 1 ? (
                    <AnimatedNumber value={activeAoi.areaKm2} decimals={2} suffix=" km²" />
                  ) : (
                    <AnimatedNumber value={activeAoi.areaHa} decimals={1} suffix=" ha" />
                  )}
                </span>
                <span>Stats</span>
              </button>
              <button
                type="button"
                onClick={onClearAoi}
                aria-label="Effacer le polygone AOI actif"
                title="Effacer l'AOI"
                className="w-8 h-8 rounded-xl text-slate-300 hover:text-rose-300 hover:bg-rose-500/15 flex items-center justify-center phi-transition"
              >
                <MorphIcon icon={Trash2} size={13} reducedMotion="user" />
              </button>
            </>
          )}
        </LiquidGlassSurface>

        {isDrawing && (
          <LiquidGlassSurface
            cornerRadius={14}
            bezelWidth={14}
            displacementScale={20}
            aberrationIntensity={1.4}
            tone="elevated"
            className="pointer-events-auto max-w-[320px]"
            contentClassName="px-3 py-2 flex items-center gap-2 text-[11px] text-sky-100"
          >
            <span className="leading-snug">
              {drawMode === 'rectangle'
                ? draftVertexCount === 0
                  ? 'Cliquez le 1er coin du rectangle sur la carte.'
                  : 'Cliquez le coin opposé pour fermer le rectangle.'
                : draftVertexCount < 3
                ? `Cliquez sur la carte pour poser les sommets (${draftVertexCount}/3 min).`
                : `${draftVertexCount} sommets · Cliquez Terminer ou double-cliquez.`}
            </span>

            {drawMode === 'polygon' && draftVertexCount > 0 && (
              <button
                type="button"
                onClick={onUndoDraftVertex}
                aria-label="Annuler le dernier sommet"
                title="Annuler le dernier sommet"
                className="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-slate-200 flex items-center justify-center shrink-0"
              >
                <MorphIcon icon={Undo2} size={13} reducedMotion="user" />
              </button>
            )}

            {drawMode === 'polygon' && draftVertexCount >= 3 && (
              <button
                type="button"
                onClick={onFinishPolygon}
                aria-label="Terminer le polygone AOI"
                className="h-7 px-2 rounded-lg bg-emerald-500/30 hover:bg-emerald-500/40 border border-emerald-400/40 text-emerald-100 font-semibold flex items-center gap-1 shrink-0"
              >
                <MorphIcon icon={Check} size={12} reducedMotion="user" />
                <span>Terminer</span>
              </button>
            )}

            <button
              type="button"
              onClick={onCancelDraw}
              aria-label="Annuler le dessin AOI"
              title="Annuler"
              className="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 flex items-center justify-center shrink-0"
            >
              <MorphIcon icon={X} size={13} reducedMotion="user" />
            </button>
          </LiquidGlassSurface>
        )}
      </div>
    );
  }
);
