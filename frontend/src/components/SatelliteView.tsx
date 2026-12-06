import React, { useEffect, useMemo, useState } from 'react';
import { Button, SegmentedControl, Select, Slider, Spinner } from 'glisse';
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
  Columns2,
  ArrowLeftRight,
  Thermometer,
  Play,
  RotateCcw,
  ChevronDown,
} from 'lucide';
import { fetchSpectralIndices } from '../services/api';
import {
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
  mapCenter: { lat: number; lon: number };
  isPhone?: boolean;
}

const QUICK_INDICES = ['NDVI', 'NDWI', 'MNDWI', 'NDMI', 'NBR', 'BSI', 'NDBI', 'EVI'];

function buildDefaultGeeScript(lat: number, lon: number): string {
  return `// TERRA-PULSE Engine — Sentinel-2 L2A Surface Reflectance (10m RGB)
var point = ee.Geometry.Point([${lon.toFixed(5)}, ${lat.toFixed(5)}]);
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(point)
  .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 20));
Map.centerObject(point, 11);
Map.addLayer(s2.median().select(['B4', 'B3', 'B2']), {min: 0, max: 3000}, 'Sentinel-2 L2A RGB 10m');
`;
}

function buildGeePresetScript(
  preset:
    | 's2_rgb'
    | 's2_ndwi'
    | 'mask_reduce'
    | 'alphaearth_64d'
    | 'random_forest'
    | 'era5_land'
    | 'landsat_rgb'
    | 'dem_30m',
  lat: number,
  lon: number
): string {
  const pt = `var point = ee.Geometry.Point([${lon.toFixed(5)}, ${lat.toFixed(5)}]);`;
  if (preset === 's2_rgb') return buildDefaultGeeScript(lat, lon);
  if (preset === 's2_ndwi') {
    return `// Sentinel-2 L2A · NDWI explicite (B3 - B8) / (B3 + B8)
${pt}
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filterBounds(point);
var ndwi = s2.median().normalizedDifference(['B3', 'B8']);
Map.centerObject(point, 11);
Map.addLayer(ndwi, {min: -0.45, max: 0.45, palette: ['#7c2d12', '#f8fafc', '#0284c7', '#0c4a6e']}, 'Sentinel-2 NDWI 10m');`;
  }
  if (preset === 'mask_reduce') {
    return `// GEE Cloud Natif · Masque nuages SCL + Réducteur statistique local
${pt}
var region = point.buffer(5000);
function maskS2(img) {
  var scl = img.select('SCL');
  var clean = scl.neq(3).and(scl.neq(8)).and(scl.neq(9)).and(scl.neq(10));
  return img.updateMask(clean).divide(10000);
}
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(region)
  .filterDate('2025-01-01', '2026-12-31')
  .map(maskS2)
  .median();
var ndvi = s2.normalizedDifference(['B8', 'B4']).rename('NDVI');
var stats = ndvi.reduceRegion({reducer: ee.Reducer.mean(), geometry: region, scale: 30, bestEffort: true});
print('NDVI moyen (5 km)', stats.get('NDVI'));
Map.centerObject(point, 11);
Map.addLayer(ndvi, {min: -0.1, max: 0.8, palette: ['#7c2d12', '#fef08a', '#22c55e', '#064e3b']}, 'S2 Masqué + ReduceRegion');`;
  }
  if (preset === 'alphaearth_64d') {
    return `// GEE Cloud Natif · Google DeepMind AlphaEarth Foundations 64D
${pt}
var emb = ee.ImageCollection('GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL')
  .filterBounds(point)
  .sort('system:time_start', false)
  .first();
var vec = emb.reduceRegion({reducer: ee.Reducer.first(), geometry: point, scale: 10, bestEffort: true});
print('Dimensions AlphaEarth', emb.bandNames().size());
print('A00..A03', ee.Dictionary(vec).select(['A00', 'A01', 'A02', 'A03']));
Map.centerObject(point, 11);
Map.addLayer(emb, {bands: ['A01', 'A16', 'A09'], min: -0.3, max: 0.3}, 'AlphaEarth 64D (A01/A16/A09)');`;
  }
  if (preset === 'random_forest') {
    return `// GEE Cloud Natif · Classification Random Forest (Eau / Végétation / Sol)
${pt}
var region = point.buffer(12000);
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(region)
  .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 15))
  .median()
  .select(['B2', 'B3', 'B4', 'B8', 'B11']);
var ndwi = s2.normalizedDifference(['B3', 'B8']);
var ndvi = s2.normalizedDifference(['B8', 'B4']);
var pseudoLabel = ee.Image(0).where(ndvi.gt(0.32), 1).where(ndwi.gt(0.05), 2).rename('cls');
var samples = s2.addBands(pseudoLabel).stratifiedSample({
  numPoints: 60, classBand: 'cls', region: region, scale: 30, geometries: false
});
var rf = ee.Classifier.smileRandomForest(20).train({
  features: samples, classProperty: 'cls', inputProperties: ['B2', 'B3', 'B4', 'B8', 'B11']
});
var classified = s2.classify(rf);
print('Arbres RF entraînés', 20);
Map.centerObject(point, 11);
Map.addLayer(classified, {min: 0, max: 2, palette: ['#d97706', '#16a34a', '#0284c7']}, 'Random Forest (Sol/Vég/Eau)');`;
  }
  if (preset === 'era5_land') {
    return `// GEE Cloud Natif · ECMWF ERA5-Land Température 2m (°C)
${pt}
var era5 = ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR')
  .sort('system:time_start', false)
  .limit(30)
  .select('temperature_2m')
  .mean()
  .subtract(273.15);
var localT = era5.reduceRegion({reducer: ee.Reducer.first(), geometry: point, scale: 11132});
print('Température 30j (°C)', localT.get('temperature_2m'));
Map.centerObject(point, 7);
Map.addLayer(era5, {min: 0, max: 40, palette: ['#1d4ed8', '#38bdf8', '#fde047', '#f97316', '#b91c1c']}, 'ERA5-Land Température 2m (°C)');`;
  }
  if (preset === 'landsat_rgb') {
    return `// USGS Landsat 9 C2 L2 · Surface Reflectance RGB (30m)
${pt}
var l9 = ee.ImageCollection('LANDSAT/LC09/C02/T1_L2').filterBounds(point);
Map.centerObject(point, 10);
Map.addLayer(l9.median().select(['SR_B4', 'SR_B3', 'SR_B2']), {min: 7000, max: 22000}, 'Landsat 9 RGB 30m');`;
  }
  return `// Copernicus DEM GLO-30 · Relief 30m
${pt}
var dem = ee.ImageCollection('COPERNICUS/DEM/GLO30').select('DEM');
Map.centerObject(point, 10);
Map.addLayer(dem.mosaic(), {min: -50, max: 2500, palette: ['#0f172a', '#22c55e', '#f59e0b', '#ffffff']}, 'Copernicus DEM GLO-30');`;
}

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
  geeExecution,
  geeLoading,
  geeError,
  geeCloud,
  onExecuteGeeScript,
  mapCenter,
  isPhone = false,
}) => {
  const [waterIndices, setWaterIndices] = useState<SpectralIndexItem[]>([]);
  const [copied, setCopied] = useState(false);
  const [compareSlot, setCompareSlot] = useState<'left' | 'right'>('right');
  const [geeScriptText, setGeeScriptText] = useState<string>(() =>
    buildDefaultGeeScript(mapCenter.lat, mapCenter.lon)
  );
  const [geeScriptDirty, setGeeScriptDirty] = useState(false);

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

  useEffect(() => {
    if (geeScriptDirty) return;
    setGeeScriptText(buildDefaultGeeScript(mapCenter.lat, mapCenter.lon));
  }, [mapCenter.lat, mapCenter.lon, geeScriptDirty]);

  const handleCopy = () => {
    navigator.clipboard.writeText(geeScriptText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleResetGeeTemplate = () => {
    setGeeScriptText(buildDefaultGeeScript(mapCenter.lat, mapCenter.lon));
    setGeeScriptDirty(false);
  };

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
      <div className="spatial-card rounded-2xl p-phi-3 space-y-phi-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="sat-studio-heading" className="text-xs font-bold text-white flex items-center gap-1.5 min-w-0">
            <MorphIcon icon={Layers} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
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

      {/* Live Sentinel-2 Spectral Index Studio + Side-by-Side Compare Mode */}
      <div className="spatial-card rounded-2xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-white flex items-center gap-1.5 min-w-0">
            <MorphIcon icon={Satellite} size={14} className="text-emerald-400 shrink-0" reducedMotion="user" />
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
            icon={<MorphIcon icon={Columns2} size={13} reducedMotion="user" />}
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

      {/* Executable Google Earth Engine Script Console */}
      <details open={overlayMode === 'gee'} className="spatial-card rounded-2xl overflow-hidden group">
        <summary className="px-3.5 py-3 text-xs font-medium text-slate-200 hover:text-white cursor-pointer flex items-center justify-between select-none list-none">
          <span className="flex items-center gap-2 min-w-0">
            <MorphIcon icon={Code2} size={14} className="text-emerald-400 shrink-0" reducedMotion="user" />
            <span className="truncate">Script GEE Exécutable</span>
            {geeCloud?.connected ? (
              <span className="px-1.5 py-0.5 rounded bg-emerald-400/20 text-emerald-300 font-mono text-[9.5px] shrink-0">
                GEE Cloud
              </span>
            ) : overlayMode === 'gee' && geeExecution ? (
              <span className="px-1.5 py-0.5 rounded bg-sky-400/20 text-sky-300 font-mono text-[9.5px] shrink-0">
                Open-Cloud
              </span>
            ) : null}
          </span>
          <span className="text-[10px] font-mono text-slate-400 group-open:hidden">Ouvrir</span>
          <span className="text-[10px] font-mono text-sky-400 hidden group-open:inline">Masquer</span>
        </summary>
        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-white/[0.06] space-y-2.5 bg-[#060a14]">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="filled"
              tint="#059669"
              loading={geeLoading}
              disabled={!geeScriptText.trim()}
              onClick={() => onExecuteGeeScript(geeScriptText)}
              aria-label="Exécuter le script GEE directement sur la carte"
              icon={<MorphIcon icon={Play} size={12} strokeWidth={2.4} reducedMotion="user" />}
              className="aq-glisse-btn"
            >
              {geeLoading
                ? 'Exécution...'
                : geeCloud?.connected
                ? 'Exécuter sur GEE Cloud'
                : 'Exécuter sur la carte'}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="glass"
              onClick={handleCopy}
              icon={<MorphIcon icon={copied ? Check : Copy} size={12} className={copied ? 'text-emerald-400' : ''} reducedMotion="user" />}
              className="aq-glisse-btn"
            >
              {copied ? 'Copié' : 'Copier'}
            </Button>

            {geeScriptDirty && (
              <Button
                type="button"
                size="sm"
                variant="glass"
                onClick={handleResetGeeTemplate}
                title="Réinitialiser le script modèle"
                aria-label="Réinitialiser le script GEE modèle"
                icon={<MorphIcon icon={RotateCcw} size={12} reducedMotion="user" />}
                className="aq-glisse-btn"
              >
                Modèle
              </Button>
            )}
          </div>

          <div className="flex flex-wrap gap-1" role="group" aria-label="Modèles de scripts GEE exécutables">
            {(
              [
                { id: 's2_rgb', label: 'S2 RGB', cloudOnly: false },
                { id: 's2_ndwi', label: 'S2 NDWI', cloudOnly: false },
                { id: 'mask_reduce', label: 'Masque + Reduce', cloudOnly: true },
                { id: 'alphaearth_64d', label: 'AlphaEarth 64D', cloudOnly: true },
                { id: 'random_forest', label: 'Random Forest', cloudOnly: true },
                { id: 'era5_land', label: 'ERA5-Land', cloudOnly: true },
                { id: 'landsat_rgb', label: 'Landsat 9', cloudOnly: false },
                { id: 'dem_30m', label: 'DEM 30m', cloudOnly: false },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setGeeScriptText(buildGeePresetScript(preset.id, mapCenter.lat, mapCenter.lon));
                  setGeeScriptDirty(true);
                }}
                title={
                  preset.cloudOnly
                    ? 'Script JavaScript natif Google Earth Engine Cloud'
                    : 'Modèle GEE'
                }
                className={`h-6 px-2 rounded-lg text-[10px] font-mono font-semibold border transition-colors ${
                  preset.cloudOnly
                    ? 'bg-emerald-500/[0.08] text-emerald-200 border-emerald-400/25 hover:bg-emerald-500/20 hover:border-emerald-400/50'
                    : 'bg-white/[0.04] text-slate-300 border-white/[0.08] hover:bg-emerald-500/15 hover:text-emerald-200 hover:border-emerald-400/35'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <textarea
            id="gee-script-editor"
            name="gee_script"
            aria-label="Éditeur de script Google Earth Engine"
            value={geeScriptText}
            onChange={(e) => {
              setGeeScriptText(e.target.value);
              setGeeScriptDirty(true);
            }}
            rows={8}
            spellCheck={false}
            className="w-full rounded-xl bg-[#04070f] border border-white/10 p-2.5 font-mono text-[10.5px] text-emerald-200/95 leading-relaxed focus:border-emerald-400/60 focus:outline-none scroller resize-y"
          />

          {geeError && (
            <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-1.5">
              {geeError}
            </p>
          )}

          {geeExecution && (
            <div className="rounded-xl bg-[#050811] border border-emerald-400/25 p-2.5 space-y-2 text-[10.5px]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-semibold text-emerald-300 truncate">{geeExecution.layer_name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[9px] shrink-0 ${
                      geeExecution.engine_mode === 'gee_cloud'
                        ? 'bg-emerald-400/20 text-emerald-200'
                        : 'bg-sky-400/15 text-sky-300'
                    }`}
                  >
                    {geeExecution.engine_mode === 'gee_cloud' ? 'GEE Cloud v1' : 'Open-Cloud'}
                  </span>
                </div>
                <span className="font-mono text-slate-400 shrink-0">
                  {geeExecution.center.lat.toFixed(2)}°, {geeExecution.center.lon.toFixed(2)}°
                </span>
              </div>
              {geeExecution.metrics.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5">
                  {geeExecution.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-lg bg-white/[0.04] border border-white/[0.06] px-2 py-1"
                    >
                      <div className="text-[9.5px] text-slate-400 truncate">{m.label}</div>
                      <div className="font-mono text-[11px] font-bold text-white truncate">{m.value}</div>
                    </div>
                  ))}
                </div>
              )}
              {geeExecution.console_outputs && geeExecution.console_outputs.length > 0 && (
                <div className="rounded-lg bg-[#03060c] border border-emerald-400/20 p-2 space-y-1">
                  <div className="text-[9.5px] font-mono uppercase tracking-wider text-emerald-300">
                    Console GEE print()
                  </div>
                  <div className="space-y-0.5 font-mono text-[10px] text-slate-200 overflow-x-auto scroller">
                    {geeExecution.console_outputs.map((line, idx) => (
                      <p key={idx} className="break-all">
                        {line}
                      </p>
                    ))}
                  </div>
                </div>
              )}
              <div className="space-y-0.5 font-mono text-[9.5px] text-slate-400">
                {geeExecution.logs.map((line, idx) => (
                  <p key={idx} className="truncate">
                    {line}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      </details>
    </section>
  );
});
