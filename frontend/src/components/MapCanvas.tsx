import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MorphIcon } from 'morphicons/react';
import { Plus, Minus, Compass, Globe, Moon, Map, Layers, ChevronUp, MoveHorizontal } from 'lucide';
import {
  AnalysisResponse,
  BasemapId,
  GeeExecutionResult,
  LiveSpectralTile,
  MapOverlayMode,
  SavedAnalysisDoc,
  SoilMoistureHeatmapData,
} from '../types';
const GoogleMapsLayer = React.lazy(() =>
  import('./GoogleMapsLayer').then((m) => ({ default: m.GoogleMapsLayer }))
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

export const BASEMAPS: Record<BasemapId, { label: string; url: string; attribution: string }> = {
  sentinel2: {
    label: 'Sentinel-2',
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
    attribution: 'EOX Sentinel-2 Cloudless',
  },
  esri: {
    label: 'Esri Sat',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Esri World Imagery',
  },
  dark: {
    label: 'Dark',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: 'CartoDB Dark Matter',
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
  right: string;
  gradient: string;
}

const MapLegendCard = React.memo<{
  legend: LegendInfo | null;
  compareRightLegend: LegendInfo | null;
  spectralLoading: boolean;
  tilesLoading?: boolean;
  loadingLabel?: string;
  tileWarning?: string | null;
}>(({ legend, compareRightLegend, spectralLoading, tilesLoading = false, loadingLabel, tileWarning }) => {
  if (!legend && !compareRightLegend && !spectralLoading && !tileWarning) return null;

  return (
    <div className="spatial-panel pointer-events-auto rounded-2xl px-phi-3 py-phi-2 w-[min(276px,calc(100vw-20px))] space-y-phi-2 phi-enter-up">
      {spectralLoading ? (
        <div className="flex items-center gap-2.5 text-xs text-sky-300 py-0.5">
          <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping shrink-0" />
          <span className="font-medium">
            {loadingLabel || 'Calcul des tuiles Sentinel-2 en direct...'}
          </span>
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
                  {tilesLoading && (
                    <span
                      className="w-2 h-2 rounded-full bg-sky-400 animate-ping shrink-0"
                      title="Chargement des tuiles satellites..."
                    />
                  )}
                </div>
                <p className="text-[10px] font-mono text-slate-300 mt-0.5 truncate">{legend.subtitle}</p>
              </div>
              <div className="space-y-1">
                <div className="h-2 w-full rounded-full ring-1 ring-white/20" style={{ background: legend.gradient }} />
                <div className="flex justify-between text-[10px] font-mono text-slate-200">
                  <span>{legend.left}</span>
                  <span>{legend.right}</span>
                </div>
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
                <div className="flex justify-between text-[10px] font-mono text-slate-200">
                  <span>{compareRightLegend.left}</span>
                  <span>{compareRightLegend.right}</span>
                </div>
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
    </div>
  );
});

const MapControlsBar = React.memo<{
  basemap: BasemapId;
  hasSelectedCoords: boolean;
  compactBasemap: boolean;
  onOpenBasemapPicker?: () => void;
  onChangeBasemap: (id: BasemapId) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
}>(({ basemap, hasSelectedCoords, compactBasemap, onOpenBasemapPicker, onChangeBasemap, onZoomIn, onZoomOut, onRecenter }) => {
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

  return (
    <div className="flex items-center gap-phi-2 pointer-events-auto">
      {/* Zoom Cluster */}
      <div className="spatial-panel rounded-xl p-1 flex items-center gap-0.5">
        <button
          type="button"
          onClick={onZoomIn}
          aria-label="Zoomer sur la carte"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 phi-transition"
        >
          <MorphIcon icon={Plus} size={15} strokeWidth={2.2} reducedMotion="user" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          aria-label="Dézoomer sur la carte"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 phi-transition"
        >
          <MorphIcon icon={Minus} size={15} strokeWidth={2.2} reducedMotion="user" />
        </button>
        {hasSelectedCoords && (
          <button
            type="button"
            onClick={onRecenter}
            aria-label="Recentrer sur le point sélectionné"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-sky-400 hover:text-sky-300 hover:bg-sky-400/10 phi-transition"
          >
            <MorphIcon icon={Compass} size={15} strokeWidth={2.2} reducedMotion="user" />
          </button>
        )}
      </div>

      {/* Compact Basemap Selector: delegates to native PhoneBasemapSheet on Phone, or popover on Tablet */}
      {compactBasemap ? (
        <div ref={mobileMenuRef} className="relative">
          <button
            type="button"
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
            className={`spatial-panel h-10 px-phi-3 rounded-xl flex items-center gap-phi-2 text-[11px] font-semibold phi-transition ${
              mobileBasemapOpen ? 'border-sky-400/50 text-sky-200' : 'text-white'
            }`}
          >
            <MorphIcon icon={basemapIcon} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
            <span className="whitespace-nowrap">{BASEMAPS[basemap].label}</span>
            <MorphIcon
              icon={ChevronUp}
              size={13}
              className={`text-slate-400 phi-transition ${mobileBasemapOpen ? 'rotate-180' : ''}`}
              reducedMotion="user"
            />
          </button>

          {!onOpenBasemapPicker && (
            <div
              role="menu"
              aria-label="Fonds cartographiques disponibles"
              aria-hidden={!mobileBasemapOpen}
              className={`spatial-panel absolute bottom-12 left-0 w-44 rounded-xl p-phi-1 flex flex-col gap-0.5 shadow-2xl z-30 phi-menu-transition ${
                mobileBasemapOpen
                  ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto visible'
                  : 'opacity-0 scale-95 translate-y-2 pointer-events-none invisible'
              }`}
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
                  className={`h-9 px-2.5 rounded-lg text-left text-phi-caption font-medium flex items-center justify-between phi-transition ${
                    basemap === id
                      ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-400/35'
                      : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <span>{BASEMAPS[id].label}</span>
                  {basemap === id && <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Desktop Basemap Switcher Pill */
        <div
          className="spatial-panel rounded-xl p-1 flex items-center gap-1"
          role="group"
          aria-label="Fond cartographique"
        >
          <span className="px-1.5 text-slate-400 flex items-center">
            <MorphIcon icon={basemapIcon} size={13} reducedMotion="user" />
          </span>
          {BASEMAP_KEYS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeBasemap(id)}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-medium phi-transition whitespace-nowrap ${
                basemap === id
                  ? 'bg-white/15 text-white shadow-sm ring-1 ring-white/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
              }`}
            >
              {BASEMAPS[id].label}
            </button>
          ))}
        </div>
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
  overlayMode: MapOverlayMode;
  opacity: number;
  spectralTile: LiveSpectralTile | null;
  spectralLoading: boolean;
  spectralScope: SpectralScope;
  spectralScopeSeq?: number;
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
  dockOpen: boolean;
  deviceShell: DeviceShell;
  viewportMode: ViewportMode;
  sheetDetent: SheetDetent;
  landscapeMapPct: number;
  hideHud?: boolean;
  onOpenBasemapPicker?: () => void;
}

export const MapCanvas: React.FC<Props> = React.memo(({
  selectedCoords,
  analysis,
  savedAnalyses,
  basemap,
  onChangeBasemap,
  overlayMode,
  opacity,
  spectralTile,
  spectralLoading,
  spectralScope,
  spectralScopeSeq = 0,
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
  dockOpen,
  deviceShell,
  viewportMode,
  sheetDetent,
  landscapeMapPct,
  hideHud = false,
  onOpenBasemapPicker,
}) => {
  const isGoogleMaps = basemap === 'google';
  const isCompareActive = compareMode && overlayMode === 'spectral' && !isGoogleMaps;
  const isZoneScope = spectralScope === 'zone' && overlayMode === 'spectral' && !isGoogleMaps;

  const [tileWarning, setTileWarning] = useState<string | null>(null);
  const [tilesLoading, setTilesLoading] = useState(false);

  const [gmapsZoomCmd, setGmapsZoomCmd] = useState({ delta: 0, seq: 0 });
  const [gmapsRecenterSeq, setGmapsRecenterSeq] = useState(0);
  const [splitPct, setSplitPct] = useState<number>(DEFAULT_SPLIT_PCT);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const splitPctRef = useRef<number>(DEFAULT_SPLIT_PCT);
  const rafIdRef = useRef<number | null>(null);
  const clipRafRef = useRef<number | null>(null);

  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayWorldLayerRef = useRef<L.TileLayer | null>(null);
  const overlayBaseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayerRef = useRef<L.TileLayer | null>(null);
  const soilHeatmapLayerRef = useRef<L.ImageOverlay | null>(null);
  const compareRightWorldLayerRef = useRef<L.TileLayer | null>(null);
  const compareRightBaseLayerRef = useRef<L.TileLayer | null>(null);
  const compareRightLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const roiCircleRef = useRef<L.Circle | null>(null);
  const lastFlownCoordsKeyRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  const onCenterRef = useRef(onMapCenterChange);
  const selectedCoordsRef = useRef(selectedCoords);
  const isCompareActiveRef = useRef(isCompareActive);
  const isZoneScopeRef = useRef(isZoneScope);
  const zoneRadiusMRef = useRef<number>(Math.max(analysis?.location.radius_m ?? 2000, 2200));

  onSelectRef.current = onSelectLocation;
  onCenterRef.current = onMapCenterChange;
  selectedCoordsRef.current = selectedCoords;
  isCompareActiveRef.current = isCompareActive;
  isZoneScopeRef.current = isZoneScope;
  zoneRadiusMRef.current = Math.max(analysis?.location.radius_m ?? 2000, 2200);

  // Apply GPU-composited clip-path polygons to Left & Right Leaflet tile layers and circular Zone mask on pane
  const applySplitClip = useCallback(() => {
    const map = mapRef.current;
    const leftWorldContainer = overlayWorldLayerRef.current?.getContainer() ?? null;
    const leftBaseContainer = overlayBaseLayerRef.current?.getContainer() ?? null;
    const leftContainer = overlayLayerRef.current?.getContainer() ?? null;
    const rightWorldContainer = compareRightWorldLayerRef.current?.getContainer() ?? null;
    const rightBaseContainer = compareRightBaseLayerRef.current?.getContainer() ?? null;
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
      if (leftContainer) leftContainer.style.clipPath = '';
      if (rightWorldContainer) rightWorldContainer.style.clipPath = '';
      if (rightBaseContainer) rightBaseContainer.style.clipPath = '';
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
    if (leftContainer) leftContainer.style.clipPath = leftClipPath;
    if (rightWorldContainer) rightWorldContainer.style.clipPath = rightClipPath;
    if (rightBaseContainer) rightBaseContainer.style.clipPath = rightClipPath;
    if (rightContainer) rightContainer.style.clipPath = rightClipPath;
  }, []);

  // Initialize Full-Viewport Fluid Leaflet Map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [28, -5],
      zoom: 3,
      minZoom: 2,
      maxZoom: 18,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 90,
      inertia: true,
      inertiaDeceleration: 2400,
      fadeAnimation: true,
      zoomAnimation: true,
      markerZoomAnimation: true,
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

    baseLayerRef.current = L.tileLayer(BASEMAPS.sentinel2.url, {
      attribution: BASEMAPS.sentinel2.attribution,
      maxZoom: 18,
      updateWhenIdle: false,
      updateWhenZooming: false,
      keepBuffer: 2,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const wrapped = e.latlng.wrap();
      onSelectRef.current(wrapped.lat, wrapped.lng);
    });

    map.on('moveend', () => {
      const c = map.getCenter().wrap();
      onCenterRef.current?.(c.lat, c.lng);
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
  }, []);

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

  // Switch Basemap (Leaflet layers only)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || basemap === 'google') return;
    if (baseLayerRef.current) baseLayerRef.current.remove();
    const cfg = BASEMAPS[basemap];
    if (!cfg.url) return;
    baseLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
      updateWhenIdle: false,
      updateWhenZooming: false,
      keepBuffer: 2,
    }).addTo(map);
    baseLayerRef.current.bringToBack();
    const timer = window.setTimeout(safeInvalidateSize, 60);
    return () => {
      window.clearTimeout(timer);
    };
  }, [basemap, safeInvalidateSize]);

  // Keep Leaflet tile grid synchronized whenever shell mode or Golden Ratio split changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || basemap === 'google') return;
    const t1 = window.setTimeout(safeInvalidateSize, 50);
    const t2 = window.setTimeout(safeInvalidateSize, 240);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [deviceShell, viewportMode, landscapeMapPct, basemap, safeInvalidateSize]);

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
      map.flyTo([selectedCoords.lat, selectedCoords.lon], targetZoom, {
        duration: 0.85,
        easeLinearity: 0.2,
      });
    }
  }, [selectedCoords, analysis?.location.radius_m, isZoneScope]);

  // Memoize Resolved Primary (Left) Satellite Overlay Configuration
  const overlayConfig = useMemo(() => {
    let url: string | null = null;
    let mosaicUrl: string | null = null;
    let globalMidUrl: string | null = null;
    let globalWorldUrl: string | null = null;
    let maxNativeZoom = 14;
    let bounds: L.LatLngBoundsExpression | undefined;

    if (overlayMode === 'spectral' && spectralTile?.tile_url) {
      url = spectralTile.tile_url;
      if (spectralScope === 'map') {
        mosaicUrl = spectralTile.mosaic_tile_url ?? null;
        globalMidUrl = spectralTile.global_mid_tile_url ?? null;
        globalWorldUrl = spectralTile.global_world_tile_url ?? null;
      }
      maxNativeZoom = 15;
      if (spectralTile.bbox && spectralTile.bbox.length === 4) {
        const [west, south, east, north] = spectralTile.bbox;
        bounds = [
          [south, west],
          [north, east],
        ];
      }
    } else if (overlayMode === 'gee' && geeExecution?.tile_url) {
      url = geeExecution.tile_url;
      if (spectralScope === 'map') {
        mosaicUrl = geeExecution.mosaic_tile_url ?? null;
        globalMidUrl = geeExecution.global_mid_tile_url ?? null;
        globalWorldUrl = geeExecution.global_world_tile_url ?? null;
      }
      maxNativeZoom = geeExecution.max_native_zoom || 15;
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
      url = analysis.alphaearth_gee.ndwi_tile_url || analysis.alphaearth_gee.ndvi_tile_url;
      maxNativeZoom = analysis.alphaearth_gee.ndwi_tile_url ? 15 : 9;
    } else if (overlayMode === 'lst' && analysis?.alphaearth_gee) {
      url = analysis.alphaearth_gee.lst_tile_url;
      maxNativeZoom = 7;
    }

    return { url, mosaicUrl, globalMidUrl, globalWorldUrl, maxNativeZoom, bounds };
  }, [overlayMode, spectralTile, spectralScope, geeExecution, analysis?.alphaearth_gee]);

  // Memoize Secondary (Right) Compare Overlay Configuration
  const compareRightConfig = useMemo(() => {
    if (!isCompareActive || !compareRightTile?.tile_url) {
      return {
        url: null as string | null,
        mosaicUrl: null as string | null,
        globalMidUrl: null as string | null,
        globalWorldUrl: null as string | null,
        maxNativeZoom: 15,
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
      maxNativeZoom: 15,
      bounds,
    };
  }, [isCompareActive, compareRightTile, spectralScope]);

  // Mount Primary (Left) Satellite Overlay — Worldwide 3-tier Pyramid in Carte complète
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
        loadTimeout = window.setTimeout(() => setTilesLoading(false), 6000);
      });
      layer.on('load', () => {
        if (loadTimeout !== null) window.clearTimeout(loadTimeout);
        setTilesLoading(false);
      });
      layer.on('tileerror', () => {
        errHits += 1;
        if (errHits === 3) {
          setTileWarning('Certaines tuiles satellites sont indisponibles sur cette zone.');
        }
      });
    };

    const isSpectralOrGee = overlayMode === 'spectral' || overlayMode === 'gee';
    const hasGlobalTiers = Boolean(overlayConfig.mosaicUrl || overlayConfig.globalMidUrl);

    if (hasGlobalTiers && isSpectralOrGee) {
      // Tier 3 (z=2..4.5): NASA GIBS Global Overview (all continents)
      if (overlayConfig.globalWorldUrl) {
        const worldLayer = L.tileLayer(overlayConfig.globalWorldUrl, {
          pane: 'spectralScopePane',
          opacity,
          minZoom: 2,
          maxNativeZoom: 4,
          maxZoom: 4.5,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
        }).addTo(map);
        overlayWorldLayerRef.current = worldLayer;
      }

      // Tier 2 (z=4.75..8.75): Planetary Computer MODIS 500m BRDF Global Multi-Index Mosaic
      if (overlayConfig.globalMidUrl) {
        const midLayer = L.tileLayer(overlayConfig.globalMidUrl, {
          pane: 'spectralScopePane',
          opacity,
          minZoom: overlayConfig.globalWorldUrl ? 4.75 : 2,
          maxNativeZoom: 8,
          maxZoom: overlayConfig.mosaicUrl ? 8.75 : 18,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
        }).addTo(map);
        attachErrorTracker(midLayer);
        overlayBaseLayerRef.current = midLayer;
      } else if (overlayConfig.url) {
        const sceneUnderlay = L.tileLayer(overlayConfig.url, {
          pane: 'spectralBasePane',
          opacity,
          maxNativeZoom: overlayConfig.maxNativeZoom,
          maxZoom: 8.75,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
          ...(overlayConfig.bounds ? { bounds: overlayConfig.bounds } : {}),
        }).addTo(map);
        overlayBaseLayerRef.current = sceneUnderlay;
      }

      // Tier 1 (z=9..18): Planetary Computer Sentinel-2 L2A 10m Global Cloudless Mosaic
      if (overlayConfig.mosaicUrl) {
        const mosaicLayer = L.tileLayer(overlayConfig.mosaicUrl, {
          pane: 'spectralScopePane',
          opacity,
          minZoom: 9,
          maxNativeZoom: 14,
          maxZoom: 18,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
        }).addTo(map);
        attachErrorTracker(mosaicLayer);
        overlayLayerRef.current = mosaicLayer;
      }
      applySplitClip();
    } else if (overlayConfig.url) {
      const layer = L.tileLayer(overlayConfig.url, {
        pane: isSpectralOrGee ? 'spectralScopePane' : 'overlayPane',
        opacity,
        maxNativeZoom: overlayConfig.maxNativeZoom,
        maxZoom: 18,
        updateWhenIdle: true,
        updateWhenZooming: false,
        keepBuffer: 1,
        ...(overlayConfig.bounds ? { bounds: overlayConfig.bounds } : {}),
      }).addTo(map);
      attachErrorTracker(layer);
      overlayLayerRef.current = layer;
      applySplitClip();
    }

    return () => {
      if (loadTimeout !== null) window.clearTimeout(loadTimeout);
    };
  }, [overlayConfig, overlayMode, applySplitClip]);

  // Mount Secondary (Right) Spectral Compare Layer — Worldwide 3-tier Pyramid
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
    if (compareRightLayerRef.current) {
      compareRightLayerRef.current.remove();
      compareRightLayerRef.current = null;
    }

    const hasGlobalRight = Boolean(compareRightConfig.mosaicUrl || compareRightConfig.globalMidUrl);
    if (hasGlobalRight) {
      if (compareRightConfig.globalWorldUrl) {
        compareRightWorldLayerRef.current = L.tileLayer(compareRightConfig.globalWorldUrl, {
          pane: 'spectralScopePane',
          opacity,
          minZoom: 2,
          maxNativeZoom: 4,
          maxZoom: 4.5,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
        }).addTo(map);
      }

      if (compareRightConfig.globalMidUrl) {
        compareRightBaseLayerRef.current = L.tileLayer(compareRightConfig.globalMidUrl, {
          pane: 'spectralScopePane',
          opacity,
          minZoom: compareRightConfig.globalWorldUrl ? 4.75 : 2,
          maxNativeZoom: 8,
          maxZoom: compareRightConfig.mosaicUrl ? 8.75 : 18,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
        }).addTo(map);
      } else if (compareRightConfig.url) {
        compareRightBaseLayerRef.current = L.tileLayer(compareRightConfig.url, {
          pane: 'spectralBasePane',
          opacity,
          maxNativeZoom: compareRightConfig.maxNativeZoom,
          maxZoom: 8.75,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
          ...(compareRightConfig.bounds ? { bounds: compareRightConfig.bounds } : {}),
        }).addTo(map);
      }

      if (compareRightConfig.mosaicUrl) {
        compareRightLayerRef.current = L.tileLayer(compareRightConfig.mosaicUrl, {
          pane: 'spectralScopePane',
          opacity,
          minZoom: 9,
          maxNativeZoom: 14,
          maxZoom: 18,
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 1,
        }).addTo(map);
      }
      applySplitClip();
    } else if (compareRightConfig.url) {
      const layer = L.tileLayer(compareRightConfig.url, {
        pane: 'spectralScopePane',
        opacity,
        maxNativeZoom: compareRightConfig.maxNativeZoom,
        maxZoom: 18,
        updateWhenIdle: true,
        updateWhenZooming: false,
        keepBuffer: 1,
        ...(compareRightConfig.bounds ? { bounds: compareRightConfig.bounds } : {}),
      }).addTo(map);
      compareRightLayerRef.current = layer;
      applySplitClip();
    }
  }, [compareRightConfig, applySplitClip]);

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
      map.off('zoom', onMapTransform);
      map.off('zoomend', onMapTransform);
      map.off('viewreset', onMapTransform);
      map.off('resize', onMapTransform);
    };
  }, [isCompareActive, isZoneScope, applySplitClip]);

  // Frame camera smoothly when switching between Zone sélectionnée and Carte complète
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (isZoneScope) {
      const coords = selectedCoordsRef.current;
      if (coords && map.getZoom() < 12) {
        map.flyTo([coords.lat, coords.lon], 12.25, { duration: 0.75, easeLinearity: 0.2 });
      }
      applySplitClip();
      return;
    }

    // Switching back from tight Zone sélectionnée zoom (> 10.75) releases to wide regional mosaic (9.25),
    // while continent/world zoom levels (<= 10.75) stay where the user is looking globally.
    if (overlayMode === 'spectral' && spectralScope === 'map' && spectralTile) {
      const z = map.getZoom();
      if (z > 10.75) {
        const center = map.getCenter();
        map.flyTo([center.lat, center.lng], 9.25, { duration: 0.85, easeLinearity: 0.2 });
      }
      applySplitClip();
    }
  }, [isZoneScope, overlayMode, spectralScope, spectralScopeSeq, spectralTile?.scene_id, applySplitClip]);

  // Frame camera smoothly onto executed GEE script location
  useEffect(() => {
    const map = mapRef.current;
    if (!map || overlayMode !== 'gee' || !geeExecution) return;
    map.flyTo(
      [geeExecution.center.lat, geeExecution.center.lon],
      Math.max(geeExecution.mosaic_tile_url ? 9.25 : 6, geeExecution.zoom),
      { duration: 0.85, easeLinearity: 0.2 }
    );
  }, [overlayMode, geeExecSeq, geeExecution]);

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
      map.flyTo([centerLat, centerLon], 7.0, { duration: 0.8, easeLinearity: 0.2 });
    }
  }, [overlayMode, soilHeatmap?.bbox[0], soilHeatmap?.bbox[1]]);

  // Smooth opacity updates without re-fetching tiles
  useEffect(() => {
    if (overlayWorldLayerRef.current) overlayWorldLayerRef.current.setOpacity(opacity);
    if (overlayBaseLayerRef.current) overlayBaseLayerRef.current.setOpacity(opacity);
    if (overlayLayerRef.current) overlayLayerRef.current.setOpacity(opacity);
    if (soilHeatmapLayerRef.current) soilHeatmapLayerRef.current.setOpacity(opacity);
    if (compareRightWorldLayerRef.current) compareRightWorldLayerRef.current.setOpacity(opacity);
    if (compareRightBaseLayerRef.current) compareRightBaseLayerRef.current.setOpacity(opacity);
    if (compareRightLayerRef.current) compareRightLayerRef.current.setOpacity(opacity);
  }, [opacity]);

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
    if (overlayMode === 'none') return null;
    if (overlayMode === 'gee' && geeExecution) {
      return {
        title: `GEE · ${geeExecution.layer_name}`,
        subtitle: `${geeExecution.dataset_id} · ${geeExecution.scene_date}`,
        left: String(geeExecution.min),
        right: String(geeExecution.max),
        gradient: geeExecution.gradient,
      };
    }
    if (overlayMode === 'spectral' && spectralTile) {
      const scopeTag = spectralScope === 'zone' ? 'Zone ciblée' : 'Carte complète';
      return {
        title: isCompareActive
          ? `Gauche · ${spectralTile.index} (10m)`
          : `${spectralTile.index} · Sentinel-2 (10m)`,
        subtitle: `${spectralTile.scene_date} · ${spectralTile.cloud_cover_pct}% nuages · ${scopeTag}`,
        left: spectralTile.legend.left,
        right: spectralTile.legend.right,
        gradient: spectralTile.legend.gradient,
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
        right: 'Saturé (100%)',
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
        right: isGee ? 'Dérive (0.35+)' : 'Saturé (100%)',
        gradient: isGee
          ? 'linear-gradient(to right, #0f172a, #0284c7, #10b981, #f59e0b, #ef4444)'
          : 'linear-gradient(to right, #7c2d12, #d97706, #eab308, #38bdf8, #1d4ed8)',
      };
    }
    if (overlayMode === 'ndvi') {
      return {
        title: 'Végétation · MODIS NDVI 8j',
        subtitle: 'NASA GIBS Global',
        left: 'Sol nu (0)',
        right: 'Dense (1.0)',
        gradient: 'linear-gradient(to right, #7c2d12, #d97706, #fef08a, #22c55e, #15803d)',
      };
    }
    if (overlayMode === 'lst') {
      return {
        title: 'Température Surface · MODIS LST',
        subtitle: 'NASA GIBS 8-Day',
        left: '0 °C',
        right: '45+ °C',
        gradient: 'linear-gradient(to right, #1d4ed8, #38bdf8, #fde047, #f97316, #dc2626)',
      };
    }
    return null;
  }, [overlayMode, geeExecution, spectralTile, soilHeatmap, analysis, isCompareActive, spectralScope]);

  // Memoized Secondary Legend Metadata (Right Compare Side)
  const compareRightLegend = useMemo<LegendInfo | null>(() => {
    if (!isCompareActive || !compareRightTile) return null;
    return {
      title: `Droite · ${compareRightTile.index} (10m)`,
      subtitle: `${compareRightTile.scene_date} · Nuages ${compareRightTile.cloud_cover_pct}%`,
      left: compareRightTile.legend.left,
      right: compareRightTile.legend.right,
      gradient: compareRightTile.legend.gradient,
    };
  }, [isCompareActive, compareRightTile]);

  const handleZoomIn = useCallback(() => {
    if (isGoogleMaps) {
      setGmapsZoomCmd((prev) => ({ delta: 1, seq: prev.seq + 1 }));
      return;
    }
    mapRef.current?.zoomIn();
  }, [isGoogleMaps]);

  const handleZoomOut = useCallback(() => {
    if (isGoogleMaps) {
      setGmapsZoomCmd((prev) => ({ delta: -1, seq: prev.seq + 1 }));
      return;
    }
    mapRef.current?.zoomOut();
  }, [isGoogleMaps]);

  const handleRecenter = useCallback(() => {
    if (isGoogleMaps) {
      setGmapsRecenterSeq((s) => s + 1);
      return;
    }
    const coords = selectedCoordsRef.current;
    if (coords) {
      mapRef.current?.flyTo([coords.lat, coords.lon], 12, { duration: 0.85, easeLinearity: 0.2 });
    }
  }, [isGoogleMaps]);

  const shouldHideHud = hideHud || (deviceShell === 'phone' && sheetDetent !== 'compact');
  const compactBasemap =
    deviceShell === 'phone' ||
    (deviceShell === 'tablet' && landscapeMapPct < 80);

  // Position HUD cleanly above Leaflet/Google attribution AND above the Phone zone summary banner
  const hudBottomClass =
    deviceShell === 'phone'
      ? selectedCoords
        ? 'bottom-[96px]'
        : isGoogleMaps
        ? 'bottom-10'
        : 'bottom-8'
      : deviceShell === 'tablet'
      ? isGoogleMaps
        ? 'bottom-9'
        : 'bottom-7'
      : isGoogleMaps
      ? 'bottom-9'
      : 'bottom-4';

  const gmapsTopOffset =
    deviceShell === 'desktop' ? 'top-[68px] left-3' : 'top-[62px] left-2.5';

  const compareLabelTopClass =
    deviceShell === 'desktop' ? 'top-[74px]' : 'top-[68px]';

  return (
    <>
      {/* Full-Bleed Leaflet Satellite Canvas (exact 100% viewport bounds — zero overdraw) */}
      <div
        ref={stageRef}
        className={`absolute inset-0 z-0 overflow-hidden bg-[#050811] ${isGoogleMaps ? 'hidden' : ''}`}
      >
        <div
          ref={containerRef}
          className="w-full h-full cursor-crosshair"
          aria-label="Carte satellite mondiale interactive — cliquez pour analyser un point"
        />
      </div>

      {/* Full-Bleed Google Maps Platform Canvas (lazy-loaded only when selected) */}
      {isGoogleMaps && (
        <React.Suspense fallback={null}>
          <GoogleMapsLayer
            selectedCoords={selectedCoords}
            analysis={analysis}
            savedAnalyses={savedAnalyses}
            onSelectLocation={onSelectLocation}
            onMapCenterChange={onMapCenterChange}
            topOffsetClass={gmapsTopOffset}
            zoomCommand={gmapsZoomCmd}
            recenterSeq={gmapsRecenterSeq}
          />
        </React.Suspense>
      )}

      {/* Interactive Liquid Glass Split-Screen Spectral Comparison Curtain */}
      {isCompareActive && (
        <div
          className="absolute inset-0 z-[22] pointer-events-none select-none overflow-hidden"
          data-testid="spectral-compare-overlay"
        >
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
              <span className="text-[10px] font-medium text-sky-300">Gauche</span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="font-mono text-[11px] font-bold text-white">
                {spectralTile?.index || compareLeftIndex}
              </span>
            </div>

            <div
              className={`absolute ${compareLabelTopClass} left-3 liquid-glass-label rounded-xl px-2.5 py-1 flex items-center gap-1.5 whitespace-nowrap phi-transition ${
                splitPct > 86 ? 'opacity-0' : 'opacity-100'
              }`}
            >
              <span className="font-mono text-[11px] font-bold text-white">
                {compareRightTile?.index || compareRightIndex}
              </span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="text-[10px] font-medium text-emerald-300">Droite</span>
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
              aria-valuetext={`${Math.round(splitPct)}% ${spectralTile?.index || compareLeftIndex} à gauche, ${Math.round(100 - splitPct)}% ${compareRightTile?.index || compareRightIndex} à droite`}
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
        className={`absolute left-2.5 sm:left-3 z-[25] flex flex-col gap-phi-2 pointer-events-none phi-panel-transition ${hudBottomClass} ${
          shouldHideHud ? 'opacity-0 translate-y-3 invisible' : 'opacity-100 translate-y-0 visible'
        }`}
      >
        {!isGoogleMaps && (
          <MapLegendCard
            legend={activeLegend}
            compareRightLegend={compareRightLegend}
            spectralLoading={
              spectralLoading ||
              (isCompareActive && compareRightLoading) ||
              (overlayMode === 'soil_heatmap' && soilHeatmapLoading) ||
              (overlayMode === 'gee' && geeLoading)
            }
            tilesLoading={tilesLoading}
            loadingLabel={
              overlayMode === 'soil_heatmap' && soilHeatmapLoading
                ? 'Génération de la carte thermique NASA POWER...'
                : overlayMode === 'gee' && geeLoading
                ? 'Exécution du script GEE sur la carte...'
                : undefined
            }
            tileWarning={tileWarning}
          />
        )}
        <MapControlsBar
          basemap={basemap}
          hasSelectedCoords={Boolean(selectedCoords)}
          compactBasemap={compactBasemap}
          onOpenBasemapPicker={deviceShell === 'phone' ? onOpenBasemapPicker : undefined}
          onChangeBasemap={onChangeBasemap}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onRecenter={handleRecenter}
        />
      </div>

      {/* Unrotated Static Attribution Footer */}
      {!isGoogleMaps && (
        <div
          className={`leaflet-control-attribution fixed bottom-0 right-0 z-[15] pointer-events-auto ${
            deviceShell === 'phone' ? 'mb-[60px]' : ''
          }`}
        >
          <a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">
            Leaflet
          </a>{' '}
          | {BASEMAPS[basemap].attribution}
        </div>
      )}
    </>
  );
});
