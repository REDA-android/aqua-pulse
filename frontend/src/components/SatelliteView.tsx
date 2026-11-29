import React, { useEffect, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Layers,
  Copy,
  Check,
  Satellite,
  Sliders,
  Droplets,
  Leaf,
  Flame,
  EyeOff,
  Loader2,
  Sparkles,
  Code2,
} from 'lucide';
import { fetchSpectralIndices } from '../services/api';
import {
  AnalysisResponse,
  LiveSpectralTile,
  MapOverlayMode,
  SpectralIndexItem,
} from '../types';

interface Props {
  data: AnalysisResponse | null;
  overlayMode: MapOverlayMode;
  onChangeOverlayMode: (mode: MapOverlayMode) => void;
  opacity: number;
  onChangeOpacity: (val: number) => void;
  activeSpectralIndex: string;
  spectralTile: LiveSpectralTile | null;
  spectralLoading: boolean;
  spectralError: string | null;
  onApplySpectralIndex: (shortName: string) => void;
}

const QUICK_INDICES = ['NDWI', 'MNDWI', 'NDVI', 'NDMI', 'NBR', 'AWEInsh', 'WRI', 'BSI'];

export const SatelliteView: React.FC<Props> = React.memo(({
  data,
  overlayMode,
  onChangeOverlayMode,
  opacity,
  onChangeOpacity,
  activeSpectralIndex,
  spectralTile,
  spectralLoading,
  spectralError,
  onApplySpectralIndex,
}) => {
  const [waterIndices, setWaterIndices] = useState<SpectralIndexItem[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchSpectralIndices({ domain: 'water', limit: 50 })
      .then((res) => setWaterIndices(res.items))
      .catch(() => {});
  }, []);

  const ae = data?.alphaearth_gee;

  const handleCopy = () => {
    if (!ae) return;
    navigator.clipboard.writeText(ae.gee_editor_script);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const layerButtons: { id: MapOverlayMode; label: string; sub: string; icon: any; activeClass: string }[] = [
    {
      id: 'spectral',
      label: `${activeSpectralIndex} S2`,
      sub: 'Sentinel-2 10m',
      icon: Sparkles,
      activeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/50 ring-1 ring-sky-400/30',
    },
    {
      id: 'smap',
      label: ae?.tile_url ? 'AlphaEarth' : 'Eau Sol',
      sub: ae?.tile_url ? 'GEE 64D' : 'NASA SMAP',
      icon: Droplets,
      activeClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50 ring-1 ring-cyan-400/30',
    },
    {
      id: 'ndvi',
      label: 'Végétation',
      sub: 'MODIS NDVI',
      icon: Leaf,
      activeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50 ring-1 ring-emerald-400/30',
    },
    {
      id: 'lst',
      label: 'Chaleur',
      sub: 'MODIS LST',
      icon: Flame,
      activeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/50 ring-1 ring-amber-400/30',
    },
    {
      id: 'none',
      label: 'Carte Pure',
      sub: 'Sans couche',
      icon: EyeOff,
      activeClass: 'bg-white/15 text-white border-white/30',
    },
  ];

  return (
    <section aria-labelledby="sat-studio-heading" className="space-y-3.5">
      {/* Live Map Layer Controller */}
      <div className="spatial-card rounded-2xl p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="sat-studio-heading" className="text-xs font-bold text-white flex items-center gap-1.5">
            <MorphIcon icon={Layers} size={14} className="text-sky-400" reducedMotion="user" />
            <span>Couche Active sur la Carte</span>
          </h2>
          {spectralLoading && (
            <span className="text-[10px] font-mono text-sky-300 flex items-center gap-1">
              <MorphIcon icon={Loader2} size={12} className="animate-spin" reducedMotion="user" />
              Calcul S2...
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Sélecteur de couche satellitaire">
          {layerButtons.map((btn) => {
            const isActive = overlayMode === btn.id;
            const disabled = !data && btn.id !== 'spectral' && btn.id !== 'none';
            return (
              <button
                key={btn.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (btn.id === 'spectral' && !spectralTile) {
                    onApplySpectralIndex(activeSpectralIndex);
                  } else {
                    onChangeOverlayMode(btn.id);
                  }
                }}
                className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 disabled:opacity-35 disabled:cursor-not-allowed ${
                  isActive
                    ? btn.activeClass
                    : 'bg-white/[0.025] border-white/[0.07] text-slate-300 hover:bg-white/[0.06] hover:border-white/15'
                } ${btn.id === 'none' ? 'col-span-2 py-2 justify-center' : ''}`}
              >
                <MorphIcon icon={btn.icon} size={15} strokeWidth={2} reducedMotion="user" className="shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight truncate">{btn.label}</div>
                  {btn.id !== 'none' && <div className="text-[10px] opacity-70 truncate">{btn.sub}</div>}
                </div>
              </button>
            );
          })}
        </div>

        {/* Opacity Slider */}
        {overlayMode !== 'none' && (
          <div className="pt-1 flex items-center gap-3 text-xs text-slate-300">
            <MorphIcon icon={Sliders} size={13} className="text-sky-400 shrink-0" reducedMotion="user" />
            <label htmlFor="map-opacity-slider" className="text-[11px] text-slate-400 shrink-0">
              Opacité
            </label>
            <input
              id="map-opacity-slider"
              name="map_opacity"
              type="range"
              min="0.1"
              max="1"
              step="0.05"
              value={opacity}
              onChange={(e) => onChangeOpacity(parseFloat(e.target.value))}
              className="flex-1"
            />
            <span className="font-mono text-[11px] text-white w-9 text-right">
              {Math.round(opacity * 100)}%
            </span>
          </div>
        )}
      </div>

      {/* Live Sentinel-2 Spectral Index Studio */}
      <div className="spatial-card rounded-2xl p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
            <MorphIcon icon={Satellite} size={14} className="text-emerald-400" reducedMotion="user" />
            <span>Indices Spectraux Sentinel-2</span>
          </h3>
          <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-400/25">
            {activeSpectralIndex}
          </span>
        </div>

        {/* 8 Quick Apply Spectral Chips */}
        <div className="grid grid-cols-4 gap-1.5">
          {QUICK_INDICES.map((code) => {
            const selected = activeSpectralIndex === code && overlayMode === 'spectral';
            return (
              <button
                key={code}
                type="button"
                disabled={spectralLoading}
                onClick={() => onApplySpectralIndex(code)}
                className={`h-8 rounded-lg font-mono text-[11px] font-semibold border transition-all disabled:opacity-50 ${
                  selected
                    ? 'bg-sky-400 text-slate-950 border-sky-300 shadow-sm'
                    : 'bg-white/[0.03] text-slate-300 border-white/[0.08] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {code}
              </button>
            );
          })}
        </div>

        {/* Full 32 Water Indices Select */}
        {waterIndices.length > 0 && (
          <select
            id="water-index-select"
            name="water_index"
            aria-label="Choisir un indice spectral d'eau"
            value={activeSpectralIndex}
            onChange={(e) => onApplySpectralIndex(e.target.value)}
            className="w-full py-2 px-3 rounded-xl bg-[#070b15] border border-white/10 text-xs text-slate-200 leading-tight focus:border-sky-400"
          >
            {waterIndices.map((idx) => (
              <option key={idx.short_name} value={idx.short_name}>
                {idx.short_name} — {idx.long_name}
              </option>
            ))}
          </select>
        )}

        {spectralError && (
          <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
            {spectralError}
          </p>
        )}

        {/* Active Sentinel-2 Scene Details */}
        {spectralTile && (
          <div className="rounded-xl bg-[#060a14] border border-white/[0.07] p-3 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Expression Sentinel-2</span>
              <span className="font-mono text-emerald-300 font-medium">{spectralTile.s2_expression}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Scène capturée</span>
              <span className="font-mono text-slate-200">
                {spectralTile.scene_date} · {spectralTile.cloud_cover_pct}% nuages
              </span>
            </div>
            <p className="text-[10px] text-slate-500 font-mono truncate">{spectralTile.source}</p>
          </div>
        )}
      </div>

      {/* Native <details> Disclosure for Researcher GEE Script (content-first-noise-reduction) */}
      {ae && (
        <details className="spatial-card rounded-2xl overflow-hidden group">
          <summary className="px-3.5 py-3 text-xs font-medium text-slate-300 hover:text-white cursor-pointer flex items-center justify-between select-none list-none">
            <span className="flex items-center gap-2">
              <MorphIcon icon={Code2} size={14} className="text-sky-400" reducedMotion="user" />
              <span>Script GEE AlphaEarth 64D</span>
            </span>
            <span className="text-[10px] font-mono text-slate-500 group-open:hidden">Afficher</span>
            <span className="text-[10px] font-mono text-sky-400 hidden group-open:inline">Masquer</span>
          </summary>
          <div className="px-3.5 pb-3.5 pt-2 border-t border-white/[0.06] space-y-2 bg-[#060a14]">
            <button
              type="button"
              onClick={handleCopy}
              className="h-8 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-slate-200 text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <MorphIcon icon={copied ? Check : Copy} size={13} className={copied ? 'text-emerald-400' : ''} reducedMotion="user" />
              <span>{copied ? 'Copié dans le presse-papiers' : 'Copier le script'}</span>
            </button>
            <pre className="text-[10.5px] font-mono text-emerald-200/90 overflow-x-auto leading-relaxed scroller pb-1">
              <code>{ae.gee_editor_script}</code>
            </pre>
          </div>
        </details>
      )}
    </section>
  );
});
