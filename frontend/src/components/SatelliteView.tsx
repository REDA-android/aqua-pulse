import React, { useEffect, useMemo, useState } from 'react';
import { Button, SegmentedControl, Select, Slider, Spinner } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  Layers,
  Check,
  Satellite,
  Sliders,
  Droplets,
  Leaf,
  Flame,
  EyeOff,
  Loader2,
  Sparkles,
  Columns2,
  ArrowLeftRight,
  Thermometer,
  ChevronDown,
} from 'lucide';
import { fetchSpectralIndices } from '../services/api';
import {
  AlphaEarthLiveResult,
  AnalysisResponse,
  GeeCloudState,
  GeeExecutionResult,
  LiveSpectralTile,
  MapOverlayMode,
  SoilMoistureHeatmapData,
  SoilMoistureParam,
  SpectralIndexItem,
} from '../types';
import type { SpectralScope } from '../utils/spectralAdvisor';
import { SOIL_HEATMAP_GRADIENT } from '../utils/soilHeatmap';
import { DynamicSpectralLegend } from './DynamicSpectralLegend';
import { AlphaEarthCard, type AlphaEarthRequestOptions } from './AlphaEarthCard';
import { SpotlightCard } from './ui/SpotlightCard';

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
  spectralScope: SpectralScope;
  onChangeSpectralScope: (scope: SpectralScope) => void;
  hasSelectedCoords: boolean;
  soilHeatmap: SoilMoistureHeatmapData | null;
  soilHeatmapLoading: boolean;
  soilHeatmapError: string | null;
  soilHeatmapParam: SoilMoistureParam;
  onChangeSoilHeatmapParam: (param: SoilMoistureParam) => void;
  compareMode: boolean;
  onToggleCompareMode: (enabled: boolean) => void;
  compareRightIndex: string;
  compareRightTile: LiveSpectralTile | null;
  compareRightLoading: boolean;
  compareRightError: string | null;
  onApplyCompareRightIndex: (shortName: string) => void;
  onSwapCompareIndices: () => void;
  geeExecution: GeeExecutionResult | null;
  geeLoading: boolean;
  geeError: string | null;
  geeCloud?: GeeCloudState;
  onExecuteGeeScript: (script: string) => void;
  selectedCoords?: { lat: number; lon: number; name?: string } | null;
  alphaEarthResult?: AlphaEarthLiveResult | null;
  alphaEarthLoading?: boolean;
  alphaEarthError?: string | null;
  onUpdateGeeProjectId?: (projectId: string) => void;
  onConnectGeeOAuth?: (projectId: string) => Promise<void>;
  onDisconnectGeeOAuth?: () => void;
  onRunAlphaEarth?: (opts: AlphaEarthRequestOptions) => Promise<void>;
  mapCenter: { lat: number; lon: number };
  isPhone?: boolean;
}

const QUICK_INDICES = ['NDVI', 'NDWI', 'MNDWI', 'NDMI', 'NBR', 'BSI', 'NDBI', 'EVI'];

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
  spectralScope,
  onChangeSpectralScope,
  hasSelectedCoords,
  soilHeatmap,
  soilHeatmapLoading,
  soilHeatmapError,
  soilHeatmapParam,
  onChangeSoilHeatmapParam,
  compareMode,
  onToggleCompareMode,
  compareRightIndex,
  compareRightTile,
  compareRightLoading,
  compareRightError,
  onApplyCompareRightIndex,
  onSwapCompareIndices,
  geeCloud,
  selectedCoords = null,
  alphaEarthResult = null,
  alphaEarthLoading = false,
  alphaEarthError = null,
  onUpdateGeeProjectId,
  onConnectGeeOAuth,
  onDisconnectGeeOAuth,
  onRunAlphaEarth,
  mapCenter,
  isPhone = false,
}) => {
  const [waterIndices, setWaterIndices] = useState<SpectralIndexItem[]>([]);
  const [compareSlot, setCompareSlot] = useState<'left' | 'right'>('right');

  useEffect(() => {
    fetchSpectralIndices({ domain: 'all', limit: 400, computable: true })
      .then((res) => setWaterIndices(res.items.filter((i) => i.s2_computable !== false)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (compareMode) {
      setCompareSlot('right');
    }
  }, [compareMode]);

  const ae = data?.alphaearth_gee;

  const targetIndexValue = compareMode && compareSlot === 'right' ? compareRightIndex : activeSpectralIndex;
  const anySpectralLoading = spectralLoading || compareRightLoading;

  const waterSelectItems = useMemo(() => {
    const base = waterIndices.map((idx) => ({
      value: idx.short_name,
      label: `${idx.short_name} — ${idx.long_name}`,
    }));
    if (waterIndices.length > 0 && !waterIndices.some((idx) => idx.short_name === targetIndexValue)) {
      return [{ value: targetIndexValue, label: `${targetIndexValue} — Indice spectral actif` }, ...base];
    }
    return base;
  }, [waterIndices, targetIndexValue]);

  const scopeItems = useMemo(
    () => [
      { value: 'map', label: 'Carte complète' },
      { value: 'zone', label: 'Zone sélectionnée' },
    ],
    []
  );

  const soilDepthItems = useMemo(
    () => [
      { value: 'GWETTOP', label: 'Surface · GWETTOP' },
      { value: 'GWETROOT', label: 'Racinaire · GWETROOT' },
    ],
    []
  );

  const handlePickIndex = (code: string) => {
    if (compareMode && compareSlot === 'right') {
      onApplyCompareRightIndex(code);
    } else {
      onApplySpectralIndex(code);
    }
  };

  const activeSensorTag =
    spectralTile?.sensor === 'sentinel-1-rtc'
      ? 'S1 SAR'
      : spectralTile?.sensor === 'landsat-c2-l2'
      ? 'Landsat'
      : 'S2';
  const activeSensorSub =
    spectralTile?.sensor === 'sentinel-1-rtc'
      ? 'Sentinel-1 SAR 10m'
      : spectralTile?.sensor === 'landsat-c2-l2'
      ? 'Landsat 8/9 TIR 30m'
      : 'Sentinel-2 10m';

  const layerButtons: { id: MapOverlayMode; label: string; sub: string; icon: any; activeClass: string }[] = [
    {
      id: 'spectral',
      label: compareMode ? `${activeSpectralIndex} / ${compareRightIndex}` : `${activeSpectralIndex} ${activeSensorTag}`,
      sub: compareMode ? 'Comparaison Split' : activeSensorSub,
      icon: Sparkles,
      activeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/50 ring-1 ring-sky-400/30',
    },
    {
      id: 'soil_heatmap',
      label: 'Thermique Sol',
      sub: 'NASA POWER',
      icon: Thermometer,
      activeClass: 'bg-teal-500/20 text-teal-200 border-teal-400/50 ring-1 ring-teal-400/30',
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
    <section aria-labelledby="sat-studio-heading" className="space-y-phi-3">
      {/* Live Map Layer Controller */}
      <SpotlightCard tone="sky" interactive={!isPhone} className="rounded-2xl p-phi-3">
        <div className="space-y-phi-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="sat-studio-heading" className="text-xs font-bold text-white flex items-center gap-1.5 min-w-0">
            <MorphIcon
              icon={overlayMode === 'none' ? EyeOff : Layers}
              size={14}
              spring="snappy"
              className="text-sky-400 shrink-0"
              reducedMotion="user"
            />
            <span className="truncate">Couche Active sur la Carte</span>
          </h2>
          {anySpectralLoading ? (
            <span className="text-[10px] font-mono text-sky-300 flex items-center gap-1.5 shrink-0">
              <Spinner size="sm" className="text-sky-400" />
              Calcul...
            </span>
          ) : isPhone ? (
            <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-[10px] font-mono text-sky-300 shrink-0">
              {layerButtons.find((b) => b.id === overlayMode)?.label || 'Aucune'}
            </span>
          ) : null}
        </div>

        {isPhone ? (
          <div
            className="flex flex-nowrap gap-2 overflow-x-auto no-scrollbar pb-0.5 pr-6 aq-scroll-fade-x"
            role="group"
            aria-label="Sélecteur de couche satellitaire"
            data-testid="mobile-sat-layers-row"
          >
            {layerButtons.map((btn) => {
              const isActive = overlayMode === btn.id;
              const disabled =
                !data && btn.id !== 'spectral' && btn.id !== 'soil_heatmap' && btn.id !== 'none';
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
                  className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-left phi-transition flex items-center gap-2 shrink-0 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    isActive
                      ? btn.activeClass
                      : 'bg-white/[0.03] border-white/[0.09] text-slate-300 active:bg-white/[0.08]'
                  }`}
                >
                  <MorphIcon icon={btn.icon} size={14} strokeWidth={2} reducedMotion="user" className="shrink-0" />
                  <div className="leading-tight">
                    <div className="text-[11.5px] font-semibold">{btn.label}</div>
                    <div className="text-[9.5px] opacity-70">{btn.sub}</div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Sélecteur de couche satellitaire">
            {layerButtons.map((btn) => {
              const isActive = overlayMode === btn.id;
              const disabled = !data && btn.id !== 'spectral' && btn.id !== 'soil_heatmap' && btn.id !== 'none';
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
                  className={`p-2.5 rounded-xl border text-left phi-transition flex items-center gap-2.5 disabled:opacity-35 disabled:cursor-not-allowed ${
                    isActive
                      ? btn.activeClass
                      : 'bg-white/[0.03] border-white/[0.09] text-slate-300 hover:bg-white/[0.08] hover:border-white/20'
                  }`}
                >
                  <MorphIcon icon={btn.icon} size={15} strokeWidth={2} reducedMotion="user" className="shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold leading-tight truncate">{btn.label}</div>
                    <div className="text-[10px] opacity-70 truncate">{btn.sub}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {!data && (
          <p className="text-[11px] text-slate-400 leading-snug">
            Sélectionnez un point sur la carte pour débloquer <span className="text-slate-300">Eau Sol</span>, <span className="text-slate-300">Végétation</span> et <span className="text-slate-300">Chaleur</span>.
          </p>
        )}

        {/* Dedicated NASA POWER Soil Moisture Heatmap Controls */}
        {overlayMode === 'soil_heatmap' && (
          <div
            aria-label="Paramètres de la carte thermique NASA POWER"
            className="rounded-xl bg-[#060a14]/80 border border-teal-400/25 p-3 space-y-2.5 phi-enter-up"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-teal-200 flex items-center gap-1.5">
                <MorphIcon icon={Thermometer} size={13} className="text-teal-400 shrink-0" reducedMotion="user" />
                <span>Soil Moisture Heatmap · NASA POWER</span>
              </span>
              {soilHeatmapLoading && (
                <MorphIcon icon={Loader2} size={12} className="animate-spin text-teal-300 shrink-0" reducedMotion="user" />
              )}
            </div>

            <div className="aq-cqi-host">
              <SegmentedControl
                size="sm"
                className="aq-seg-full"
                items={soilDepthItems}
                value={soilHeatmapParam}
                onValueChange={(val) => onChangeSoilHeatmapParam(val as SoilMoistureParam)}
                aria-label="Profondeur NASA POWER"
              />
            </div>

            {soilHeatmapError && (
              <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-1.5">
                {soilHeatmapError}
              </p>
            )}

            {soilHeatmap && (
              <div className="space-y-1.5 text-[10.5px]">
                <div
                  className="h-2 w-full rounded-full ring-1 ring-white/20"
                  style={{ background: SOIL_HEATMAP_GRADIENT }}
                />
                <div className="flex items-center justify-between font-mono text-slate-300 tabular-nums">
                  <span>Min {soilHeatmap.stats.min !== null ? `${Math.round(soilHeatmap.stats.min * 100)}%` : '—'}</span>
                  <span className="text-teal-200 font-semibold">
                    Moy {soilHeatmap.stats.mean !== null ? `${Math.round(soilHeatmap.stats.mean * 100)}%` : '—'}
                  </span>
                  <span>Max {soilHeatmap.stats.max !== null ? `${Math.round(soilHeatmap.stats.max * 100)}%` : '—'}</span>
                </div>
                <p className="text-[10px] font-mono text-slate-400 flex items-center justify-between">
                  <span>{soilHeatmap.point_count} cellules grille</span>
                  <span>{soilHeatmap.date}</span>
                </p>
              </div>
            )}
          </div>
        )}

        {/* Opacity Slider (Glisse Liquid Glass Slider) */}
        {overlayMode !== 'none' && (
          <div className="pt-1 flex items-center gap-3 text-xs text-slate-300">
            <MorphIcon icon={Sliders} size={13} className="text-sky-400 shrink-0" reducedMotion="user" />
            <label htmlFor="map-opacity-slider" className="text-[11px] text-slate-300 shrink-0">
              Opacité
            </label>
            <Slider
              id="map-opacity-slider"
              name="map_opacity"
              min={0.1}
              max={1}
              step={0.05}
              value={opacity}
              onValueChange={onChangeOpacity}
              aria-label="Opacité de la couche satellite"
              className="aq-glisse-slider"
            />
            <span className="font-mono text-[11px] text-white w-9 text-right tabular-nums shrink-0">
              {Math.round(opacity * 100)}%
            </span>
          </div>
        )}
        </div>
      </SpotlightCard>

      {/* Live Sentinel-2 Spectral Index Studio + Side-by-Side Compare Mode */}
      <SpotlightCard tone="emerald" interactive={!isPhone} className="rounded-2xl p-3.5">
        <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-white flex items-center gap-1.5 min-w-0">
            <MorphIcon
              icon={compareMode ? Columns2 : Satellite}
              size={14}
              spring="smooth"
              className="text-emerald-400 shrink-0"
              reducedMotion="user"
            />
            <span className="truncate">Indices Spectraux Multi-Capteurs</span>
          </h3>
          <Button
            type="button"
            size="sm"
            variant={compareMode ? 'filled' : 'glass'}
            tint={compareMode ? '#0284c7' : undefined}
            onClick={() => onToggleCompareMode(!compareMode)}
            aria-pressed={compareMode}
            aria-label={compareMode ? 'Désactiver le mode Comparaison Split' : 'Activer le mode Comparaison Split'}
            icon={
              <MorphIcon
                icon={compareMode ? Check : Columns2}
                size={13}
                spring="snappy"
                reducedMotion="user"
              />
            }
            className="aq-glisse-btn shrink-0"
          >
            {compareMode ? 'Comparer · Actif' : 'Comparer'}
          </Button>
        </div>

        {/* Split-Screen Side-by-Side Slot Selector */}
        {compareMode && (
          <div className="rounded-xl bg-[#060a14]/75 border border-white/[0.1] p-2.5 space-y-2 phi-enter-up">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCompareSlot('left')}
                aria-pressed={compareSlot === 'left'}
                aria-label={`Sélectionner l'indice de gauche : ${activeSpectralIndex}`}
                className={`p-2 rounded-lg border text-left phi-transition min-w-0 ${
                  compareSlot === 'left'
                    ? 'bg-sky-400/18 border-sky-400/55 text-white ring-1 ring-sky-400/25'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                <div className="text-[10px] text-sky-300/90 font-medium truncate">Gauche · A</div>
                <div className="font-mono text-xs font-bold text-white flex items-center justify-between gap-1 mt-0.5">
                  <span className="truncate">{activeSpectralIndex}</span>
                  {spectralLoading && (
                    <MorphIcon icon={Loader2} size={11} className="animate-spin text-sky-300 shrink-0" reducedMotion="user" />
                  )}
                </div>
              </button>

              <Button
                type="button"
                size="sm"
                variant="glass"
                onClick={onSwapCompareIndices}
                disabled={anySpectralLoading}
                title="Inverser gauche et droite"
                aria-label="Inverser les indices gauche et droite"
                icon={<MorphIcon icon={ArrowLeftRight} size={13} reducedMotion="user" />}
                className="shrink-0"
              />

              <button
                type="button"
                onClick={() => setCompareSlot('right')}
                aria-pressed={compareSlot === 'right'}
                aria-label={`Sélectionner l'indice de droite : ${compareRightIndex}`}
                className={`p-2 rounded-lg border text-left phi-transition min-w-0 ${
                  compareSlot === 'right'
                    ? 'bg-emerald-400/18 border-emerald-400/55 text-white ring-1 ring-emerald-400/25'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                <div className="text-[10px] text-emerald-300/90 font-medium truncate">Droite · B</div>
                <div className="font-mono text-xs font-bold text-white flex items-center justify-between gap-1 mt-0.5">
                  <span className="truncate">{compareRightIndex}</span>
                  {compareRightLoading && (
                    <MorphIcon icon={Loader2} size={11} className="animate-spin text-emerald-300 shrink-0" reducedMotion="user" />
                  )}
                </div>
              </button>
            </div>

            <p className="text-[11px] text-slate-400 leading-snug">
              Choisissez un indice ci-dessous pour <strong className="text-slate-200 font-semibold">{compareSlot === 'left' ? 'Gauche (A)' : 'Droite (B)'}</strong> puis glissez le curseur sur la carte.
            </p>
          </div>
        )}

        {/* Scope Selector: Glisse SegmentedControl */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-300 font-medium">Périmètre d&apos;application</span>
            <span className="text-[10px] font-mono text-slate-400">
              {spectralScope === 'zone'
                ? hasSelectedCoords
                  ? 'Zone ciblée'
                  : 'Centre carte'
                : 'Scène complète'}
            </span>
          </div>
          <div className="aq-cqi-host">
            <SegmentedControl
              size="sm"
              className="aq-seg-full"
              items={scopeItems}
              value={spectralScope}
              onValueChange={(val) => onChangeSpectralScope(val as SpectralScope)}
              aria-label="Périmètre d'application de l'indice spectral"
            />
          </div>
        </div>

        {/* 8 Quick Apply Spectral Chips (single horizontal scroll row on mobile; 4-col grid on desktop) */}
        <div
          className={
            isPhone
              ? 'flex flex-nowrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5 pr-6 aq-scroll-fade-x'
              : 'grid grid-cols-4 gap-1.5'
          }
          data-testid={isPhone ? 'mobile-sat-quick-indices' : undefined}
        >
          {QUICK_INDICES.map((code) => {
            const isLeft = activeSpectralIndex === code && overlayMode === 'spectral';
            const isRight = compareMode && compareRightIndex === code && overlayMode === 'spectral';
            const isTargetSelected = targetIndexValue === code && overlayMode === 'spectral';
            const chipClass = isTargetSelected
              ? compareMode && compareSlot === 'right'
                ? 'bg-emerald-400 text-slate-950 border-emerald-300 shadow-sm'
                : 'bg-sky-400 text-slate-950 border-sky-300 shadow-sm'
              : isLeft
              ? 'bg-sky-400/20 text-sky-200 border-sky-400/45'
              : isRight
              ? 'bg-emerald-400/20 text-emerald-200 border-emerald-400/45'
              : 'bg-white/[0.03] text-slate-300 border-white/[0.09] hover:bg-white/[0.09] hover:text-white';

            return (
              <button
                key={code}
                type="button"
                onClick={() => handlePickIndex(code)}
                className={`${
                  isPhone ? 'min-h-[38px] px-3 shrink-0 whitespace-nowrap' : 'h-8'
                } rounded-lg font-mono text-[11px] font-semibold border phi-transition ${chipClass}`}
              >
                {code}
              </button>
            );
          })}
        </div>

        {/* Full Water + Active Spectral Indices Selector (collapsed under accordion on mobile) */}
        {waterSelectItems.length > 0 &&
          (isPhone ? (
            <details className="rounded-xl bg-[#050811]/70 border border-white/[0.08] overflow-hidden group">
              <summary className="min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer select-none list-none text-xs font-medium text-slate-200">
                <span className="truncate">
                  Autres indices spectraux ({waterSelectItems.length})
                </span>
                <MorphIcon
                  icon={ChevronDown}
                  size={15}
                  className="text-slate-400 shrink-0 phi-transition group-open:rotate-180"
                  reducedMotion="user"
                />
              </summary>
              <div className="px-2.5 pb-2.5 pt-1.5 border-t border-white/[0.06]">
                <Select
                  id="water-index-select"
                  name="water_index"
                  size="md"
                  className="aq-glisse-select"
                  aria-label={
                    compareMode
                      ? `Choisir un indice spectral pour ${compareSlot === 'left' ? 'Gauche (A)' : 'Droite (B)'}`
                      : 'Choisir un indice spectral'
                  }
                  items={waterSelectItems}
                  value={targetIndexValue}
                  onValueChange={handlePickIndex}
                />
              </div>
            </details>
          ) : (
            <Select
              id="water-index-select"
              name="water_index"
              size="md"
              className="aq-glisse-select"
              aria-label={
                compareMode
                  ? `Choisir un indice spectral pour ${compareSlot === 'left' ? 'Gauche (A)' : 'Droite (B)'}`
                  : 'Choisir un indice spectral'
              }
              items={waterSelectItems}
              value={targetIndexValue}
              onValueChange={handlePickIndex}
            />
          ))}

        {(spectralError || compareRightError) && (
          <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
            {spectralError || compareRightError}
          </p>
        )}

        {/* Active Sentinel-2 Scene Details */}
        {compareMode && (spectralTile || compareRightTile) ? (
          <div className="rounded-xl bg-[#060a14]/75 border border-white/[0.08] p-3 space-y-2 text-[11px]">
            {spectralTile && (
              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sky-300 font-semibold">A · {spectralTile.index}</span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    {spectralTile.scene_date} · {spectralTile.cloud_cover_pct}% nuages
                  </span>
                </div>
                <p className="font-mono text-[10px] text-slate-400 truncate">{spectralTile.s2_expression}</p>
              </div>
            )}
            {spectralTile && compareRightTile && <div className="h-px bg-white/[0.07]" />}
            {compareRightTile && (
              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-emerald-300 font-semibold">B · {compareRightTile.index}</span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    {compareRightTile.scene_date} · {compareRightTile.cloud_cover_pct}% nuages
                  </span>
                </div>
                <p className="font-mono text-[10px] text-slate-400 truncate">{compareRightTile.s2_expression}</p>
              </div>
            )}
          </div>
        ) : (
          spectralTile && (
            <div className="rounded-xl bg-[#060a14]/75 border border-white/[0.08] p-3 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">
                  Expression {spectralTile.sensor === 'sentinel-1-rtc' ? 'Sentinel-1 SAR' : spectralTile.sensor === 'landsat-c2-l2' ? 'Landsat TIR' : 'Sentinel-2'}
                </span>
                <span className="font-mono text-emerald-300 font-medium truncate">{spectralTile.s2_expression}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Scène capturée</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {spectralTile.sensor === 'sentinel-1-rtc'
                    ? `${spectralTile.scene_date} · Radar SAR`
                    : `${spectralTile.scene_date} · ${spectralTile.cloud_cover_pct}% nuages`}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 font-mono truncate">{spectralTile.source}</p>
            </div>
          )
        )}
        </div>
      </SpotlightCard>

      {/* Dynamic Spectral Threshold Legend — visible only when spectral mode is active */}
      {overlayMode === 'spectral' && (
        <DynamicSpectralLegend
          activeIndex={activeSpectralIndex}
          spectralTile={spectralTile}
          compareMode={compareMode}
          compareRightIndex={compareRightIndex}
          compareRightTile={compareRightTile}
        />
      )}

      {/* Google DeepMind AlphaEarth Foundations 64D (OAuth GEE Live 10m) */}
      {geeCloud && onUpdateGeeProjectId && onConnectGeeOAuth && onDisconnectGeeOAuth && onRunAlphaEarth && (
        <AlphaEarthCard
          geeCloud={geeCloud}
          mapCenter={mapCenter}
          selectedCoords={selectedCoords}
          alphaEarthResult={alphaEarthResult}
          alphaEarthLoading={alphaEarthLoading}
          alphaEarthError={alphaEarthError}
          onUpdateGeeProjectId={onUpdateGeeProjectId}
          onConnectGeeOAuth={onConnectGeeOAuth}
          onDisconnectGeeOAuth={onDisconnectGeeOAuth}
          onRunAlphaEarth={onRunAlphaEarth}
        />
      )}

    </section>
  );
});
