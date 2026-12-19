import React, { useEffect } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Check,
  Compass,
  Globe,
  Layers,
  Map,
  Moon,
  Mountain,
  RotateCw,
  Satellite,
  Sparkles,
  X,
} from 'lucide';
import { BasemapId } from '../../types';
import { LiquidGlassSurface } from '../LiquidGlassSurface';
import { BASEMAPS } from '../MapCanvas';

interface Props {
  open: boolean;
  basemap: BasemapId;
  onSelect: (id: BasemapId) => void;
  viewMode: '2d' | '3d';
  onChangeViewMode: (mode: '2d' | '3d') => void;
  terrain3DEnabled: boolean;
  onToggleTerrain3D: () => void;
  tilt3DEnabled: boolean;
  onToggleTilt3D: () => void;
  onResetNorth: () => void;
  hasSelectedCoords?: boolean;
  onRecenter?: () => void;
  onClose: () => void;
}

const BASEMAP_ITEMS: Array<{
  id: BasemapId;
  subtitle: string;
  icon: any;
}> = [
  { id: 'apple4k', subtitle: 'Apple Maps Satellite 4K Ultra HD (512px)', icon: Sparkles },
  { id: 'sentinel2', subtitle: 'Imagerie satellite sans nuages 10m', icon: Satellite },
  { id: 'esri', subtitle: 'Photos aériennes & satellite haute résolution', icon: Globe },
  { id: 'dark', subtitle: 'Fond sombre minimal pour couches géospatiales', icon: Moon },
  { id: 'osm', subtitle: 'Topographie, routes et cours d’eau', icon: Map },
  { id: 'google', subtitle: 'Google Maps Platform interactif', icon: Globe },
];

/**
 * Unified mobile "Calques & 3D" drawer:
 * Houses 2D/3D Globe mode, 3D relief/tilt/north controls, and all 5 basemaps
 * behind a single compact map button so the phone map stays unobstructed.
 */
export const PhoneBasemapSheet: React.FC<Props> = React.memo(
  ({
    open,
    basemap,
    onSelect,
    viewMode,
    onChangeViewMode,
    terrain3DEnabled,
    onToggleTerrain3D,
    tilt3DEnabled,
    onToggleTilt3D,
    onResetNorth,
    hasSelectedCoords = false,
    onRecenter,
    onClose,
  }) => {
    useEffect(() => {
      if (!open) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Calques et contrôles 3D"
        data-testid="phone-layers-3d-drawer"
        className="fixed inset-0 z-50 flex flex-col justify-end"
      >
        {/* Blurred Backdrop */}
        <button
          type="button"
          aria-label="Fermer le tiroir Calques et 3D"
          onClick={onClose}
          className="absolute inset-0 bg-black/65 backdrop-blur-sm phi-transition"
        />

        {/* Compact Mobile Liquid Glass Action Drawer */}
        <LiquidGlassSurface
          cornerRadius={26}
          bezelWidth={20}
          tone="elevated"
          style={{ borderBottomLeftRadius: '0px', borderBottomRightRadius: '0px' }}
          className="relative z-10 max-h-[82dvh] shadow-[0_-16px_48px_rgba(0,0,0,0.8)] phi-enter-up"
          contentClassName="flex flex-col max-h-[82dvh]"
        >
          <div
            style={{
              paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
              paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
            }}
            className="pt-2.5 pb-3 border-b border-white/[0.1] shrink-0"
          >
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mb-2.5" aria-hidden="true" />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-sky-400/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                  <MorphIcon icon={Layers} size={16} reducedMotion="user" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-white leading-tight truncate">
                    Calques &amp; 3D
                  </h2>
                  <p className="text-[11px] text-slate-400 truncate">
                    Relief, globe et fond cartographique
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer Calques et 3D"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] text-slate-300 active:text-white active:bg-white/15 flex items-center justify-center shrink-0"
              >
                <MorphIcon icon={X} size={17} reducedMotion="user" />
              </button>
            </div>
          </div>

          <div
            style={{
              paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
              paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
              paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
            }}
            className="flex-1 overflow-y-auto overflow-x-hidden mobile-scroller py-3 space-y-4"
          >
            {/* Section 1: 2D / 3D Globe & Relief Controls */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Projection &amp; Relief
                </span>
                {hasSelectedCoords && onRecenter && (
                  <button
                    type="button"
                    onClick={() => {
                      onRecenter();
                      onClose();
                    }}
                    className="min-h-[36px] px-2.5 rounded-lg bg-white/[0.06] border border-white/10 text-[11px] font-medium text-sky-300 inline-flex items-center gap-1.5"
                  >
                    <MorphIcon icon={Compass} size={13} reducedMotion="user" />
                    <span>Recentrer</span>
                  </button>
                )}
              </div>

              <div
                role="group"
                aria-label="Mode d'affichage 2D ou Globe 3D"
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === '2d'}
                  onClick={() => onChangeViewMode('2d')}
                  className={`min-h-[46px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 phi-transition ${
                    viewMode === '2d'
                      ? 'bg-sky-400/20 border-sky-400/50 text-sky-100'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-300 active:bg-white/[0.08]'
                  }`}
                >
                  <MorphIcon icon={Map} size={15} reducedMotion="user" />
                  <span>Carte 2D</span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === '3d'}
                  onClick={() => onChangeViewMode('3d')}
                  className={`min-h-[46px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 phi-transition ${
                    viewMode === '3d'
                      ? 'bg-sky-400/20 border-sky-400/50 text-sky-100'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-300 active:bg-white/[0.08]'
                  }`}
                >
                  <MorphIcon icon={Globe} size={15} reducedMotion="user" />
                  <span>Globe 3D</span>
                </button>
              </div>

              {viewMode === '3d' && (
                <div className="grid grid-cols-3 gap-2 pt-0.5">
                  <button
                    type="button"
                    aria-pressed={terrain3DEnabled}
                    onClick={onToggleTerrain3D}
                    className={`min-h-[44px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 phi-transition ${
                      terrain3DEnabled
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                        : 'bg-white/[0.04] border-white/[0.08] text-slate-300'
                    }`}
                  >
                    <MorphIcon icon={Mountain} size={13} reducedMotion="user" />
                    <span className="truncate">Relief DEM</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={tilt3DEnabled}
                    onClick={onToggleTilt3D}
                    className={`min-h-[44px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 phi-transition ${
                      tilt3DEnabled
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-white/[0.04] border-white/[0.08] text-slate-300'
                    }`}
                  >
                    <MorphIcon icon={RotateCw} size={13} reducedMotion="user" />
                    <span className="truncate">{tilt3DEnabled ? 'Incliné' : 'Zénith'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onResetNorth}
                    className="min-h-[44px] px-2 rounded-xl border bg-white/[0.04] border-white/[0.08] text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1.5"
                  >
                    <MorphIcon icon={Compass} size={13} reducedMotion="user" />
                    <span>Nord</span>
                  </button>
                </div>
              )}
            </div>

            {/* Section 2: Basemap Picker */}
            <div className="space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                Fond de carte
              </span>
              <div className="space-y-1.5" role="radiogroup" aria-label="Fonds cartographiques">
                {BASEMAP_ITEMS.map((item) => {
                  const active = basemap === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        onSelect(item.id);
                        onClose();
                      }}
                      className={`w-full min-h-[50px] px-3 py-2 rounded-2xl flex items-center gap-3 text-left border phi-transition ${
                        active
                          ? 'bg-sky-400/15 border-sky-400/50 text-white'
                          : 'bg-white/[0.03] border-white/[0.07] text-slate-200 active:bg-white/[0.08]'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          active ? 'bg-sky-400/20 text-sky-300' : 'bg-white/[0.06] text-slate-400'
                        }`}
                      >
                        <MorphIcon icon={item.icon} size={17} reducedMotion="user" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold leading-tight truncate">
                          {BASEMAPS[item.id].label}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {item.subtitle}
                        </div>
                      </div>
                      {active && (
                        <span className="w-6 h-6 rounded-full bg-sky-400 text-slate-950 flex items-center justify-center shrink-0">
                          <MorphIcon icon={Check} size={14} strokeWidth={2.8} reducedMotion="user" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </LiquidGlassSurface>
      </div>
    );
  }
);
