import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MorphIcon } from 'morphicons/react';
import { Plus, Minus, Compass, Globe, Moon, Map, Layers, ChevronUp } from 'lucide';
import {
  AnalysisResponse,
  BasemapId,
  LiveSpectralTile,
  MapOverlayMode,
  SavedAnalysisDoc,
} from '../types';
import { GoogleMapsLayer } from './GoogleMapsLayer';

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
  spectralLoading: boolean;
}>(({ legend, spectralLoading }) => {
  if (!legend && !spectralLoading) return null;

  return (
    <div className="spatial-panel pointer-events-auto rounded-2xl px-3.5 py-2.5 w-[min(268px,calc(100vw-20px))] space-y-2">
      {spectralLoading ? (
        <div className="flex items-center gap-2.5 text-xs text-sky-300 py-0.5">
          <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping shrink-0" />
          <span className="font-medium">Calcul des tuiles Sentinel-2 en direct...</span>
        </div>
      ) : (
        legend && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
                  <MorphIcon icon={Layers} size={13} className="text-sky-400 shrink-0" reducedMotion="user" />
                  <span className="truncate">{legend.title}</span>
                </div>
                <p className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">{legend.subtitle}</p>
              </div>
            </div>
            <div className="space-y-1">
              <div className="h-2 w-full rounded-full ring-1 ring-white/10" style={{ background: legend.gradient }} />
              <div className="flex justify-between text-[10px] font-mono text-slate-400">
                <span>{legend.left}</span>
                <span>{legend.right}</span>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
});

const MapControlsBar = React.memo<{
  basemap: BasemapId;
  hasSelectedCoords: boolean;
  onChangeBasemap: (id: BasemapId) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
}>(({ basemap, hasSelectedCoords, onChangeBasemap, onZoomIn, onZoomOut, onRecenter }) => {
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
    <div className="flex items-center gap-2 pointer-events-auto">
      {/* Zoom Cluster */}
      <div className="spatial-panel rounded-xl p-1 flex items-center gap-0.5">
        <button
          type="button"
          onClick={onZoomIn}
          aria-label="Zoomer sur la carte"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
        >
          <MorphIcon icon={Plus} size={15} strokeWidth={2.2} reducedMotion="user" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          aria-label="Dézoomer sur la carte"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
        >
          <MorphIcon icon={Minus} size={15} strokeWidth={2.2} reducedMotion="user" />
        </button>
        {hasSelectedCoords && (
          <button
            type="button"
            onClick={onRecenter}
            aria-label="Recentrer sur le point sélectionné"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-sky-400 hover:text-sky-300 hover:bg-sky-400/10 transition-colors"
          >
            <MorphIcon icon={Compass} size={15} strokeWidth={2.2} reducedMotion="user" />
          </button>
        )}
      </div>

      {/* Compact Mobile Basemap Selector Button + Popover (< 640px) */}
      <div ref={mobileMenuRef} className="relative sm:hidden">
        <button
          type="button"
          onClick={() => setMobileBasemapOpen((o) => !o)}
          aria-expanded={mobileBasemapOpen}
          aria-haspopup="menu"
          aria-label="Changer le fond cartographique"
          className={`spatial-panel h-10 px-3 rounded-xl flex items-center gap-2 text-[11px] font-semibold transition-all ${
            mobileBasemapOpen ? 'border-sky-400/50 text-sky-200' : 'text-white'
          }`}
        >
          <MorphIcon icon={basemapIcon} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
          <span className="whitespace-nowrap">{BASEMAPS[basemap].label}</span>
          <MorphIcon
            icon={ChevronUp}
            size={13}
            className={`text-slate-400 transition-transform ${mobileBasemapOpen ? 'rotate-180' : ''}`}
            reducedMotion="user"
          />
        </button>

        {mobileBasemapOpen && (
          <div
            role="menu"
            aria-label="Fonds cartographiques disponibles"
            className="spatial-panel absolute bottom-12 left-0 w-44 rounded-xl p-1.5 flex flex-col gap-0.5 shadow-2xl z-30"
          >
            {BASEMAP_KEYS.map((id) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={basemap === id}
                onClick={() => {
                  onChangeBasemap(id);
                  setMobileBasemapOpen(false);
                }}
                className={`h-9 px-2.5 rounded-lg text-left text-xs font-medium flex items-center justify-between transition-all ${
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

      {/* Desktop/Tablet Basemap Switcher Pill (>= 640px) */}
      <div
        className="spatial-panel rounded-xl p-1 hidden sm:flex items-center gap-1"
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
            className={`h-7 px-2.5 rounded-lg text-[11px] font-medium transition-all ${
              basemap === id
                ? 'bg-white/15 text-white shadow-sm ring-1 ring-white/15'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            {BASEMAPS[id].label}
          </button>
        ))}
      </div>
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
  onSelectLocation: (lat: number, lon: number, name?: string) => void;
  onMapCenterChange?: (lat: number, lon: number) => void;
  dockOpen: boolean;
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
  onSelectLocation,
  onMapCenterChange,
  dockOpen,
}) => {
  const isGoogleMaps = basemap === 'google';
  const [gmapsZoomCmd, setGmapsZoomCmd] = useState({ delta: 0, seq: 0 });
  const [gmapsRecenterSeq, setGmapsRecenterSeq] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const roiCircleRef = useRef<L.Circle | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  const onCenterRef = useRef(onMapCenterChange);
  const selectedCoordsRef = useRef(selectedCoords);

  onSelectRef.current = onSelectLocation;
  onCenterRef.current = onMapCenterChange;
  selectedCoordsRef.current = selectedCoords;

  // Initialize Full-Viewport Map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [28, -5],
      zoom: 3,
      minZoom: 2,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
      preferCanvas: true,
    });

    baseLayerRef.current = L.tileLayer(BASEMAPS.sentinel2.url, {
      attribution: BASEMAPS.sentinel2.attribution,
      maxZoom: 18,
      updateWhenIdle: true,
      keepBuffer: 2,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onSelectRef.current(e.latlng.lat, e.latlng.lng);
    });

    map.on('moveend', () => {
      const c = map.getCenter();
      onCenterRef.current?.(c.lat, c.lng);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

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
      updateWhenIdle: true,
      keepBuffer: 2,
    }).addTo(map);
    baseLayerRef.current.bringToBack();
    setTimeout(() => map.invalidateSize(), 60);
  }, [basemap]);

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

    if (!selectedCoords) return;

    roiCircleRef.current = L.circle([selectedCoords.lat, selectedCoords.lon], {
      radius: analysis?.location.radius_m ?? 2000,
      color: '#38bdf8',
      weight: 1.75,
      dashArray: '6 5',
      fillColor: '#38bdf8',
      fillOpacity: 0.06,
    }).addTo(map);

    markerRef.current = L.circleMarker([selectedCoords.lat, selectedCoords.lon], {
      radius: 8,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#38bdf8',
      fillOpacity: 0.95,
    }).addTo(map);

    const targetZoom = Math.max(map.getZoom(), 11);
    map.flyTo([selectedCoords.lat, selectedCoords.lon], targetZoom, {
      duration: 1.1,
      easeLinearity: 0.25,
    });
  }, [selectedCoords, analysis?.location.radius_m]);

  // Memoize Resolved Satellite Overlay Configuration
  const overlayConfig = useMemo(() => {
    let url: string | null = null;
    let maxNativeZoom = 14;
    let bounds: L.LatLngBoundsExpression | undefined;

    if (overlayMode === 'spectral' && spectralTile?.tile_url) {
      url = spectralTile.tile_url;
      maxNativeZoom = 15;
      if (spectralTile.bbox && spectralTile.bbox.length === 4) {
        const [west, south, east, north] = spectralTile.bbox;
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

    return { url, maxNativeZoom, bounds };
  }, [overlayMode, spectralTile, analysis?.alphaearth_gee]);

  // Mount Active Satellite Overlay Layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (overlayLayerRef.current) {
      overlayLayerRef.current.remove();
      overlayLayerRef.current = null;
    }

    if (overlayConfig.url) {
      overlayLayerRef.current = L.tileLayer(overlayConfig.url, {
        opacity,
        maxNativeZoom: overlayConfig.maxNativeZoom,
        maxZoom: 18,
        updateWhenIdle: true,
        keepBuffer: 2,
        ...(overlayConfig.bounds ? { bounds: overlayConfig.bounds } : {}),
      }).addTo(map);
    }
  }, [overlayConfig]);

  // Smooth opacity updates without re-fetching tiles
  useEffect(() => {
    if (overlayLayerRef.current) {
      overlayLayerRef.current.setOpacity(opacity);
    }
  }, [opacity]);

  // Memoized Active Legend Metadata
  const activeLegend = useMemo<LegendInfo | null>(() => {
    if (overlayMode === 'none') return null;
    if (overlayMode === 'spectral' && spectralTile) {
      return {
        title: `${spectralTile.index} · Sentinel-2 (10m)`,
        subtitle: `${spectralTile.scene_date} · Nuages ${spectralTile.cloud_cover_pct}%`,
        left: spectralTile.legend.left,
        right: spectralTile.legend.right,
        gradient: spectralTile.legend.gradient,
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
  }, [overlayMode, spectralTile, analysis]);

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
      mapRef.current?.flyTo([coords.lat, coords.lon], 12, { duration: 0.9 });
    }
  }, [isGoogleMaps]);

  return (
    <>
      {/* Full-Bleed Interactive Leaflet Satellite Canvas */}
      <div
        ref={containerRef}
        className={`fixed inset-0 z-0 w-full h-full cursor-crosshair ${isGoogleMaps ? 'hidden' : ''}`}
        aria-label="Carte satellite mondiale interactive — cliquez pour analyser un point"
      />

      {/* Full-Bleed Google Maps Platform Canvas (active when Google Maps basemap is selected) */}
      {isGoogleMaps && (
        <GoogleMapsLayer
          selectedCoords={selectedCoords}
          analysis={analysis}
          savedAnalyses={savedAnalyses}
          onSelectLocation={onSelectLocation}
          onMapCenterChange={onMapCenterChange}
          zoomCommand={gmapsZoomCmd}
          recenterSeq={gmapsRecenterSeq}
        />
      )}

      {/* Bottom-Left Floating Map Controls & Active Legend HUD */}
      <div
        className={`fixed left-2.5 sm:left-3 z-[25] flex-col gap-2.5 pointer-events-none transition-all duration-300 ${
          dockOpen
            ? isGoogleMaps
              ? 'hidden md:flex md:bottom-9'
              : 'hidden md:flex md:bottom-4'
            : isGoogleMaps
            ? 'flex bottom-9'
            : 'flex bottom-8 sm:bottom-4'
        }`}
      >
        {!isGoogleMaps && <MapLegendCard legend={activeLegend} spectralLoading={spectralLoading} />}
        <MapControlsBar
          basemap={basemap}
          hasSelectedCoords={Boolean(selectedCoords)}
          onChangeBasemap={onChangeBasemap}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onRecenter={handleRecenter}
        />
      </div>
    </>
  );
});
