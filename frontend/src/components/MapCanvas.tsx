import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Button, SegmentedControl, Spinner } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import { Compass, Globe, Moon, Map, Layers, ChevronUp, MoveHorizontal, X } from 'lucide';
import { LiquidGlassSurface } from './LiquidGlassSurface';
import { AoiFloatingToolbar } from './AoiFloatingToolbar';
import {
  AnalysisResponse,
  AoiDrawMode,
  AoiPolygon,
  BasemapId,
  BiDateCompareState,
  GeeExecutionResult,
  LiveSpectralTile,
  MapOverlayMode,
  SavedAnalysisDoc,
  SoilMoistureHeatmapData,
  WatchedZoneDoc,
} from '../types';
import { buildAoiPolygonFromRing, buildRectangleAoi } from '../utils/aoiGeometry';
import { fetchAppleMapsToken } from '../services/api';
import { lazyWithRetry } from '../utils/lazyWithRetry';
const GoogleMapsLayer = lazyWithRetry(() =>
  import('./GoogleMapsLayer').then((m) => ({ default: m.GoogleMapsLayer }))
);
const Globe3DLayer = lazyWithRetry(() =>
  import('./Globe3DLayer').then((m) => ({ default: m.Globe3DLayer }))
);
import { DeviceShell, SheetDetent, ViewportMode } from '../utils/viewportLayout';
import {
  computeLeafletSplitPolygons,
  computeSplitPctFromPointer,
  DEFAULT_SPLIT_PCT,
  MAX_SPLIT_PCT,
  MIN_SPLIT_PCT,
  nudgeSplitPct,
} from '../utils/spectralCompare';
import {
  computeLeafletZoneCircleClip,
  SpectralScope,
} from '../utils/spectralAdvisor';
import {
  renderSoilHeatmapToDataUrl,
  SOIL_HEATMAP_GRADIENT,
} from '../utils/soilHeatmap';
import { appendTileLiteParam } from '../utils/networkProfile';

export const BASEMAPS: Record<BasemapId, { label: string; url: string; attribution: string }> = {
  apple4k: {
    label: 'Apple 4K',
    url: '',
    attribution: '© Apple Maps · Satellite 4K Ultra HD',
  },
  sentinel2: {
    label: 'Sentinel-2',
    url: 'https://{s}.tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg',
    attribution: 'EOX Sentinel-2 Cloudless',
  },
  esri: {
    label: 'Esri Sat',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Esri World Imagery',
  },
  dark: {
    label: 'Dark',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Esri Dark Gray Canvas',
  },
  osm: {
    label: 'Topo / OSM',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: 'OpenStreetMap',
  },
  google: {
    label: 'Google Maps',
    url: '',
    attribution: 'Google Maps Platform',
  },
};

const BASEMAP_KEYS = Object.keys(BASEMAPS) as BasemapId[];

interface LegendInfo {
  title: string;
  subtitle: string;
  left: string;
  mid?: string;
  right: string;
  meaning?: string;
  gradient: string;
  zoomAction?: {
    label: string;
    targetZoom: number;
  };
}

const MapLegendCard = React.memo<{
  legend: LegendInfo | null;
  compareRightLegend: LegendInfo | null;
  spectralLoading: boolean;
  registerTilesLoadingSetter?: (setter: (loading: boolean) => void) => void;
  loadingLabel?: string;
  tileWarning?: string | null;
  onZoomToLevel?: (targetZoom: number) => void;
  isPhone?: boolean;
  onPhoneExpandChange?: (expanded: boolean) => void;
}>(({
  legend,
  compareRightLegend,
  spectralLoading,
  registerTilesLoadingSetter,
  loadingLabel,
  tileWarning,
  onZoomToLevel,
  isPhone = false,
  onPhoneExpandChange,
}) => {
  const [tilesLoading, setTilesLoading] = useState(false);
  const [phoneExpanded, setPhoneExpanded] = useState(false);

  useEffect(() => {
    registerTilesLoadingSetter?.(setTilesLoading);
  }, [registerTilesLoadingSetter]);

  useEffect(() => {
    if (!legend && !compareRightLegend) {
      setPhoneExpanded(false);
    }
  }, [legend, compareRightLegend]);

  useEffect(() => {
    onPhoneExpandChange?.(isPhone && phoneExpanded);
  }, [isPhone, phoneExpanded, onPhoneExpandChange]);

  if (!legend && !compareRightLegend && !spectralLoading && !tileWarning) return null;

  const compactLabel = (() => {
    if (!legend) return 'Indice';
    const base = legend.title.split(' · ')[0].replace(/^Gauche\s*/i, '').trim();
    const cleaned = base.replace(/\s*\([^)]*\)\s*$/, '').trim() || legend.title;
    return compareRightLegend ? `${cleaned} / B` : cleaned;
  })();

  // On phones, keep the map unobstructed by default with a single-line Liquid Glass color-ramp trigger
  if (isPhone && !phoneExpanded) {
    return (
      <div className="pointer-events-auto flex items-center gap-1.5 phi-enter-up">
        <LiquidGlassSurface
          cornerRadius={22}
          bezelWidth={16}
          tone="clear"
          interactive
          className="inline-flex"
          contentClassName="p-0"
        >
          <button
            type="button"
            onClick={() => setPhoneExpanded(true)}
            data-testid="mobile-legend-compact-trigger"
            aria-expanded={false}
            aria-label={
              spectralLoading
                ? 'Chargement de la légende spectrale'
                : `Afficher la légende détaillée : ${legend?.title ?? 'Indice'}`
            }
            className="min-h-[44px] px-3 flex items-center gap-2 text-left cursor-pointer active:scale-[0.98] transition-transform"
          >
            {spectralLoading ? (
              <>
                <Spinner size="sm" className="text-sky-400 shrink-0" />
                <span className="text-[11px] font-semibold text-sky-100 whitespace-nowrap">
                  Calcul...
                </span>
              </>
            ) : (
              <>
                <span className="text-[11.5px] font-semibold text-white tracking-tight whitespace-nowrap max-w-[92px] truncate">
                  {compactLabel}
                </span>
                {legend && (
                  <span
                    aria-hidden="true"
                    className="w-14 h-2 rounded-full ring-1 ring-white/30 shrink-0"
                    style={{ background: legend.gradient }}
                  />
                )}
                {tilesLoading ? (
                  <Spinner size="sm" className="text-sky-400 shrink-0" />
                ) : (
                  <MorphIcon
                    icon={ChevronUp}
                    size={13}
                    className="text-slate-300 shrink-0"
                    reducedMotion="user"
                  />
                )}
              </>
            )}
          </button>
        </LiquidGlassSurface>

        {!spectralLoading && legend?.zoomAction && onZoomToLevel && (
          <button
            type="button"
            onClick={() => onZoomToLevel(legend.zoomAction!.targetZoom)}
            aria-label={legend.zoomAction.label}
            className="min-h-[44px] px-2.5 rounded-full bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/45 backdrop-blur-md text-[11px] font-semibold text-sky-100 whitespace-nowrap active:scale-[0.98] transition-transform cursor-pointer"
          >
            Zoomer
          </button>
        )}
      </div>
    );
  }

  return (
    <LiquidGlassSurface
      cornerRadius={20}
      bezelWidth={20}
      tone="regular"
      className={`pointer-events-auto phi-enter-up ${
        isPhone ? 'w-[min(320px,calc(100vw-24px))]' : 'w-[min(296px,calc(100vw-20px))]'
      }`}
      contentClassName="px-phi-3 py-phi-2 space-y-phi-2"
    >
      {spectralLoading ? (
        <div className="flex items-center justify-between gap-2 text-xs text-sky-200 py-0.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Spinner size="sm" className="text-sky-400 shrink-0" />
            <span className="font-medium truncate">
              {loadingLabel || 'Calcul des tuiles Sentinel-2 en direct...'}
            </span>
          </div>
          {isPhone && (
            <button
              type="button"
              onClick={() => setPhoneExpanded(false)}
              aria-label="Réduire la légende"
              className="min-w-[32px] min-h-[32px] -mr-1 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <MorphIcon icon={X} size={14} reducedMotion="user" />
            </button>
          )}
        </div>
      ) : (
        <>
          {legend && (
            <div className="space-y-1.5">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-1.5 text-xs font-semibold text-white">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MorphIcon icon={Layers} size={13} className="text-sky-400 shrink-0" reducedMotion="user" />
                    <span className="truncate">{legend.title}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {tilesLoading && (
                      <Spinner
                        size="sm"
                        className="text-sky-400 shrink-0"
                        title="Chargement des tuiles satellites..."
                      />
                    )}
                    {isPhone && (
                      <button
                        type="button"
                        onClick={() => setPhoneExpanded(false)}
                        data-testid="mobile-legend-collapse-btn"
                        aria-label="Réduire la légende des couleurs"
                        className="min-w-[32px] min-h-[32px] -mr-1 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        <MorphIcon icon={X} size={14} reducedMotion="user" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[10px] font-mono text-slate-300 mt-0.5 truncate">{legend.subtitle}</p>
              </div>
              <div className="space-y-1">
                <div className="h-2 w-full rounded-full ring-1 ring-white/20" style={{ background: legend.gradient }} />
                <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono text-slate-200 tabular-nums">
                  <span className="truncate">{legend.left}</span>
                  {legend.mid && <span className="text-slate-400 truncate text-center">{legend.mid}</span>}
                  <span className="truncate text-right">{legend.right}</span>
                </div>
                {legend.meaning && (
                  <p className="text-[10px] text-sky-200/90 leading-snug">{legend.meaning}</p>
                )}
                {legend.zoomAction && onZoomToLevel && (
                  <button
                    type="button"
                    onClick={() => onZoomToLevel(legend.zoomAction!.targetZoom)}
                    className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 px-2.5 py-1 text-[10.5px] font-semibold text-sky-100 transition-colors cursor-pointer"
                  >
                    <span>{legend.zoomAction.label}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {compareRightLegend && (
            <div className="space-y-1.5 pt-2 border-t border-white/[0.12]">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200 truncate">
                  <MorphIcon icon={Layers} size={13} className="text-emerald-400 shrink-0" reducedMotion="user" />
                  <span className="truncate">{compareRightLegend.title}</span>
                </div>
                <p className="text-[10px] font-mono text-slate-300 mt-0.5 truncate">{compareRightLegend.subtitle}</p>
              </div>
              <div className="space-y-1">
                <div
                  className="h-2 w-full rounded-full ring-1 ring-white/20"
                  style={{ background: compareRightLegend.gradient }}
                />
                <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono text-slate-200 tabular-nums">
                  <span className="truncate">{compareRightLegend.left}</span>
                  {compareRightLegend.mid && (
                    <span className="text-slate-400 truncate text-center">{compareRightLegend.mid}</span>
                  )}
                  <span className="truncate text-right">{compareRightLegend.right}</span>
                </div>
                {compareRightLegend.meaning && (
                  <p className="text-[10px] text-emerald-200/90 leading-snug">{compareRightLegend.meaning}</p>
                )}
              </div>
            </div>
          )}

          {tileWarning && (
            <p className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-400/25 rounded-lg px-2 py-1">
              {tileWarning}
            </p>
          )}
        </>
      )}
    </LiquidGlassSurface>
  );
});

const MapControlsBar = React.memo<{
  basemap: BasemapId;
  viewMode: '2d' | '3d';
  onChangeViewMode: (mode: '2d' | '3d') => void;
  hasSelectedCoords: boolean;
  compactBasemap: boolean;
  onOpenBasemapPicker?: () => void;
  onChangeBasemap: (id: BasemapId) => void;
  onRecenter: () => void;
}>(({ basemap, viewMode, onChangeViewMode, hasSelectedCoords, compactBasemap, onOpenBasemapPicker, onChangeBasemap, onRecenter }) => {
  const [mobileBasemapOpen, setMobileBasemapOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const basemapIcon = basemap === 'dark' ? Moon : basemap === 'osm' ? Map : Globe;

  useEffect(() => {
    if (!mobileBasemapOpen) return;
    const handleOutside = (ev: MouseEvent | TouchEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(ev.target as Node)) {
        setMobileBasemapOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [mobileBasemapOpen]);

  const basemapSegmentItems = useMemo(
    () => BASEMAP_KEYS.map((id) => ({ value: id, label: BASEMAPS[id].label })),
    []
  );

  return (
    <div className="flex items-center gap-1.5 pointer-events-auto">
      {hasSelectedCoords && (
        <Button
          type="button"
          variant="glass"
          size="sm"
          onClick={onRecenter}
          aria-label="Recentrer sur le point sélectionné"
          icon={<MorphIcon icon={Compass} size={14} strokeWidth={2.2} className="text-sky-400" reducedMotion="user" />}
        />
      )}

      {/* 2D / 3D Globe & Terrain Switcher (Glisse Liquid Glass Button) */}
      <Button
        type="button"
        variant={viewMode === '3d' ? 'filled' : 'glass'}
        tint={viewMode === '3d' ? '#0284c7' : undefined}
        size="sm"
        onClick={() => onChangeViewMode(viewMode === '3d' ? '2d' : '3d')}
        aria-pressed={viewMode === '3d'}
        aria-label={viewMode === '3d' ? 'Revenir à la carte 2D' : 'Activer le Globe 3D et le relief DEM'}
        icon={
          <MorphIcon
            icon={viewMode === '3d' ? Map : Globe}
            size={12}
            spring="smooth"
            className={viewMode === '3d' ? 'text-white' : 'text-sky-400'}
            reducedMotion="user"
          />
        }
        className="aq-glisse-btn"
      >
        {viewMode === '3d' ? 'Globe 3D' : '3D'}
      </Button>

      {/* Minimized Basemap Selector: Phone sheet, Tablet popover, or Desktop Glisse SegmentedControl */}
      {compactBasemap ? (
        <div ref={mobileMenuRef} className="relative">
          <Button
            type="button"
            variant="glass"
            size="sm"
            onClick={() => {
              if (onOpenBasemapPicker) {
                onOpenBasemapPicker();
              } else {
                setMobileBasemapOpen((o) => !o);
              }
            }}
            aria-expanded={onOpenBasemapPicker ? undefined : mobileBasemapOpen}
            aria-haspopup={onOpenBasemapPicker ? 'dialog' : 'menu'}
            aria-label="Changer le fond cartographique"
            icon={<MorphIcon icon={basemapIcon} size={12} spring="smooth" className="text-sky-400" reducedMotion="user" />}
            className="aq-glisse-btn"
          >
            <span className="inline-flex items-center gap-1">
              <span>{BASEMAPS[basemap].label}</span>
              <MorphIcon
                icon={ChevronUp}
                size={11}
                spring="snappy"
                className={`text-slate-300 phi-transition ${mobileBasemapOpen ? 'rotate-180' : ''}`}
                reducedMotion="user"
              />
            </span>
          </Button>

          {!onOpenBasemapPicker && (
            <LiquidGlassSurface
              cornerRadius={16}
              bezelWidth={16}
              displacementScale={22}
              aberrationIntensity={1.5}
              tone="elevated"
              role="menu"
              aria-label="Fonds cartographiques disponibles"
              aria-hidden={!mobileBasemapOpen}
              className={`absolute bottom-10 left-0 w-40 shadow-2xl z-30 phi-menu-transition ${
                mobileBasemapOpen
                  ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto visible'
                  : 'opacity-0 scale-95 translate-y-2 pointer-events-none invisible'
              }`}
              contentClassName="p-phi-1 flex flex-col gap-0.5"
            >
              {BASEMAP_KEYS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={basemap === id}
                  tabIndex={mobileBasemapOpen ? 0 : -1}
                  onClick={() => {
                    onChangeBasemap(id);
                    setMobileBasemapOpen(false);
                  }}
                  className={`h-8 px-2 rounded-lg text-left text-[11px] font-medium flex items-center justify-between phi-transition ${
                    basemap === id
                      ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-400/35'
                      : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <span>{BASEMAPS[id].label}</span>
                  {basemap === id && <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />}
                </button>
              ))}
            </LiquidGlassSurface>
          )}
        </div>
      ) : (
        /* Desktop Basemap Switcher — Glisse Liquid Glass SegmentedControl */
        <SegmentedControl
          size="sm"
          className="aq-seg-basemap"
          items={basemapSegmentItems}
          value={basemap}
          onValueChange={(val) => onChangeBasemap(val as BasemapId)}
          aria-label="Fond cartographique"
        />
      )}
    </div>
  );
});

interface Props {
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  analysis: AnalysisResponse | null;
  savedAnalyses: SavedAnalysisDoc[];
  basemap: BasemapId;
  onChangeBasemap: (id: BasemapId) => void;
  viewMode: '2d' | '3d';
  onChangeViewMode: (mode: '2d' | '3d') => void;
  overlayMode: MapOverlayMode;
  opacity: number;
  spectralTile: LiveSpectralTile | null;
  spectralLoading: boolean;
  spectralScope: SpectralScope;
  spectralScopeSeq?: number;
  spectralApplySeq?: number;
  soilHeatmap: SoilMoistureHeatmapData | null;
  soilHeatmapLoading: boolean;
  geeExecution: GeeExecutionResult | null;
  geeLoading: boolean;
  geeExecSeq?: number;
  compareMode: boolean;
  compareLeftIndex: string;
  compareRightIndex: string;
  compareRightTile: LiveSpectralTile | null;
  compareRightLoading: boolean;
  onSelectLocation: (lat: number, lon: number, name?: string) => void;
  onMapCenterChange?: (lat: number, lon: number) => void;
  onMapInteractionChange?: (interacting: boolean) => void;
  dockOpen: boolean;
  deviceShell: DeviceShell;
  viewportMode: ViewportMode;
  sheetDetent: SheetDetent;
  landscapeMapPct: number;
  hideHud?: boolean;
  onOpenBasemapPicker?: () => void;
  aoiDrawMode: AoiDrawMode;
  onChangeAoiDrawMode: (mode: AoiDrawMode) => void;
  activeAoi: AoiPolygon | null;
  onChangeAoi: (aoi: AoiPolygon | null) => void;
  onImportAoiGeoJson: (file: File) => void;
  onOpenAoiPanel: () => void;
  biDateCompare: BiDateCompareState | null;
  onClearBiDateCompare: () => void;
  watchedZones?: WatchedZoneDoc[];
  phoneTerrain3D?: boolean;
  phoneTilt3D?: boolean;
  phoneResetNorthSeq?: number;
  phoneRecenterSeq?: number;
  phoneOverlayBottomPx?: number;
  phonePanDropPx?: number;
  phoneMapInteracting?: boolean;
  lowBandwidth?: boolean;
}

type ZoomTier = 'world' | 'mid' | 'hires8' | 's2';
function zoomToTier(z: number): ZoomTier {
  if (z >= 9) return 's2';
  if (z >= 8) return 'hires8';
  if (z >= 5) return 'mid';
  return 'world';
}

function isLeafletContainerReady(map: L.Map): boolean {
  const container = map.getContainer();
  if (!container || !container.isConnected) return false;
  if (container.offsetWidth <= 0 || container.offsetHeight <= 0) return false;
  const size = map.getSize();
  return Number.isFinite(size.x) && Number.isFinite(size.y) && size.x > 0 && size.y > 0;
}

function moveCameraToPoint(
  map: L.Map,
  lat: number,
  lon: number,
  zoom: number,
  dockOffsetPx: number,
  isLite: boolean,
  duration = 0.42
): void {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(zoom)) return;
  const safeLat = Math.max(-85, Math.min(85, lat));
  const safeLon = Math.max(-180, Math.min(180, lon));
  const safeZoom = Math.max(2, Math.min(18, zoom));

  // When Leaflet container is hidden (e.g. 3D Globe or Google Maps active), size is 0x0.
  // Leaflet flyTo() divides by w0=0 and throws "Invalid LatLng object: (NaN, NaN)".
  if (!isLeafletContainerReady(map)) {
    try {
      map.setView([safeLat, safeLon], safeZoom, { animate: false });
    } catch {
      // Ignore while Leaflet stage is hidden
    }
    return;
  }

  let targetCenter: L.LatLngExpression = [safeLat, safeLon];
  if (dockOffsetPx > 0) {
    try {
      const projected = map.project([safeLat, safeLon], safeZoom);
      const shifted = map.unproject(projected.add([dockOffsetPx, 0]), safeZoom);
      if (Number.isFinite(shifted.lat) && Number.isFinite(shifted.lng)) {
        targetCenter = shifted;
      }
    } catch {
      targetCenter = [safeLat, safeLon];
    }
  }
  try {
    if (isLite) {
      map.setView(targetCenter, safeZoom, { animate: false });
    } else {
      map.flyTo(targetCenter, safeZoom, { duration, easeLinearity: 0.25 });
    }
  } catch {
    map.setView([safeLat, safeLon], safeZoom, { animate: false });
  }
}

export const MapCanvas: React.FC<Props> = React.memo(({
  selectedCoords,
  analysis,
  savedAnalyses,
  basemap,
  onChangeBasemap,
  viewMode,
  onChangeViewMode,
  overlayMode,
  opacity,
  spectralTile,
  spectralLoading,
  spectralScope,
  spectralScopeSeq = 0,
  spectralApplySeq = 0,
  soilHeatmap,
  soilHeatmapLoading,
  geeExecution,
  geeLoading,
  geeExecSeq = 0,
  compareMode,
  compareLeftIndex,
  compareRightIndex,
  compareRightTile,
  compareRightLoading,
  onSelectLocation,
  onMapCenterChange,
  onMapInteractionChange,
  dockOpen,
  deviceShell,
  viewportMode,
  sheetDetent,
  landscapeMapPct,
  hideHud = false,
  aoiDrawMode,
  onChangeAoiDrawMode,
  activeAoi,
  onChangeAoi,
  onImportAoiGeoJson,
  onOpenAoiPanel,
  biDateCompare,
  onClearBiDateCompare,
  watchedZones = [],
  phoneTerrain3D,
  phoneTilt3D,
  phoneResetNorthSeq = 0,
  phoneRecenterSeq = 0,
  phoneOverlayBottomPx = 68,
  phonePanDropPx = 54,
  phoneMapInteracting = false,
  lowBandwidth = false,
}) => {
  const isGlobe3D = viewMode === '3d';
  const isGoogleMaps = basemap === 'google' && !isGlobe3D;
  const isBiDateActive = Boolean(biDateCompare && !isGoogleMaps && !isGlobe3D);
  const isCompareActive =
    (isBiDateActive || (compareMode && overlayMode === 'spectral')) && !isGoogleMaps && !isGlobe3D;
  const isZoneScope =
    !isBiDateActive && spectralScope === 'zone' && overlayMode === 'spectral' && !isGoogleMaps && !isGlobe3D;

  const [draftVertices, setDraftVertices] = useState<[number, number][]>([]);
  const draftVerticesRef = useRef<[number, number][]>([]);
  const aoiDrawModeRef = useRef<AoiDrawMode>(aoiDrawMode);
  const onChangeAoiRef = useRef(onChangeAoi);
  const onChangeAoiDrawModeRef = useRef(onChangeAoiDrawMode);
  const aoiLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const aoiDraftGroupRef = useRef<L.LayerGroup | null>(null);
  const watchMarkersGroupRef = useRef<L.LayerGroup | null>(null);

  draftVerticesRef.current = draftVertices;
  aoiDrawModeRef.current = aoiDrawMode;
  onChangeAoiRef.current = onChangeAoi;
  onChangeAoiDrawModeRef.current = onChangeAoiDrawMode;

  const [zoomTier, setZoomTier] = useState<ZoomTier>('mid');
  const [currentZoom, setCurrentZoom] = useState<number>(5);
  const [tileWarning, setTileWarning] = useState<string | null>(null);
  const tilesLoadingSetterRef = useRef<((loading: boolean) => void) | null>(null);
  const registerTilesLoadingSetter = useCallback((setter: (loading: boolean) => void) => {
    tilesLoadingSetterRef.current = setter;
  }, []);
  const setTilesLoading = useCallback((loading: boolean) => {
    tilesLoadingSetterRef.current?.(loading);
  }, []);

  const [gmapsRecenterSeq, setGmapsRecenterSeq] = useState(0);
  const [phoneLegendExpanded, setPhoneLegendExpanded] = useState(false);
  const [splitPct, setSplitPct] = useState<number>(DEFAULT_SPLIT_PCT);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const splitPctRef = useRef<number>(DEFAULT_SPLIT_PCT);
  const rafIdRef = useRef<number | null>(null);
  const clipRafRef = useRef<number | null>(null);
  const lastAppliedSeqRef = useRef<number>(0);
  const lastZoomTileKeyRef = useRef<string>('');

  const [appleToken, setAppleToken] = useState<{
    satelliteUrl: string | null;
    hybridUrl: string | null;
  }>({ satelliteUrl: null, hybridUrl: null });

  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const baseHybridLayerRef = useRef<L.TileLayer | null>(null);
  const appleActiveOnLayerRef = useRef<boolean>(false);
  const overlayWorldLayerRef = useRef<L.TileLayer | null>(null);
  const overlayBaseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayMosaicLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayerRef = useRef<L.TileLayer | null>(null);
  const soilHeatmapLayerRef = useRef<L.ImageOverlay | null>(null);
  const compareRightWorldLayerRef = useRef<L.TileLayer | null>(null);
  const compareRightBaseLayerRef = useRef<L.TileLayer | null>(null);
  const compareRightMosaicLayerRef = useRef<L.TileLayer | null>(null);
  const compareRightLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const roiCircleRef = useRef<L.Circle | null>(null);
  const lastFlownCoordsKeyRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  const onCenterRef = useRef(onMapCenterChange);
  const onInteractionRef = useRef(onMapInteractionChange);
  const selectedCoordsRef = useRef(selectedCoords);
  const isCompareActiveRef = useRef(isCompareActive);
  const isZoneScopeRef = useRef(isZoneScope);
  const zoneRadiusMRef = useRef<number>(Math.max(analysis?.location.radius_m ?? 2000, 2200));

  onSelectRef.current = onSelectLocation;
  onCenterRef.current = onMapCenterChange;
  onInteractionRef.current = onMapInteractionChange;
  selectedCoordsRef.current = selectedCoords;
  isCompareActiveRef.current = isCompareActive;
  isZoneScopeRef.current = isZoneScope;
  zoneRadiusMRef.current = Math.max(analysis?.location.radius_m ?? 2000, 2200);

  const mapInteractingRef = useRef(false);
  const mapSettleTimerRef = useRef<number | null>(null);
  const stagePointerStartRef = useRef<{ x: number; y: number; id: number } | null>(null);

  const beginMapInteraction = useCallback(() => {
    if (mapSettleTimerRef.current !== null) {
      window.clearTimeout(mapSettleTimerRef.current);
      mapSettleTimerRef.current = null;
    }
    if (!mapInteractingRef.current) {
      mapInteractingRef.current = true;
      onInteractionRef.current?.(true);
    }
  }, []);

  const scheduleEndMapInteraction = useCallback((delayMs = 850) => {
    if (mapSettleTimerRef.current !== null) {
      window.clearTimeout(mapSettleTimerRef.current);
    }
    mapSettleTimerRef.current = window.setTimeout(() => {
      mapSettleTimerRef.current = null;
      if (mapInteractingRef.current) {
        mapInteractingRef.current = false;
        onInteractionRef.current?.(false);
      }
    }, delayMs);
  }, []);

  const resetMapInteractionImmediate = useCallback(() => {
    if (mapSettleTimerRef.current !== null) {
      window.clearTimeout(mapSettleTimerRef.current);
      mapSettleTimerRef.current = null;
    }
    stagePointerStartRef.current = null;
    if (mapInteractingRef.current) {
      mapInteractingRef.current = false;
      onInteractionRef.current?.(false);
    }
  }, []);

  useEffect(() => {
    if (deviceShell !== 'phone' || sheetDetent !== 'compact') {
      resetMapInteractionImmediate();
    }
  }, [deviceShell, sheetDetent, resetMapInteractionImmediate]);

  useEffect(() => {
    return () => {
      if (mapSettleTimerRef.current !== null) {
        window.clearTimeout(mapSettleTimerRef.current);
      }
    };
  }, []);

  // Apply GPU-composited clip-path polygons to Left & Right Leaflet tile layers and circular Zone mask on pane
  const applySplitClip = useCallback(() => {
    const map = mapRef.current;
    const leftWorldContainer = overlayWorldLayerRef.current?.getContainer() ?? null;
    const leftBaseContainer = overlayBaseLayerRef.current?.getContainer() ?? null;
    const leftMosaicContainer = overlayMosaicLayerRef.current?.getContainer() ?? null;
    const leftContainer = overlayLayerRef.current?.getContainer() ?? null;
    const rightWorldContainer = compareRightWorldLayerRef.current?.getContainer() ?? null;
    const rightBaseContainer = compareRightBaseLayerRef.current?.getContainer() ?? null;
    const rightMosaicContainer = compareRightMosaicLayerRef.current?.getContainer() ?? null;
    const rightContainer = compareRightLayerRef.current?.getContainer() ?? null;
    const scopePane = map?.getPane('spectralScopePane') ?? null;

    if (map && scopePane) {
      const internal = map as unknown as { _loaded?: boolean; _mapPane?: HTMLElement };
      if (isZoneScopeRef.current && internal._loaded && internal._mapPane) {
        const target = selectedCoordsRef.current
          ? { lat: selectedCoordsRef.current.lat, lon: selectedCoordsRef.current.lon }
          : { lat: map.getCenter().lat, lon: map.getCenter().lng };
        const radiusM = zoneRadiusMRef.current;
        const cosLat = Math.max(0.15, Math.abs(Math.cos((target.lat * Math.PI) / 180)));
        const dLon = radiusM / (111_320 * cosLat);
        const centerPx = map.latLngToLayerPoint([target.lat, target.lon]);
        const edgePx = map.latLngToLayerPoint([target.lat, target.lon + dLon]);
        scopePane.style.clipPath = computeLeafletZoneCircleClip(centerPx, edgePx, 36);
      } else {
        scopePane.style.clipPath = '';
      }
    }

    if (!map || !isCompareActiveRef.current) {
      if (leftWorldContainer) leftWorldContainer.style.clipPath = '';
      if (leftBaseContainer) leftBaseContainer.style.clipPath = '';
      if (leftMosaicContainer) leftMosaicContainer.style.clipPath = '';
      if (leftContainer) leftContainer.style.clipPath = '';
      if (rightWorldContainer) rightWorldContainer.style.clipPath = '';
      if (rightBaseContainer) rightBaseContainer.style.clipPath = '';
      if (rightMosaicContainer) rightMosaicContainer.style.clipPath = '';
      if (rightContainer) rightContainer.style.clipPath = '';
      return;
    }

    const internal = map as unknown as { _loaded?: boolean; _mapPane?: HTMLElement };
    if (!internal._loaded || !internal._mapPane) return;

    const size = map.getSize();
    if (size.x <= 0 || size.y <= 0) return;

    const splitContainerX = (splitPctRef.current / 100) * size.x;
    const nw = map.containerPointToLayerPoint([0, 0]);
    const se = map.containerPointToLayerPoint([size.x, size.y]);
    const clipX = map.containerPointToLayerPoint([splitContainerX, 0]).x;
    const { leftClipPath, rightClipPath } = computeLeafletSplitPolygons(nw, se, clipX);

    if (leftWorldContainer) leftWorldContainer.style.clipPath = leftClipPath;
    if (leftBaseContainer) leftBaseContainer.style.clipPath = leftClipPath;
    if (leftMosaicContainer) leftMosaicContainer.style.clipPath = leftClipPath;
    if (leftContainer) leftContainer.style.clipPath = leftClipPath;
    if (rightWorldContainer) rightWorldContainer.style.clipPath = rightClipPath;
    if (rightBaseContainer) rightBaseContainer.style.clipPath = rightClipPath;
    if (rightMosaicContainer) rightMosaicContainer.style.clipPath = rightClipPath;
    if (rightContainer) rightContainer.style.clipPath = rightClipPath;
  }, []);

  // Initialize Full-Viewport Fluid Leaflet Map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const isLite =
      typeof document !== 'undefined' && document.documentElement.dataset.perfTier === 'lite';

    const map = L.map(containerRef.current, {
      center: [31, -6],
      zoom: 5,
      minZoom: 2,
      maxZoom: 22,
      zoomSnap: 1,
      zoomDelta: 1,
      wheelPxPerZoomLevel: 100,
      inertia: true,
      inertiaDeceleration: 3000,
      fadeAnimation: !isLite,
      zoomAnimation: !isLite,
      markerZoomAnimation: !isLite,
      zoomControl: false,
      attributionControl: false,
      worldCopyJump: true,
      preferCanvas: true,
    });

    const baseOverlayPane = map.createPane('spectralBasePane');
    baseOverlayPane.style.zIndex = '415';
    baseOverlayPane.style.pointerEvents = 'none';

    const scopePane = map.createPane('spectralScopePane');
    scopePane.style.zIndex = '420';
    scopePane.style.pointerEvents = 'none';

    const initialBaseLayer = L.tileLayer(BASEMAPS.esri.url, {
      attribution: BASEMAPS.esri.attribution,
      maxZoom: 18,
      maxNativeZoom: 18,
      detectRetina: false,
      updateWhenIdle: false,
      updateWhenZooming: false,
      updateInterval: 150,
      keepBuffer: 2,
    }).addTo(map);
    initialBaseLayer.on('tileerror', (ev: L.TileErrorEvent) => {
      const tile = ev.tile as HTMLImageElement | undefined;
      if (!tile?.dataset || !tile.src) return;
      const attempt = Number(tile.dataset.aqBaseRetry || '0');
      if (attempt >= 2) return;
      tile.dataset.aqBaseRetry = String(attempt + 1);
      const cleanSrc = tile.src.replace(/([?&])_br=\d+/g, '').replace(/[?&]$/, '');
      window.setTimeout(() => {
        if (!tile.isConnected) return;
        tile.src = `${cleanSrc}${cleanSrc.includes('?') ? '&' : '?'}_br=${attempt + 1}`;
      }, attempt === 0 ? 350 : 900);
    });
    baseLayerRef.current = initialBaseLayer;

    map.on('click', (e: L.LeafletMouseEvent) => {
      const wrapped = e.latlng.wrap();
      const mode = aoiDrawModeRef.current;
      if (mode === 'polygon') {
        const nextPt: [number, number] = [Number(wrapped.lng.toFixed(6)), Number(wrapped.lat.toFixed(6))];
        setDraftVertices((prev) => [...prev, nextPt]);
        return;
      }
      if (mode === 'rectangle') {
        const nextPt: [number, number] = [Number(wrapped.lng.toFixed(6)), Number(wrapped.lat.toFixed(6))];
        if (draftVerticesRef.current.length === 0) {
          setDraftVertices([nextPt]);
        } else {
          const first = draftVerticesRef.current[0];
          const rect = buildRectangleAoi(
            { lat: first[1], lon: first[0] },
            { lat: nextPt[1], lon: nextPt[0] },
            'Rectangle AOI'
          );
          setDraftVertices([]);
          onChangeAoiDrawModeRef.current('none');
          if (rect) onChangeAoiRef.current(rect);
        }
        return;
      }
      onSelectRef.current(wrapped.lat, wrapped.lng);
    });

    map.on('dblclick', (e: L.LeafletMouseEvent) => {
      if (aoiDrawModeRef.current === 'polygon' && draftVerticesRef.current.length >= 3) {
        L.DomEvent.stop(e);
        const built = buildAoiPolygonFromRing({
          name: 'Polygone AOI',
          vertices: draftVerticesRef.current,
          source: 'drawn_polygon',
        });
        setDraftVertices([]);
        onChangeAoiDrawModeRef.current('none');
        if (built) onChangeAoiRef.current(built);
      }
    });

    map.on('dragstart', beginMapInteraction);
    map.on('drag', beginMapInteraction);
    map.on('dragend', () => scheduleEndMapInteraction(850));

    map.on('moveend', () => {
      if (mapInteractingRef.current) {
        scheduleEndMapInteraction(850);
      }
      if (!isLeafletContainerReady(map)) return;
      const c = map.getCenter().wrap();
      if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return;
      queueMicrotask(() => {
        onCenterRef.current?.(c.lat, c.lng);
      });
    });

    map.on('zoomend', () => {
      if (mapInteractingRef.current) {
        scheduleEndMapInteraction(850);
      }
      const z = map.getZoom();
      if (!Number.isFinite(z)) return;
      const rounded = Math.round(z);
      setCurrentZoom((prev) => (prev === rounded ? prev : rounded));
      const next = zoomToTier(z);
      setZoomTier((prev) => (prev === next ? prev : next));
    });

    mapRef.current = map;

    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
  }, [beginMapInteraction, scheduleEndMapInteraction]);

  const safeInvalidateSize = useCallback(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container || !container.isConnected) return;
    if (container.offsetWidth === 0 || container.offsetHeight === 0) return;
    const internal = map as unknown as { _loaded?: boolean; _mapPane?: HTMLElement };
    if (!internal._loaded || !internal._mapPane) return;
    try {
      map.invalidateSize(false);
      applySplitClip();
    } catch {
      // Ignore transient Leaflet layout races during shell teardown/switch
    }
  }, [applySplitClip]);

  // Fetch & auto-refresh Apple Maps 4K signed CDN tile URLs every 9 minutes
  useEffect(() => {
    let cancelled = false;
    const syncToken = async (forceRefresh: boolean) => {
      const data = await fetchAppleMapsToken(forceRefresh);
      if (cancelled || !data.active || !data.satelliteUrl) return;
      setAppleToken((prev) => {
        if (prev.satelliteUrl === data.satelliteUrl && prev.hybridUrl === data.hybridUrl) {
          return prev;
        }
        return { satelliteUrl: data.satelliteUrl, hybridUrl: data.hybridUrl };
      });
    };
    void syncToken(false);
    const intervalId = window.setInterval(() => {
      void syncToken(true);
    }, 540_000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, []);

  // Switch Basemap (Leaflet layers only)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || basemap === 'google') return;

    const clearHybrid = () => {
      if (baseHybridLayerRef.current) {
        baseHybridLayerRef.current.remove();
        baseHybridLayerRef.current = null;
      }
    };

    if (basemap === 'apple4k') {
      const cfg = BASEMAPS.apple4k;
      if (appleToken.satelliteUrl) {
        // If Apple 4K layer is already mounted, update signed URLs in place without flicker
        if (appleActiveOnLayerRef.current && baseLayerRef.current) {
          baseLayerRef.current.setUrl(appleToken.satelliteUrl);
          if (appleToken.hybridUrl && !lowBandwidth) {
            if (baseHybridLayerRef.current) {
              baseHybridLayerRef.current.setUrl(appleToken.hybridUrl);
            } else {
              baseHybridLayerRef.current = L.tileLayer(appleToken.hybridUrl, {
                attribution: '',
                tileSize: 512,
                zoomOffset: -1,
                minZoom: 2,
                maxNativeZoom: 19,
                maxZoom: 22,
                crossOrigin: true,
                zIndex: 2,
                updateWhenIdle: true,
                updateWhenZooming: false,
                keepBuffer: 1,
              }).addTo(map);
            }
          } else {
            clearHybrid();
          }
          return;
        }

        if (baseLayerRef.current) baseLayerRef.current.remove();
        clearHybrid();

        baseLayerRef.current = L.tileLayer(appleToken.satelliteUrl, {
          attribution: cfg.attribution,
          tileSize: 512,
          zoomOffset: -1,
          minZoom: 2,
          maxNativeZoom: lowBandwidth ? 15 : 19,
          maxZoom: 22,
          crossOrigin: true,
          className: 'aq-apple-4k-tiles',
          zIndex: 1,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: lowBandwidth ? 0 : 1,
        }).addTo(map);
        baseLayerRef.current.bringToBack();
        appleActiveOnLayerRef.current = true;

        if (appleToken.hybridUrl && !lowBandwidth) {
          baseHybridLayerRef.current = L.tileLayer(appleToken.hybridUrl, {
            attribution: '',
            tileSize: 512,
            zoomOffset: -1,
            minZoom: 2,
            maxNativeZoom: 19,
            maxZoom: 22,
            crossOrigin: true,
            zIndex: 2,
            updateWhenIdle: true,
            updateWhenZooming: false,
            keepBuffer: 1,
          }).addTo(map);
        }
      } else {
        // Zero-flicker fallback while Apple 4K token resolves on initial load
        appleActiveOnLayerRef.current = false;
        clearHybrid();
        if (!baseLayerRef.current) {
          baseLayerRef.current = L.tileLayer(BASEMAPS.esri.url, {
            attribution: BASEMAPS.esri.attribution,
            maxZoom: 18,
            maxNativeZoom: lowBandwidth ? 14 : 18,
            detectRetina: false,
            updateWhenIdle: true,
            updateWhenZooming: false,
            updateInterval: 250,
            keepBuffer: 0,
          }).addTo(map);
          baseLayerRef.current.bringToBack();
        }
      }
      const timer = window.setTimeout(safeInvalidateSize, 60);
      return () => {
        window.clearTimeout(timer);
      };
    }

    appleActiveOnLayerRef.current = false;
    clearHybrid();
    if (baseLayerRef.current) baseLayerRef.current.remove();
    const cfg = BASEMAPS[basemap];
    const nextBaseLayer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
      maxNativeZoom:
        basemap === 'sentinel2'
          ? lowBandwidth
            ? 11
            : 13
          : basemap === 'dark'
          ? lowBandwidth
            ? 14
            : 16
          : lowBandwidth
          ? 15
          : 18,
      detectRetina: false,
      updateWhenIdle: lowBandwidth,
      updateWhenZooming: false,
      updateInterval: lowBandwidth ? 300 : 150,
      keepBuffer: lowBandwidth ? 0 : 2,
      ...(basemap === 'sentinel2'
        ? {
            subdomains: 'abcd',
            bounds: [
              [-85.0511, -180],
              [85.0511, 180],
            ] as L.LatLngBoundsExpression,
          }
        : {}),
    }).addTo(map);
    nextBaseLayer.on('tileerror', (ev: L.TileErrorEvent) => {
      const tile = ev.tile as HTMLImageElement | undefined;
      if (!tile?.dataset || !tile.src) return;
      const attempt = Number(tile.dataset.aqBaseRetry || '0');
      if (attempt >= (lowBandwidth ? 4 : 2)) return;
      tile.dataset.aqBaseRetry = String(attempt + 1);
      const cleanSrc = tile.src.replace(/([?&])_br=\d+/g, '').replace(/[?&]$/, '');
      const retryUrl = `${cleanSrc}${cleanSrc.includes('?') ? '&' : '?'}_br=${attempt + 1}`;
      window.setTimeout(() => {
        if (!tile.isConnected) return;
        tile.onload = () => {
          tile.classList.add('leaflet-tile-loaded');
          tile.style.visibility = 'inherit';
          tile.style.opacity = '1';
        };
        tile.onerror = () => {
          nextBaseLayer.fire('tileerror', { tile, coords: ev.coords, error: new Error('Basemap retry failed') });
        };
        tile.src = retryUrl;
      }, attempt === 0 ? 450 : 1100);
    });
    baseLayerRef.current = nextBaseLayer;
    baseLayerRef.current.bringToBack();
    const timer = window.setTimeout(safeInvalidateSize, 60);
    return () => {
      window.clearTimeout(timer);
    };
  }, [basemap, appleToken.satelliteUrl, appleToken.hybridUrl, lowBandwidth, safeInvalidateSize]);

  // Keep Leaflet tile grid synchronized whenever shell mode, 2D/3D viewMode, or Golden Ratio split changes
  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || basemap === 'google' || viewMode === '3d') return;
    const t1 = window.setTimeout(safeInvalidateSize, 50);
    const t2 = window.setTimeout(safeInvalidateSize, 240);
    let rafId: number | null = null;
    const ro =
      el && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (rafId !== null) window.cancelAnimationFrame(rafId);
            rafId = window.requestAnimationFrame(safeInvalidateSize);
          })
        : null;
    if (el && ro) ro.observe(el);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [deviceShell, viewportMode, landscapeMapPct, basemap, viewMode, safeInvalidateSize]);

  // Update Target Marker & ROI Buffer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
    if (roiCircleRef.current) {
      roiCircleRef.current.remove();
      roiCircleRef.current = null;
    }

    if (!selectedCoords) {
      lastFlownCoordsKeyRef.current = null;
      return;
    }

    roiCircleRef.current = L.circle([selectedCoords.lat, selectedCoords.lon], {
      radius: analysis?.location.radius_m ?? 2000,
      color: isZoneScope ? '#34d399' : '#38bdf8',
      weight: isZoneScope ? 2.4 : 1.75,
      dashArray: isZoneScope ? undefined : '6 5',
      fillColor: '#38bdf8',
      fillOpacity: isZoneScope ? 0.02 : 0.06,
    }).addTo(map);

    markerRef.current = L.circleMarker([selectedCoords.lat, selectedCoords.lon], {
      radius: 8,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#38bdf8',
      fillOpacity: 0.95,
    }).addTo(map);

    const coordsKey = `${selectedCoords.lat.toFixed(5)},${selectedCoords.lon.toFixed(5)}`;
    if (lastFlownCoordsKeyRef.current !== coordsKey) {
      lastFlownCoordsKeyRef.current = coordsKey;
      const targetZoom = Math.max(map.getZoom(), 11);
      const isLite =
        typeof document !== 'undefined' && document.documentElement.dataset.perfTier === 'lite';
      const dockOffset = deviceShell === 'desktop' && dockOpen ? 200 : 0;
      moveCameraToPoint(map, selectedCoords.lat, selectedCoords.lon, targetZoom, dockOffset, isLite, 0.45);
    }
  }, [selectedCoords, analysis?.location.radius_m, isZoneScope, deviceShell, dockOpen]);

  // Memoize Resolved Primary (Left) Satellite Overlay Configuration
  const overlayConfig = useMemo(() => {
    let url: string | null = null;
    let mosaicUrl: string | null = null;
    let globalMidUrl: string | null = null;
    let globalWorldUrl: string | null = null;
    let maxNativeZoom = 14;
    let minZoom: number | undefined;
    let bounds: L.LatLngBoundsExpression | undefined;

    if (isBiDateActive && biDateCompare) {
      return {
        url: biDateCompare.beforeTileUrl,
        mosaicUrl: null as string | null,
        globalMidUrl: null as string | null,
        globalWorldUrl: null as string | null,
        maxNativeZoom: biDateCompare.sensor === 'landsat-c2-l2' ? 13 : 15,
        minZoom: 8,
        bounds: undefined as L.LatLngBoundsExpression | undefined,
      };
    }

    if (overlayMode === 'spectral' && spectralTile?.tile_url) {
      url = spectralTile.tile_url;
      if (spectralScope === 'map') {
        mosaicUrl = spectralTile.mosaic_tile_url ?? null;
        globalMidUrl = spectralTile.global_mid_tile_url ?? null;
        globalWorldUrl = spectralTile.global_world_tile_url ?? null;
      }
      maxNativeZoom = spectralTile.sensor === 'landsat-c2-l2' ? 13 : 15;
      minZoom = spectralTile.min_zoom;
      if (spectralTile.bbox && spectralTile.bbox.length === 4) {
        const [west, south, east, north] = spectralTile.bbox;
        bounds = [
          [south, west],
          [north, east],
        ];
      }
    } else if (overlayMode === 'gee' && geeExecution?.tile_url) {
      url = geeExecution.tile_url;
      mosaicUrl = geeExecution.mosaic_tile_url ?? null;
      globalMidUrl = geeExecution.global_mid_tile_url ?? null;
      globalWorldUrl = geeExecution.global_world_tile_url ?? null;
      maxNativeZoom =
        geeExecution.sensor === 'landsat-c2-l2'
          ? 13
          : geeExecution.max_native_zoom || 15;
      minZoom = geeExecution.min_zoom;
      if (geeExecution.bbox && geeExecution.bbox.length === 4) {
        const [west, south, east, north] = geeExecution.bbox;
        bounds = [
          [south, west],
          [north, east],
        ];
      }
    } else if (overlayMode === 'smap' && analysis?.alphaearth_gee) {
      url = analysis.alphaearth_gee.tile_url || analysis.alphaearth_gee.smap_soil_tile_url;
      maxNativeZoom = analysis.alphaearth_gee.tile_url ? 15 : 6;
    } else if (overlayMode === 'ndvi' && analysis?.alphaearth_gee) {
      globalWorldUrl = analysis.alphaearth_gee.ndvi_tile_url;
      globalMidUrl = analysis.alphaearth_gee.ndvi_mid_tile_url ?? null;
      url =
        analysis.alphaearth_gee.ndvi_mid_tile_url ||
        analysis.alphaearth_gee.ndvi_tile_url;
      maxNativeZoom = globalMidUrl ? 8 : 7;
    } else if (overlayMode === 'lst' && analysis?.alphaearth_gee) {
      url = analysis.alphaearth_gee.lst_tile_url;
      maxNativeZoom = 7;
    }

    return { url, mosaicUrl, globalMidUrl, globalWorldUrl, maxNativeZoom, minZoom, bounds };
  }, [isBiDateActive, biDateCompare, overlayMode, spectralTile, spectralScope, geeExecution, analysis?.alphaearth_gee]);

  // Memoize Secondary (Right) Compare Overlay Configuration
  const compareRightConfig = useMemo(() => {
    if (isBiDateActive && biDateCompare) {
      return {
        url: biDateCompare.afterTileUrl,
        mosaicUrl: null as string | null,
        globalMidUrl: null as string | null,
        globalWorldUrl: null as string | null,
        maxNativeZoom: biDateCompare.sensor === 'landsat-c2-l2' ? 13 : 15,
        minZoom: 8 as number | undefined,
        bounds: undefined as L.LatLngBoundsExpression | undefined,
      };
    }
    if (!isCompareActive || !compareRightTile?.tile_url) {
      return {
        url: null as string | null,
        mosaicUrl: null as string | null,
        globalMidUrl: null as string | null,
        globalWorldUrl: null as string | null,
        maxNativeZoom: 15,
        minZoom: undefined as number | undefined,
        bounds: undefined as L.LatLngBoundsExpression | undefined,
      };
    }
    let bounds: L.LatLngBoundsExpression | undefined;
    if (compareRightTile.bbox && compareRightTile.bbox.length === 4) {
      const [west, south, east, north] = compareRightTile.bbox;
      bounds = [
        [south, west],
        [north, east],
      ];
    }
    return {
      url: compareRightTile.tile_url,
      mosaicUrl: spectralScope === 'map' ? (compareRightTile.mosaic_tile_url ?? null) : null,
      globalMidUrl: spectralScope === 'map' ? (compareRightTile.global_mid_tile_url ?? null) : null,
      globalWorldUrl: spectralScope === 'map' ? (compareRightTile.global_world_tile_url ?? null) : null,
      maxNativeZoom: compareRightTile.sensor === 'landsat-c2-l2' ? 13 : 15,
      minZoom: compareRightTile.min_zoom,
      bounds,
    };
  }, [isBiDateActive, biDateCompare, isCompareActive, compareRightTile, spectralScope]);

  // Mount Primary (Left) Satellite Overlay — Fast Single-Scene Core + Seamless Global Pyramid
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (overlayWorldLayerRef.current) {
      overlayWorldLayerRef.current.remove();
      overlayWorldLayerRef.current = null;
    }
    if (overlayBaseLayerRef.current) {
      overlayBaseLayerRef.current.remove();
      overlayBaseLayerRef.current = null;
    }
    if (overlayMosaicLayerRef.current) {
      overlayMosaicLayerRef.current.remove();
      overlayMosaicLayerRef.current = null;
    }
    if (overlayLayerRef.current) {
      overlayLayerRef.current.remove();
      overlayLayerRef.current = null;
    }
    setTileWarning(null);
    setTilesLoading(false);

    let errHits = 0;
    let loadTimeout: number | null = null;
    const attachErrorTracker = (layer: L.TileLayer) => {
      layer.on('loading', () => {
        setTilesLoading(true);
        if (loadTimeout !== null) window.clearTimeout(loadTimeout);
        loadTimeout = window.setTimeout(() => setTilesLoading(false), 7500);
      });
      layer.on('load', () => {
        if (loadTimeout !== null) window.clearTimeout(loadTimeout);
        setTilesLoading(false);
        applySplitClip();
      });
      layer.on('tileerror', (ev: L.TileErrorEvent) => {
        const tile = ev.tile as HTMLImageElement | undefined;
        if (tile && tile.dataset && tile.src) {
          const attempt = Number(tile.dataset.aqRetryCount || '0');
          if (attempt < 8) {
            tile.dataset.aqRetryCount = String(attempt + 1);
            const cleanSrc = tile.src.replace(/([?&])_r=\d+/g, '').replace(/[?&]$/, '');
            const retryDelays = [600, 1200, 2200, 3500, 5000, 6500, 8000, 10000];
            const delayMs = retryDelays[attempt] + Math.round(Math.random() * 250);
            const retryUrl = `${cleanSrc}${cleanSrc.includes('?') ? '&' : '?'}_r=${attempt + 1}`;
            window.setTimeout(() => {
              if (!tile.isConnected) return;
              // Leaflet replaces tile.onload/onerror with Util.falseFn on first error, which leaves
              // retried tiles permanently invisible (missing .leaflet-tile-loaded) and blocks retry #2+.
              tile.onload = () => {
                tile.classList.add('leaflet-tile-loaded');
                tile.style.visibility = 'inherit';
                tile.style.opacity = '1';
                applySplitClip();
              };
              tile.onerror = () => {
                layer.fire('tileerror', { tile, coords: ev.coords, error: new Error('Tile retry failed') });
              };
              tile.src = retryUrl;
            }, delayMs);
            return;
          }
        }
        errHits += 1;
        if (errHits === 4) {
          setTileWarning('Certaines tuiles satellites sont indisponibles sur cette zone.');
        }
      });
    };

    const isTieredScopePane =
      isBiDateActive || overlayMode === 'spectral' || overlayMode === 'gee' || overlayMode === 'ndvi';
    const hasGlobalTiers = Boolean(
      overlayConfig.mosaicUrl || overlayConfig.globalMidUrl || overlayConfig.globalWorldUrl
    );
    const scopePane = map.getPane('spectralScopePane');
    if (scopePane) {
      scopePane.style.opacity = isTieredScopePane ? String(opacity) : '';
    }

    if (hasGlobalTiers && isTieredScopePane) {
      const hasWorld = Boolean(overlayConfig.globalWorldUrl);
      const hasMid = Boolean(overlayConfig.globalMidUrl);
      const hiResUrl =
        overlayMode === 'ndvi'
          ? null
          : overlayConfig.mosaicUrl || overlayConfig.url;
      const isMosaicHiRes = Boolean(overlayConfig.mosaicUrl);
      const hasHiRes = Boolean(hiResUrl);

      // Strictly disjoint zoom tiers: at most ONE layer loads/renders at any zoom level (0% overlap bleed, 3x faster)
      // Tier 3 (z=2..4): Authentic NASA GIBS Global Overview (NDVI/NDSI only)
      if (hasWorld && overlayConfig.globalWorldUrl) {
        const worldLayer = L.tileLayer(overlayConfig.globalWorldUrl, {
          pane: 'spectralScopePane',
          zIndex: 1,
          opacity: 1,
          minZoom: 2,
          maxNativeZoom: 4,
          maxZoom: hasMid || hasHiRes ? 4 : 18,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 0,
        }).addTo(map);
        overlayWorldLayerRef.current = worldLayer;
      }

      const toProxySafeTileUrl = (rawUrl: string): string => {
        if (!rawUrl.startsWith('https://planetarycomputer.microsoft.com/api/data/v1/')) {
          return rawUrl;
        }
        const encoded = encodeURIComponent(rawUrl)
          .replace(/%7Bz%7D/gi, '{z}')
          .replace(/%7Bx%7D/gi, '{x}')
          .replace(/%7By%7D/gi, '{y}');
        return appendTileLiteParam(`/api/tiles/pc?url=${encoded}`, lowBandwidth);
      };

      // Tier 2 (z=2..8 via server pyramid at z=3..4 + scaled z=2, native MODIS z=5..8; or z=5..8 when GIBS world tier exists)
      if (hasMid && overlayConfig.globalMidUrl) {
        const midLayer = L.tileLayer(toProxySafeTileUrl(overlayConfig.globalMidUrl), {
          pane: 'spectralScopePane',
          zIndex: 2,
          opacity: 1,
          minZoom: hasWorld ? 5 : 2,
          minNativeZoom: hasWorld ? 5 : 3,
          maxNativeZoom: lowBandwidth ? 7 : 8,
          maxZoom: hasHiRes ? 8 : 18,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 0,
        }).addTo(map);
        attachErrorTracker(midLayer);
        overlayBaseLayerRef.current = midLayer;
      }

      // Tier 1 (z=6/7/9..18): Planetary Computer Sentinel-2 L2A (10m), Sentinel-1 SAR (10m), Landsat 8/9 TIR (30m) or DEM/LULC
      const isPcHiRes = Boolean(
        hiResUrl && hiResUrl.startsWith('https://planetarycomputer.microsoft.com/api/data/v1/')
      );
      const hiResMinZoom =
        (overlayMode === 'spectral' || overlayMode === 'gee') && isMosaicHiRes
          ? !hasMid && !hasWorld && overlayConfig.minZoom && overlayConfig.minZoom < 9
            ? overlayConfig.minZoom
            : !hasMid && hasWorld
            ? Math.max(5, overlayConfig.minZoom ?? 5)
            : 9
          : hasMid
          ? 9
          : hasWorld
          ? Math.max(5, overlayConfig.minZoom ?? 5)
          : overlayConfig.minZoom ?? (isPcHiRes ? 6 : 2);
      // When no coarse MODIS/GIBS tier exists beneath this high-res mosaic, let Leaflet scale
      // 1 zoom level further out from minNativeZoom (e.g. z=7 for S2 Red-Edge, z=5 for S1/Landsat).
      const canScaleOutOneLevel = !hasMid && !hasWorld && isMosaicHiRes && hiResMinZoom > 2;
      if (hiResUrl) {
        const primaryLayer = L.tileLayer(toProxySafeTileUrl(hiResUrl), {
          pane: 'spectralScopePane',
          zIndex: 3,
          opacity: 1,
          minZoom: canScaleOutOneLevel ? Math.max(2, hiResMinZoom - 1) : hiResMinZoom,
          ...(canScaleOutOneLevel ? { minNativeZoom: hiResMinZoom } : {}),
          maxNativeZoom: isMosaicHiRes
            ? Math.min(overlayConfig.maxNativeZoom, lowBandwidth ? 11 : 13)
            : lowBandwidth
            ? Math.min(overlayConfig.maxNativeZoom, 13)
            : overlayConfig.maxNativeZoom,
          maxZoom: 18,
          detectRetina: false,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: lowBandwidth ? 0 : 1,
          ...(!isMosaicHiRes && overlayConfig.bounds ? { bounds: overlayConfig.bounds } : {}),
        }).addTo(map);
        attachErrorTracker(primaryLayer);
        overlayLayerRef.current = primaryLayer;
      }
      applySplitClip();
    } else if (overlayConfig.url) {
      const safeDirectUrl = overlayConfig.url.startsWith(
        'https://planetarycomputer.microsoft.com/api/data/v1/'
      )
        ? appendTileLiteParam(
            `/api/tiles/pc?url=${encodeURIComponent(overlayConfig.url)
              .replace(/%7Bz%7D/gi, '{z}')
              .replace(/%7Bx%7D/gi, '{x}')
              .replace(/%7By%7D/gi, '{y}')}`,
            lowBandwidth
          )
        : overlayConfig.url;
      const layer = L.tileLayer(safeDirectUrl, {
        pane: isTieredScopePane ? 'spectralScopePane' : 'overlayPane',
        opacity: isTieredScopePane ? 1 : opacity,
        minZoom: spectralScope === 'zone' ? 2 : (overlayConfig.minZoom ?? 2),
        maxNativeZoom: lowBandwidth
          ? Math.min(overlayConfig.maxNativeZoom, 12)
          : overlayConfig.maxNativeZoom,
        maxZoom: 22,
        detectRetina: false,
        updateWhenIdle: true,
        updateWhenZooming: false,
        keepBuffer: lowBandwidth ? 0 : 1,
        ...(overlayConfig.bounds ? { bounds: overlayConfig.bounds } : {}),
      }).addTo(map);
      attachErrorTracker(layer);
      overlayLayerRef.current = layer;
      applySplitClip();
    }

    return () => {
      if (loadTimeout !== null) window.clearTimeout(loadTimeout);
    };
  }, [overlayConfig, overlayMode, applySplitClip, isBiDateActive, lowBandwidth]);

  // Mount Secondary (Right) Spectral Compare Layer — Fast Single-Scene Core + Global Pyramid
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (compareRightWorldLayerRef.current) {
      compareRightWorldLayerRef.current.remove();
      compareRightWorldLayerRef.current = null;
    }
    if (compareRightBaseLayerRef.current) {
      compareRightBaseLayerRef.current.remove();
      compareRightBaseLayerRef.current = null;
    }
    if (compareRightMosaicLayerRef.current) {
      compareRightMosaicLayerRef.current.remove();
      compareRightMosaicLayerRef.current = null;
    }
    if (compareRightLayerRef.current) {
      compareRightLayerRef.current.remove();
      compareRightLayerRef.current = null;
    }

    const attachRightErrorTracker = (layer: L.TileLayer) => {
      layer.on('load', () => {
        applySplitClip();
      });
      layer.on('tileerror', (ev: L.TileErrorEvent) => {
        const tile = ev.tile as HTMLImageElement | undefined;
        if (!tile?.dataset || !tile.src) return;
        const attempt = Number(tile.dataset.aqRetryCount || '0');
        if (attempt >= 8) return;
        tile.dataset.aqRetryCount = String(attempt + 1);
        const cleanSrc = tile.src.replace(/([?&])_r=\d+/g, '').replace(/[?&]$/, '');
        const retryDelays = [600, 1200, 2200, 3500, 5000, 6500, 8000, 10000];
        const delayMs = retryDelays[attempt] + Math.round(Math.random() * 250);
        const retryUrl = `${cleanSrc}${cleanSrc.includes('?') ? '&' : '?'}_r=${attempt + 1}`;
        window.setTimeout(() => {
          if (!tile.isConnected) return;
          tile.onload = () => {
            tile.classList.add('leaflet-tile-loaded');
            tile.style.visibility = 'inherit';
            tile.style.opacity = '1';
            applySplitClip();
          };
          tile.onerror = () => {
            layer.fire('tileerror', { tile, coords: ev.coords, error: new Error('Tile retry failed') });
          };
          tile.src = retryUrl;
        }, delayMs);
      });
    };

    const hasGlobalRight = Boolean(
      compareRightConfig.mosaicUrl || compareRightConfig.globalMidUrl || compareRightConfig.globalWorldUrl
    );
    if (hasGlobalRight) {
      const hasWorld = Boolean(compareRightConfig.globalWorldUrl);
      const hasMid = Boolean(compareRightConfig.globalMidUrl);
      const hiResRightUrl = compareRightConfig.mosaicUrl || compareRightConfig.url;
      const isMosaicRight = Boolean(compareRightConfig.mosaicUrl);
      const hasHiResRight = Boolean(hiResRightUrl);

      if (hasWorld && compareRightConfig.globalWorldUrl) {
        const rightWorldLayer = L.tileLayer(compareRightConfig.globalWorldUrl, {
          pane: 'spectralScopePane',
          zIndex: 4,
          opacity: 1,
          minZoom: 2,
          maxNativeZoom: 4,
          maxZoom: hasMid || hasHiResRight ? 4 : 18,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
        }).addTo(map);
        attachRightErrorTracker(rightWorldLayer);
        compareRightWorldLayerRef.current = rightWorldLayer;
      }

      const toProxySafeRightUrl = (rawUrl: string): string => {
        if (!rawUrl.startsWith('https://planetarycomputer.microsoft.com/api/data/v1/')) {
          return rawUrl;
        }
        const encoded = encodeURIComponent(rawUrl)
          .replace(/%7Bz%7D/gi, '{z}')
          .replace(/%7Bx%7D/gi, '{x}')
          .replace(/%7By%7D/gi, '{y}');
        return appendTileLiteParam(`/api/tiles/pc?url=${encoded}`, lowBandwidth);
      };

      if (hasMid && compareRightConfig.globalMidUrl) {
        const rightMidLayer = L.tileLayer(toProxySafeRightUrl(compareRightConfig.globalMidUrl), {
          pane: 'spectralScopePane',
          zIndex: 5,
          opacity: 1,
          minZoom: hasWorld ? 5 : 2,
          minNativeZoom: hasWorld ? 5 : 3,
          maxNativeZoom: lowBandwidth ? 7 : 8,
          maxZoom: hasHiResRight ? 8 : 18,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 0,
        }).addTo(map);
        attachRightErrorTracker(rightMidLayer);
        compareRightBaseLayerRef.current = rightMidLayer;
      }

      const hiResMinZoom =
        isMosaicRight
          ? !hasMid && !hasWorld && compareRightConfig.minZoom && compareRightConfig.minZoom < 9
            ? compareRightConfig.minZoom
            : !hasMid && hasWorld
            ? Math.max(5, compareRightConfig.minZoom ?? 5)
            : 9
          : hasMid
          ? 9
          : hasWorld
          ? Math.max(5, compareRightConfig.minZoom ?? 5)
          : compareRightConfig.minZoom ?? 2;
      const canScaleOutRight = !hasMid && !hasWorld && isMosaicRight && hiResMinZoom > 2;
      if (hiResRightUrl) {
        const rightPrimaryLayer = L.tileLayer(toProxySafeRightUrl(hiResRightUrl), {
          pane: 'spectralScopePane',
          zIndex: 6,
          opacity: 1,
          minZoom: canScaleOutRight ? Math.max(2, hiResMinZoom - 1) : hiResMinZoom,
          ...(canScaleOutRight ? { minNativeZoom: hiResMinZoom } : {}),
          maxNativeZoom: isMosaicRight
            ? lowBandwidth
              ? 11
              : 13
            : lowBandwidth
            ? Math.min(compareRightConfig.maxNativeZoom, 13)
            : compareRightConfig.maxNativeZoom,
          maxZoom: 18,
          detectRetina: false,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: lowBandwidth ? 0 : 1,
          ...(!isMosaicRight && compareRightConfig.bounds
            ? { bounds: compareRightConfig.bounds }
            : {}),
        }).addTo(map);
        attachRightErrorTracker(rightPrimaryLayer);
        compareRightLayerRef.current = rightPrimaryLayer;
      }
      applySplitClip();
      const rafClip = window.requestAnimationFrame(applySplitClip);
      return () => {
        window.cancelAnimationFrame(rafClip);
      };
    } else if (compareRightConfig.url) {
      const safeRightDirect = compareRightConfig.url.startsWith(
        'https://planetarycomputer.microsoft.com/api/data/v1/'
      )
        ? appendTileLiteParam(
            `/api/tiles/pc?url=${encodeURIComponent(compareRightConfig.url)
              .replace(/%7Bz%7D/gi, '{z}')
              .replace(/%7Bx%7D/gi, '{x}')
              .replace(/%7By%7D/gi, '{y}')}`,
            lowBandwidth
          )
        : compareRightConfig.url;
      const layer = L.tileLayer(safeRightDirect, {
        pane: 'spectralScopePane',
        zIndex: 6,
        opacity: 1,
        minZoom: spectralScope === 'zone' ? 2 : (compareRightConfig.minZoom ?? 2),
        maxNativeZoom: lowBandwidth
          ? Math.min(compareRightConfig.maxNativeZoom, 12)
          : compareRightConfig.maxNativeZoom,
        maxZoom: 18,
        detectRetina: false,
        updateWhenIdle: true,
        updateWhenZooming: false,
        keepBuffer: lowBandwidth ? 0 : 1,
        ...(compareRightConfig.bounds ? { bounds: compareRightConfig.bounds } : {}),
      }).addTo(map);
      attachRightErrorTracker(layer);
      compareRightLayerRef.current = layer;
      applySplitClip();
      const rafClip = window.requestAnimationFrame(applySplitClip);
      return () => {
        window.cancelAnimationFrame(rafClip);
      };
    }
  }, [compareRightConfig, spectralScope, applySplitClip, lowBandwidth]);

  // Keep split-screen and zone-scope layer clipping synchronized with every pan, zoom, and resize frame
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    applySplitClip();
    if (!isCompareActive && !isZoneScope) return;

    const onMapTransform = () => {
      if (clipRafRef.current !== null) return;
      clipRafRef.current = window.requestAnimationFrame(() => {
        clipRafRef.current = null;
        applySplitClip();
      });
    };
    map.on('move', onMapTransform);
    map.on('moveend', onMapTransform);
    map.on('zoom', onMapTransform);
    map.on('zoomend', onMapTransform);
    map.on('viewreset', onMapTransform);
    map.on('resize', onMapTransform);

    return () => {
      if (clipRafRef.current !== null) {
        window.cancelAnimationFrame(clipRafRef.current);
        clipRafRef.current = null;
      }
      map.off('move', onMapTransform);
      map.off('moveend', onMapTransform);
      map.off('zoom', onMapTransform);
      map.off('zoomend', onMapTransform);
      map.off('viewreset', onMapTransform);
      map.off('resize', onMapTransform);
    };
  }, [isCompareActive, isZoneScope, applySplitClip]);

  // Frame camera ONLY when user activates Zone sélectionnée on an already-selected coordinate,
  // OR zoom smoothly IN PLACE (never moving map center or selecting a point) when a newly applied
  // authentic index requires a higher minimum sensor zoom (z>=5 for MODIS, z>=9 for S2 Red-Edge).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const isLite =
      typeof document !== 'undefined' && document.documentElement.dataset.perfTier === 'lite';
    const dockOffset = deviceShell === 'desktop' && dockOpen ? 200 : 0;

    if (isZoneScope) {
      const coords = selectedCoordsRef.current;
      if (coords) {
        const targetZoom = Math.max(map.getZoom(), 12);
        moveCameraToPoint(map, coords.lat, coords.lon, targetZoom, dockOffset, isLite, 0.42);
      }
      lastAppliedSeqRef.current = spectralApplySeq;
      applySplitClip();
      return;
    }

    if (overlayMode !== 'spectral' || !spectralTile) {
      lastZoomTileKeyRef.current = '';
      lastAppliedSeqRef.current = spectralApplySeq;
      applySplitClip();
      return;
    }

    const tileKey = `${spectralTile.index}|${spectralTile.sensor ?? 's2'}|${spectralTile.min_zoom ?? 7}|${spectralTile.global_world_tile_url ? 1 : 0}|${spectralTile.global_mid_tile_url ? 1 : 0}|${spectralTile.scene_id}`;
    const isNewApply = spectralApplySeq !== lastAppliedSeqRef.current;
    if (tileKey !== lastZoomTileKeyRef.current || isNewApply) {
      lastZoomTileKeyRef.current = tileKey;
      const minAuthenticZoom =
        spectralTile.min_zoom ??
        (spectralTile.global_world_tile_url || spectralTile.global_mid_tile_url ? 2 : 7);
      if (map.getZoom() < minAuthenticZoom && isLeafletContainerReady(map)) {
        const c = map.getCenter();
        if (Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
          map.setView(c, minAuthenticZoom, { animate: !isLite });
        }
      }
    }

    lastAppliedSeqRef.current = spectralApplySeq;
    applySplitClip();
  }, [
    isZoneScope,
    overlayMode,
    spectralScope,
    spectralScopeSeq,
    spectralApplySeq,
    spectralTile,
    deviceShell,
    dockOpen,
    applySplitClip,
  ]);

  // Frame camera smoothly onto executed GEE script location
  useEffect(() => {
    const map = mapRef.current;
    if (!map || overlayMode !== 'gee' || !geeExecution) return;
    const isCoarseGlobal = geeExecution.max_native_zoom <= 8;
    const minAuthenticZoom = geeExecution.min_zoom ?? (isCoarseGlobal ? 5 : 10);
    const targetZoom = isCoarseGlobal
      ? Math.max(5, Math.min(geeExecution.max_native_zoom, geeExecution.zoom))
      : Math.max(Math.max(10, minAuthenticZoom), Math.min(14, geeExecution.zoom));
    const isLite =
      typeof document !== 'undefined' && document.documentElement.dataset.perfTier === 'lite';
    const dockOffset = deviceShell === 'desktop' && dockOpen ? 200 : 0;
    moveCameraToPoint(
      map,
      geeExecution.center.lat,
      geeExecution.center.lon,
      targetZoom,
      dockOffset,
      isLite,
      0.4
    );
  }, [overlayMode, geeExecSeq, geeExecution, deviceShell, dockOpen]);

  // Position initial split smoothly inside open map area when Compare Mode activates
  useEffect(() => {
    if (!isCompareActive) return;
    const ideal = deviceShell === 'desktop' && dockOpen ? 38 : DEFAULT_SPLIT_PCT;
    splitPctRef.current = ideal;
    setSplitPct(ideal);
    applySplitClip();
  }, [isCompareActive]);

  // Mount NASA POWER Soil Moisture Thermal Heatmap Overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (soilHeatmapLayerRef.current) {
      soilHeatmapLayerRef.current.remove();
      soilHeatmapLayerRef.current = null;
    }

    if (overlayMode !== 'soil_heatmap' || !soilHeatmap) return;

    const dataUrl = renderSoilHeatmapToDataUrl(soilHeatmap, 160, 160);
    if (!dataUrl) return;

    const [west, south, east, north] = soilHeatmap.bbox;
    const layer = L.imageOverlay(
      dataUrl,
      [
        [south, west],
        [north, east],
      ],
      {
        opacity,
        interactive: false,
        pane: 'overlayPane',
        className: 'nasa-soil-heatmap-overlay',
      }
    ).addTo(map);
    soilHeatmapLayerRef.current = layer;
  }, [overlayMode, soilHeatmap]);

  // Smoothly frame regional NASA POWER Soil Moisture Heatmap when entering soil_heatmap mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || overlayMode !== 'soil_heatmap' || !soilHeatmap) return;
    const target = selectedCoordsRef.current;
    const centerLat = target ? target.lat : (soilHeatmap.bbox[1] + soilHeatmap.bbox[3]) / 2;
    const centerLon = target ? target.lon : (soilHeatmap.bbox[0] + soilHeatmap.bbox[2]) / 2;
    const z = map.getZoom();
    if (z < 5.5 || z > 9.25) {
      const isLite =
        typeof document !== 'undefined' && document.documentElement.dataset.perfTier === 'lite';
      moveCameraToPoint(map, centerLat, centerLon, 7.0, 0, isLite, 0.8);
    }
  }, [overlayMode, soilHeatmap?.bbox[0], soilHeatmap?.bbox[1]]);

  // Smooth opacity updates without re-fetching tiles (pane-level compositing prevents double-opacity)
  useEffect(() => {
    const isTieredScopePane =
      isBiDateActive || overlayMode === 'spectral' || overlayMode === 'gee' || overlayMode === 'ndvi';
    const scopePane = mapRef.current?.getPane('spectralScopePane');
    if (scopePane) {
      scopePane.style.opacity = isTieredScopePane ? String(opacity) : '';
    }
    if (!isTieredScopePane && overlayLayerRef.current) {
      overlayLayerRef.current.setOpacity(opacity);
    }
    if (soilHeatmapLayerRef.current) soilHeatmapLayerRef.current.setOpacity(opacity);
  }, [opacity, overlayMode, isBiDateActive]);

  // Reset draft vertices when AOI drawing mode changes
  useEffect(() => {
    setDraftVertices([]);
    const map = mapRef.current;
    if (!map) return;
    if (aoiDrawMode === 'polygon') {
      map.doubleClickZoom.disable();
    } else {
      map.doubleClickZoom.enable();
    }
  }, [aoiDrawMode]);

  // Render AOI Draft Polygon/Rectangle vertices while drawing
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (aoiDraftGroupRef.current) {
      aoiDraftGroupRef.current.remove();
      aoiDraftGroupRef.current = null;
    }
    if (draftVertices.length === 0) return;

    const group = L.layerGroup().addTo(map);
    const latLngs: [number, number][] = draftVertices.map(([lon, lat]) => [lat, lon]);
    if (latLngs.length >= 2) {
      L.polyline(latLngs, {
        color: '#38bdf8',
        weight: 2.5,
        dashArray: '6 5',
        interactive: false,
      }).addTo(group);
    }
    for (let i = 0; i < latLngs.length; i++) {
      L.circleMarker(latLngs[i], {
        radius: i === 0 ? 6 : 4.5,
        color: i === 0 ? '#34d399' : '#38bdf8',
        fillColor: '#0f172a',
        fillOpacity: 1,
        weight: 2.5,
      }).addTo(group);
    }
    aoiDraftGroupRef.current = group;
  }, [draftVertices]);

  // Render Finalized Active AOI Polygon on Leaflet map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (aoiLayerGroupRef.current) {
      aoiLayerGroupRef.current.remove();
      aoiLayerGroupRef.current = null;
    }
    if (!activeAoi) return;

    const group = L.layerGroup().addTo(map);
    const latLngs: [number, number][] = activeAoi.ring.map(([lon, lat]) => [lat, lon]);
    const poly = L.polygon(latLngs, {
      color: '#34d399',
      weight: 2.5,
      fillColor: '#10b981',
      fillOpacity: 0.14,
      interactive: false,
    }).addTo(group);
    aoiLayerGroupRef.current = group;

    if (isLeafletContainerReady(map)) {
      try {
        map.fitBounds(poly.getBounds(), { padding: [64, 64], maxZoom: 13 });
      } catch {
        // Ignore fitBounds error on degenerate geometry
      }
    }
  }, [activeAoi]);

  // Render Watched Zones alert markers on Leaflet map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (watchMarkersGroupRef.current) {
      watchMarkersGroupRef.current.remove();
      watchMarkersGroupRef.current = null;
    }
    if (!watchedZones || watchedZones.length === 0) return;

    const group = L.layerGroup().addTo(map);
    for (const wz of watchedZones) {
      if (!Number.isFinite(wz.latitude) || !Number.isFinite(wz.longitude)) continue;
      const isAlert = wz.enabled && wz.lastTriggered === true;
      const color = isAlert ? '#fb7185' : wz.enabled ? '#34d399' : '#94a3b8';
      const marker = L.circleMarker([wz.latitude, wz.longitude], {
        radius: isAlert ? 8 : 6,
        color,
        fillColor: color,
        fillOpacity: isAlert ? 0.45 : 0.25,
        weight: 2,
      }).addTo(group);
      marker.bindTooltip(
        `${isAlert ? '⚠ ALERTE · ' : ''}${wz.name}${wz.lastSummary ? ` (${wz.lastSummary})` : ''}`,
        { direction: 'top', offset: [0, -8] }
      );
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        if (aoiDrawModeRef.current === 'none') {
          onSelectRef.current(wz.latitude, wz.longitude, wz.name);
        }
      });
    }
    watchMarkersGroupRef.current = group;
  }, [watchedZones]);

  // Zoom in cleanly when Bi-Date Before/After mode starts
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isBiDateActive) return;
    if (isLeafletContainerReady(map) && map.getZoom() < 10) {
      const target = selectedCoordsRef.current;
      if (target) {
        const dockOffset = deviceShell === 'desktop' && dockOpen ? 200 : 0;
        moveCameraToPoint(map, target.lat, target.lon, 11, dockOffset, false, 0.45);
      } else {
        map.setZoom(10);
      }
    }
  }, [isBiDateActive, biDateCompare?.beforeDate, biDateCompare?.afterDate, deviceShell, dockOpen]);

  // 60 FPS Split Slider Drag & Keyboard Handlers
  const commitSplitPct = useCallback(
    (nextPct: number) => {
      splitPctRef.current = nextPct;
      if (dividerRef.current) {
        dividerRef.current.style.left = `${nextPct}%`;
      }
      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(() => {
          rafIdRef.current = null;
          applySplitClip();
          setSplitPct(splitPctRef.current);
        });
      }
    },
    [applySplitClip]
  );

  const handleSplitPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDraggingSplit(true);
      mapRef.current?.dragging.disable();

      const rect = stageRef.current?.getBoundingClientRect();
      if (rect) {
        commitSplitPct(computeSplitPctFromPointer(e.clientX, rect.left, rect.width));
      }
    },
    [commitSplitPct]
  );

  const handleSplitPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingSplit) return;
      e.stopPropagation();
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;
      commitSplitPct(computeSplitPctFromPointer(e.clientX, rect.left, rect.width));
    },
    [isDraggingSplit, commitSplitPct]
  );

  const handleSplitPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSplit) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if pointer capture already released
    }
    setIsDraggingSplit(false);
    mapRef.current?.dragging.enable();
  }, [isDraggingSplit]);

  const handleSplitKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 10 : 3;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        commitSplitPct(nudgeSplitPct(splitPctRef.current, -step));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        commitSplitPct(nudgeSplitPct(splitPctRef.current, step));
      } else if (e.key === 'Home') {
        e.preventDefault();
        commitSplitPct(MIN_SPLIT_PCT);
      } else if (e.key === 'End') {
        e.preventDefault();
        commitSplitPct(MAX_SPLIT_PCT);
      }
    },
    [commitSplitPct]
  );

  // Memoized Active Legend Metadata (Left / Primary)
  const activeLegend = useMemo<LegendInfo | null>(() => {
    if (isBiDateActive && biDateCompare) {
      const delta = biDateCompare.afterValue - biDateCompare.beforeValue;
      const sign = delta >= 0 ? '+' : '';
      return {
        title: `Avant / Après · ${biDateCompare.index}`,
        subtitle: `Gauche ${biDateCompare.beforeDate} (${biDateCompare.beforeValue.toFixed(3)}) → Droite ${biDateCompare.afterDate} (${biDateCompare.afterValue.toFixed(3)}) · Δ ${sign}${delta.toFixed(3)}`,
        left: biDateCompare.legend.left,
        mid: biDateCompare.legend.mid,
        right: biDateCompare.legend.right,
        meaning: biDateCompare.legend.meaning,
        gradient: biDateCompare.legend.gradient,
      };
    }
    if (overlayMode === 'none') return null;
    if (overlayMode === 'gee' && geeExecution) {
      return {
        title: `GEE · ${geeExecution.layer_name}`,
        subtitle: geeExecution.dataset_note || `${geeExecution.dataset_id} · ${geeExecution.scene_date}`,
        left: geeExecution.legend_left || String(geeExecution.min),
        mid: geeExecution.legend_mid,
        right: geeExecution.legend_right || String(geeExecution.max),
        meaning: geeExecution.legend_meaning,
        gradient: geeExecution.gradient,
      };
    }
    if (overlayMode === 'spectral' && spectralTile) {
      const scopeTag = spectralScope === 'zone' ? 'Zone ciblée' : 'Carte complète';
      const sensor = spectralTile.sensor ?? 'sentinel-2-l2a';
      const sensorLabel =
        sensor === 'sentinel-1-rtc'
          ? 'Sentinel-1 SAR (10m)'
          : sensor === 'landsat-c2-l2'
          ? 'Landsat 8/9 TIR (30m)'
          : 'Sentinel-2 (10m)';
      const hasWorld = Boolean(spectralTile.global_world_tile_url);
      const hasMid = Boolean(spectralTile.global_mid_tile_url);
      const effectiveMinZoom =
        spectralTile.min_zoom ??
        (hasWorld || hasMid
          ? 2
          : sensor === 'sentinel-1-rtc' || sensor === 'landsat-c2-l2'
          ? 6
          : 7);
      const hiResFloor = hasMid ? 9 : effectiveMinZoom;
      const inHiResZoom = currentZoom >= hiResFloor;
      const inMidZoom = hasMid && !inHiResZoom && (hasWorld ? currentZoom >= 5 : currentZoom >= 2);
      const isModis250 = spectralTile.global_mid_tile_url?.includes('modis-13Q1-061') ?? false;
      const isWorldGibsNdvi =
        spectralScope === 'map' &&
        zoomTier === 'world' &&
        Boolean(spectralTile.global_world_tile_url?.includes('MODIS_Aqua_L3_NDVI_Monthly'));
      const visibleMinZoom =
        !hasWorld && !hasMid && Boolean(spectralTile.mosaic_tile_url) && effectiveMinZoom > 2
          ? Math.max(2, effectiveMinZoom - 1)
          : effectiveMinZoom;
      const belowSensorFloor =
        spectralScope === 'map' && !hasWorld && !hasMid && currentZoom < visibleMinZoom;

      const tierSubtitle =
        belowSensorFloor
          ? `Zoomez (z ≥ ${effectiveMinZoom}) pour afficher ${spectralTile.index} (${sensorLabel})`
          : isWorldGibsNdvi
          ? 'NASA GIBS NDVI Mensuel · zoomez (z ≥ 5) pour MODIS 250m'
          : spectralScope === 'map' && hasWorld && zoomTier === 'world'
          ? 'Vue globale NASA GIBS · zoomez (z ≥ 5) pour MODIS'
          : spectralScope === 'map' && inMidZoom
          ? `${isModis250 ? 'MODIS 250m' : 'MODIS 500m'}${zoomTier === 'world' ? ' vue globale' : ' formule exacte'} · z ≥ 9 : S2 10m`
          : sensor === 'sentinel-1-rtc'
          ? `${spectralTile.scene_date} · Radar SAR tout-temps · ${scopeTag}`
          : `${spectralTile.scene_date} · ${spectralTile.cloud_cover_pct}% nuages · ${scopeTag}`;

      const tierBadge =
        inHiResZoom || spectralScope === 'zone'
          ? sensorLabel
          : belowSensorFloor
          ? `${sensor === 'sentinel-1-rtc' ? 'Sentinel-1 SAR' : sensor === 'landsat-c2-l2' ? 'Landsat TIR' : 'Sentinel-2'} (z ≥ ${effectiveMinZoom})`
          : isModis250
          ? 'MODIS 250m'
          : 'MODIS 500m';

      return {
        title: isCompareActive
          ? `Gauche · ${spectralTile.index} (${inHiResZoom ? (sensor === 'landsat-c2-l2' ? '30m' : '10m') : hasMid ? 'MODIS' : `z ≥ ${effectiveMinZoom}`})`
          : `${spectralTile.index} · ${tierBadge}`,
        subtitle: tierSubtitle,
        left: isWorldGibsNdvi ? 'Sol nu (Beige)' : spectralTile.legend.left,
        mid: isWorldGibsNdvi ? 'Épars' : spectralTile.legend.mid,
        right: isWorldGibsNdvi ? 'Forêt dense' : spectralTile.legend.right,
        meaning: isWorldGibsNdvi
          ? 'Beige = sol nu/aride · Vert clair = végétation éparse · Vert foncé = forêt dense'
          : spectralTile.legend.meaning,
        gradient: isWorldGibsNdvi
          ? 'linear-gradient(to right, #e5d8b8, #c2d68a, #69a84f, #1f6b24, #0a3d14)'
          : spectralTile.legend.gradient,
        zoomAction: belowSensorFloor
          ? {
              label: `Zoomer pour afficher ${spectralTile.index} (z ≥ ${effectiveMinZoom})`,
              targetZoom: effectiveMinZoom,
            }
          : undefined,
      };
    }
    if (overlayMode === 'soil_heatmap' && soilHeatmap) {
      const minPct = soilHeatmap.stats.min !== null ? Math.round(soilHeatmap.stats.min * 100) : 0;
      const maxPct = soilHeatmap.stats.max !== null ? Math.round(soilHeatmap.stats.max * 100) : 100;
      const meanPct = soilHeatmap.stats.mean !== null ? Math.round(soilHeatmap.stats.mean * 100) : 0;
      return {
        title: `Thermique Sol · POWER (${soilHeatmap.param === 'GWETROOT' ? 'Racinaire' : 'Surface'})`,
        subtitle: `${soilHeatmap.date} · Moy ${meanPct}% (${minPct}–${maxPct}%)`,
        left: 'Sec (0%)',
        mid: 'Humide (50%)',
        right: 'Saturé (100%)',
        meaning: 'Rouge = sol sec · Vert = humide · Bleu = saturé en eau',
        gradient: SOIL_HEATMAP_GRADIENT,
      };
    }
    if (!analysis) return null;
    if (overlayMode === 'smap') {
      const isGee = Boolean(analysis.alphaearth_gee.tile_url);
      return {
        title: isGee ? 'AlphaEarth 64D Drift' : 'Humidité Sol · NASA SMAP L4',
        subtitle: isGee ? 'Google Earth Engine' : 'NASA GIBS Composite',
        left: isGee ? 'Stable (0.00)' : 'Aride (0%)',
        mid: isGee ? 'Modéré (0.15)' : 'Modéré (50%)',
        right: isGee ? 'Dérive (0.35+)' : 'Saturé (100%)',
        meaning: isGee
          ? 'Bleu = stable · Vert/Jaune = transition · Rouge = fort changement'
          : 'Brun = sec · Jaune = humidité modérée · Bleu = saturé',
        gradient: isGee
          ? 'linear-gradient(to right, #0f172a, #0284c7, #10b981, #f59e0b, #ef4444)'
          : 'linear-gradient(to right, #7c2d12, #d97706, #eab308, #38bdf8, #1d4ed8)',
      };
    }
    if (overlayMode === 'ndvi') {
      const has250m = Boolean(analysis.alphaearth_gee.ndvi_mid_tile_url);
      const isGibsWorld = zoomTier === 'world' || !has250m;
      return {
        title: !isGibsWorld ? 'Végétation · MODIS NDVI (250m)' : 'Végétation · MODIS NDVI Mensuel',
        subtitle:
          zoomTier === 'world'
            ? has250m
              ? 'NASA GIBS Mensuel · zoomez (z ≥ 5) pour 250m'
              : 'NASA GIBS Global Mensuel'
            : has250m
            ? 'MODIS MOD13Q1 250m (16j) · couverture continue'
            : 'NASA GIBS Global Mensuel',
        left: isGibsWorld ? 'Sol nu (Beige)' : 'Sol nu (-0.10)',
        mid: isGibsWorld ? 'Épars' : 'Épars (0.35)',
        right: isGibsWorld ? 'Forêt dense' : 'Dense (+0.85)',
        meaning: isGibsWorld
          ? 'Beige = sol nu/aride · Vert clair = clairsemé · Vert foncé = forêt dense'
          : 'Rouge = eau/sol nu · Jaune = clairsemé · Vert = forêt dense',
        gradient: isGibsWorld
          ? 'linear-gradient(to right, #e5d8b8, #c2d68a, #69a84f, #1f6b24, #0a3d14)'
          : 'linear-gradient(to right, #a50026, #f46d43, #ffffbf, #66bd63, #006837)',
      };
    }
    if (overlayMode === 'lst') {
      return {
        title: 'Température Surface · MODIS LST',
        subtitle: 'NASA GIBS 8-Day',
        left: '0 °C',
        mid: '22 °C',
        right: '45+ °C',
        meaning: 'Bleu = frais · Jaune = tempéré · Orange/Rouge = forte chaleur',
        gradient: 'linear-gradient(to right, #1d4ed8, #38bdf8, #fde047, #f97316, #dc2626)',
      };
    }
    return null;
  }, [isBiDateActive, biDateCompare, overlayMode, geeExecution, spectralTile, soilHeatmap, analysis, isCompareActive, spectralScope, zoomTier, currentZoom]);

  // Memoized Secondary Legend Metadata (Right Compare Side)
  const compareRightLegend = useMemo<LegendInfo | null>(() => {
    if (isBiDateActive) return null;
    if (!isCompareActive || !compareRightTile) return null;
    const resLabel = compareRightTile.sensor === 'landsat-c2-l2' ? '30m' : '10m';
    const sub =
      compareRightTile.sensor === 'sentinel-1-rtc'
        ? `${compareRightTile.scene_date} · Radar SAR tout-temps`
        : `${compareRightTile.scene_date} · Nuages ${compareRightTile.cloud_cover_pct}%`;
    return {
      title: `Droite · ${compareRightTile.index} (${resLabel})`,
      subtitle: sub,
      left: compareRightTile.legend.left,
      mid: compareRightTile.legend.mid,
      right: compareRightTile.legend.right,
      meaning: compareRightTile.legend.meaning,
      gradient: compareRightTile.legend.gradient,
    };
  }, [isBiDateActive, isCompareActive, compareRightTile]);

  const handleZoomToLevel = useCallback((targetZoom: number) => {
    const map = mapRef.current;
    if (map && isLeafletContainerReady(map)) {
      const c = map.getCenter();
      const isLite =
        typeof document !== 'undefined' && document.documentElement.dataset.perfTier === 'lite';
      if (Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
        map.setView(c, Math.max(2, Math.min(18, targetZoom)), { animate: !isLite });
      }
    }
  }, []);

  const handleRecenter = useCallback(() => {
    if (isGoogleMaps || isGlobe3D) {
      setGmapsRecenterSeq((s) => s + 1);
      return;
    }
    const map = mapRef.current;
    const coords = selectedCoordsRef.current;
    if (map && coords) {
      const dockOffset = deviceShell === 'desktop' && dockOpen ? 200 : 0;
      const isLite =
        typeof document !== 'undefined' && document.documentElement.dataset.perfTier === 'lite';
      moveCameraToPoint(map, coords.lat, coords.lon, 12, dockOffset, isLite, 0.45);
    }
  }, [isGoogleMaps, isGlobe3D, deviceShell, dockOpen]);

  const isPhone = deviceShell === 'phone';
  const shouldHideHud = hideHud || (isPhone && sheetDetent !== 'compact');
  const compactBasemap =
    isPhone ||
    (deviceShell === 'tablet' && landscapeMapPct < 80);

  useEffect(() => {
    if (!phoneRecenterSeq) return;
    handleRecenter();
  }, [phoneRecenterSeq, handleRecenter]);

  // Position HUD cleanly at bottom-left (on phones, aligned horizontally with the circular bottom-right Search button)
  const hudBottomClass =
    isPhone
      ? ''
      : isGoogleMaps
      ? 'bottom-9'
      : 'bottom-3';

  const gmapsTopOffset =
    deviceShell === 'desktop' ? 'top-[68px] left-3' : 'top-[62px] left-2.5';

  const compareLabelTopClass =
    deviceShell === 'desktop' ? 'top-[122px]' : 'top-[116px]';

  const handleMapStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (deviceShell !== 'phone' || sheetDetent !== 'compact') return;
      if ((e.target as HTMLElement)?.closest('button, [role="slider"]')) return;
      stagePointerStartRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    },
    [deviceShell, sheetDetent]
  );

  const handleMapStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (deviceShell !== 'phone' || sheetDetent !== 'compact') return;
      const start = stagePointerStartRef.current;
      if (!start || start.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 6) {
        beginMapInteraction();
      }
    },
    [deviceShell, sheetDetent, beginMapInteraction]
  );

  const handleMapStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (stagePointerStartRef.current?.id === e.pointerId) {
        stagePointerStartRef.current = null;
      }
      if (mapInteractingRef.current) {
        scheduleEndMapInteraction(850);
      }
    },
    [scheduleEndMapInteraction]
  );

  const handleMapStageTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (deviceShell !== 'phone' || sheetDetent !== 'compact') return;
      if (e.touches.length >= 2) {
        beginMapInteraction();
      }
    },
    [deviceShell, sheetDetent, beginMapInteraction]
  );

  const handleMapStageTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length === 0 && mapInteractingRef.current) {
        scheduleEndMapInteraction(850);
      }
    },
    [scheduleEndMapInteraction]
  );

  const handleMapStageWheel = useCallback(() => {
    if (deviceShell !== 'phone' || sheetDetent !== 'compact') return;
    beginMapInteraction();
    scheduleEndMapInteraction(850);
  }, [deviceShell, sheetDetent, beginMapInteraction, scheduleEndMapInteraction]);

  return (
    <>
      <div
        className="absolute inset-0 z-0"
        onPointerDownCapture={handleMapStagePointerDown}
        onPointerMoveCapture={handleMapStagePointerMove}
        onPointerUpCapture={handleMapStagePointerUp}
        onPointerCancelCapture={handleMapStagePointerUp}
        onTouchStartCapture={handleMapStageTouchStart}
        onTouchEndCapture={handleMapStageTouchEnd}
        onWheelCapture={handleMapStageWheel}
      >
        {/* Full-Bleed Leaflet Satellite Canvas (exact 100% viewport bounds — zero overdraw) */}
        <div
          ref={stageRef}
          className={`absolute inset-0 z-0 overflow-hidden bg-[#050811] ${isGoogleMaps || isGlobe3D ? 'hidden' : ''}`}
        >
          <div
            ref={containerRef}
            className="w-full h-full cursor-crosshair"
            aria-label="Carte satellite mondiale interactive — cliquez pour analyser un point"
          />
        </div>

        {/* Full-Bleed WebGL 3D Globe & DEM Terrain Canvas (lazy-loaded only when 3D mode is active) */}
        {isGlobe3D && (
          <React.Suspense
            fallback={
              <div className="absolute inset-0 z-0 bg-[#040812] flex items-center justify-center text-xs text-sky-300">
                Chargement du Globe 3D &amp; relief DEM...
              </div>
            }
          >
            <Globe3DLayer
              basemap={basemap}
              appleSatelliteUrl={appleToken.satelliteUrl}
              appleHybridUrl={appleToken.hybridUrl}
              overlayMode={overlayMode}
              overlayConfig={overlayConfig}
              opacity={opacity}
              lowBandwidth={lowBandwidth}
              initialCenter={(() => {
                if (
                  overlayMode === 'gee' &&
                  geeExecution?.center &&
                  Number.isFinite(geeExecution.center.lat) &&
                  Number.isFinite(geeExecution.center.lon)
                ) {
                  return geeExecution.center;
                }
                if (
                  selectedCoords &&
                  Number.isFinite(selectedCoords.lat) &&
                  Number.isFinite(selectedCoords.lon)
                ) {
                  return { lat: selectedCoords.lat, lon: selectedCoords.lon };
                }
                if (mapRef.current) {
                  try {
                    const c = mapRef.current.getCenter();
                    if (Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
                      return { lat: c.lat, lon: c.lng };
                    }
                  } catch {
                    // Fallback to default coordinates
                  }
                }
                return { lat: 31, lon: -6 };
              })()}
              initialZoom={(() => {
                if (overlayMode === 'gee' && geeExecution?.enable_3d_globe && Number.isFinite(geeExecution.zoom)) {
                  return Math.max(9, Math.min(12, geeExecution.zoom));
                }
                if (mapRef.current) {
                  const z = mapRef.current.getZoom();
                  if (Number.isFinite(z)) return z;
                }
                return 5;
              })()}
              selectedCoords={selectedCoords}
              geeExecution={geeExecution}
              geeExecSeq={geeExecSeq}
              onSelectLocation={onSelectLocation}
              onMapCenterChange={onMapCenterChange}
              onZoomChange={(z) => {
                setCurrentZoom(Math.round(z));
                setZoomTier(zoomToTier(z));
              }}
              recenterSeq={gmapsRecenterSeq}
              topOffsetClass={gmapsTopOffset}
              hideFloatingControls={isPhone}
              externalTerrainEnabled={isPhone ? phoneTerrain3D : undefined}
              externalIsTilted={isPhone ? phoneTilt3D : undefined}
              resetNorthSeq={isPhone ? phoneResetNorthSeq : 0}
            />
          </React.Suspense>
        )}

        {/* Full-Bleed Google Maps Platform Canvas (lazy-loaded only when selected, supports all spectral/GEE overlays natively) */}
        {isGoogleMaps && (
          <React.Suspense fallback={null}>
            <GoogleMapsLayer
              selectedCoords={selectedCoords}
              analysis={analysis}
              savedAnalyses={savedAnalyses}
              overlayMode={overlayMode}
              overlayConfig={overlayConfig}
              opacity={opacity}
              onSelectLocation={onSelectLocation}
              onMapCenterChange={onMapCenterChange}
              onZoomChange={(z) => {
                setCurrentZoom(Math.round(z));
                setZoomTier(zoomToTier(z));
              }}
              topOffsetClass={gmapsTopOffset}
              zoomCommand={{ delta: 0, seq: 0 }}
              recenterSeq={gmapsRecenterSeq}
            />
          </React.Suspense>
        )}
      </div>

      {/* Floating Liquid Glass AOI Polygon & Rectangle Toolbar (desktop/tablet always; phone only while actively drawing) */}
      {!isGoogleMaps && !isGlobe3D && (!isPhone || aoiDrawMode !== 'none') && (
        <AoiFloatingToolbar
          drawMode={aoiDrawMode}
          onChangeDrawMode={onChangeAoiDrawMode}
          draftVertexCount={draftVertices.length}
          onUndoDraftVertex={() => setDraftVertices((prev) => prev.slice(0, -1))}
          onFinishPolygon={() => {
            if (draftVertices.length < 3) return;
            const built = buildAoiPolygonFromRing({
              name: 'Polygone AOI',
              vertices: draftVertices,
              source: 'drawn_polygon',
            });
            setDraftVertices([]);
            onChangeAoiDrawMode('none');
            if (built) onChangeAoi(built);
          }}
          onCancelDraw={() => {
            setDraftVertices([]);
            onChangeAoiDrawMode('none');
          }}
          activeAoi={activeAoi}
          onClearAoi={() => onChangeAoi(null)}
          onImportGeoJsonFile={onImportAoiGeoJson}
          onOpenZonalStats={onOpenAoiPanel}
          topOffsetClass={gmapsTopOffset}
          hidden={shouldHideHud}
        />
      )}

      {/* Interactive Liquid Glass Split-Screen Spectral / Bi-Date Comparison Curtain */}
      {isCompareActive && (
        <div
          className="absolute inset-0 z-[22] pointer-events-none select-none overflow-hidden"
          data-testid="spectral-compare-overlay"
        >
          {isBiDateActive && biDateCompare && (
            <div className="absolute top-[110px] left-1/2 -translate-x-1/2 pointer-events-auto z-30">
              <button
                type="button"
                onClick={onClearBiDateCompare}
                aria-label="Quitter la comparaison Avant / Après"
                className="liquid-glass-label rounded-full px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/15 flex items-center gap-1.5 phi-transition"
              >
                <span>Bi-Date {biDateCompare.index}</span>
                <MorphIcon icon={X} size={13} className="text-rose-300" reducedMotion="user" />
              </button>
            </div>
          )}

          <div
            ref={dividerRef}
            style={{ left: `${splitPct}%` }}
            className="absolute inset-y-0 w-0"
          >
            {/* Vertical Luminous Glass Hairline */}
            <div className="liquid-glass-divider absolute inset-y-0 -left-[1px] w-[2px]" />

            {/* Floating Side Labels Flanking the Curtain */}
            <div
              className={`absolute ${compareLabelTopClass} right-3 liquid-glass-label rounded-xl px-2.5 py-1 flex items-center gap-1.5 whitespace-nowrap phi-transition ${
                splitPct < 14 ? 'opacity-0' : 'opacity-100'
              }`}
            >
              <span className="text-[10px] font-medium text-sky-300">
                {isBiDateActive ? 'Avant' : 'Gauche'}
              </span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="font-mono text-[11px] font-bold text-white">
                {isBiDateActive && biDateCompare
                  ? biDateCompare.beforeDate
                  : spectralTile?.index || compareLeftIndex}
              </span>
            </div>

            <div
              className={`absolute ${compareLabelTopClass} left-3 liquid-glass-label rounded-xl px-2.5 py-1 flex items-center gap-1.5 whitespace-nowrap phi-transition ${
                splitPct > 86 ? 'opacity-0' : 'opacity-100'
              }`}
            >
              <span className="font-mono text-[11px] font-bold text-white">
                {isBiDateActive && biDateCompare
                  ? biDateCompare.afterDate
                  : compareRightTile?.index || compareRightIndex}
              </span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="text-[10px] font-medium text-emerald-300">
                {isBiDateActive ? 'Après' : 'Droite'}
              </span>
            </div>

            {/* Full-Height Draggable Hit Strip + Tactile Liquid Glass Puck */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Curseur de comparaison spectrale gauche et droite"
              aria-orientation="horizontal"
              aria-valuemin={MIN_SPLIT_PCT}
              aria-valuemax={MAX_SPLIT_PCT}
              aria-valuenow={Math.round(splitPct)}
              aria-valuetext={`${Math.round(splitPct)}% à gauche, ${Math.round(100 - splitPct)}% à droite`}
              onPointerDown={handleSplitPointerDown}
              onPointerMove={handleSplitPointerMove}
              onPointerUp={handleSplitPointerUp}
              onPointerCancel={handleSplitPointerUp}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={handleSplitKeyDown}
              style={{ touchAction: 'none' }}
              className="pointer-events-auto absolute inset-y-0 -left-5 w-10 cursor-ew-resize flex items-center justify-center group focus:outline-none"
            >
              <div
                data-dragging={isDraggingSplit ? 'true' : 'false'}
                className={`liquid-glass-handle w-11 h-11 rounded-full flex items-center justify-center text-white ${
                  isDraggingSplit ? 'scale-105' : 'group-hover:scale-105'
                }`}
              >
                <MorphIcon icon={MoveHorizontal} size={18} strokeWidth={2.2} reducedMotion="user" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Left Floating Map Controls & Active Legend HUD */}
      <div
        aria-hidden={shouldHideHud}
        style={
          isPhone
            ? {
                bottom: `calc(${phoneOverlayBottomPx}px + env(safe-area-inset-bottom))`,
                transform: shouldHideHud
                  ? 'translate3d(0, 12px, 0)'
                  : phoneMapInteracting && !phoneLegendExpanded
                  ? `translate3d(0, ${phonePanDropPx}px, 0)`
                  : 'translate3d(0, 0, 0)',
              }
            : undefined
        }
        className={`absolute left-3 ${
          isPhone && phoneLegendExpanded ? 'z-[35]' : 'z-[25]'
        } flex flex-col gap-phi-2 pointer-events-none ${
          isPhone ? 'aq-phone-bar-transition' : 'phi-panel-transition'
        } ${hudBottomClass} ${
          shouldHideHud
            ? isPhone
              ? 'opacity-0 invisible'
              : 'opacity-0 translate-y-3 invisible'
            : isPhone
            ? 'opacity-100 visible'
            : 'opacity-100 translate-y-0 visible'
        }`}
      >
        <MapLegendCard
          legend={activeLegend}
          compareRightLegend={compareRightLegend}
          spectralLoading={
            spectralLoading ||
            (isCompareActive && compareRightLoading) ||
            (overlayMode === 'soil_heatmap' && soilHeatmapLoading) ||
            (overlayMode === 'gee' && geeLoading)
          }
          registerTilesLoadingSetter={registerTilesLoadingSetter}
          loadingLabel={
            overlayMode === 'soil_heatmap' && soilHeatmapLoading
              ? 'Génération de la carte thermique NASA POWER...'
              : overlayMode === 'gee' && geeLoading
              ? 'Exécution du script GEE sur la carte...'
              : undefined
          }
          tileWarning={tileWarning}
          onZoomToLevel={handleZoomToLevel}
          isPhone={isPhone}
          onPhoneExpandChange={setPhoneLegendExpanded}
        />
        {!isPhone && (
          <MapControlsBar
            basemap={basemap}
            viewMode={viewMode}
            onChangeViewMode={(next) => {
              onChangeViewMode(next);
              if (next === '2d') {
                window.setTimeout(safeInvalidateSize, 60);
              }
            }}
            hasSelectedCoords={Boolean(selectedCoords)}
            compactBasemap={compactBasemap}
            onOpenBasemapPicker={undefined}
            onChangeBasemap={onChangeBasemap}
            onRecenter={handleRecenter}
          />
        )}
      </div>
    </>
  );
});
