import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MorphIcon } from 'morphicons/react';
import { Plus, Minus, Compass, Globe, Moon, Map, Layers } from 'lucide';
import { AnalysisResponse, BasemapId, LiveSpectralTile, MapOverlayMode } from '../types';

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
};

interface Props {
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  analysis: AnalysisResponse | null;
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

export const MapCanvas: React.FC<Props> = ({
  selectedCoords,
  analysis,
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
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const roiCircleRef = useRef<L.Circle | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  const onCenterRef = useRef(onMapCenterChange);

  onSelectRef.current = onSelectLocation;
  onCenterRef.current = onMapCenterChange;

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
    });

    baseLayerRef.current = L.tileLayer(BASEMAPS.sentinel2.url, {
      attribution: BASEMAPS.sentinel2.attribution,
      maxZoom: 18,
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

  // Switch Basemap
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (baseLayerRef.current) baseLayerRef.current.remove();
    const cfg = BASEMAPS[basemap];
    baseLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
    }).addTo(map);
    baseLayerRef.current.bringToBack();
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

  // Resolve & Mount Active Satellite Overlay Layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (overlayLayerRef.current) {
      overlayLayerRef.current.remove();
      overlayLayerRef.current = null;
    }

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

    if (url) {
      overlayLayerRef.current = L.tileLayer(url, {
        opacity,
        maxNativeZoom,
        maxZoom: 18,
        ...(bounds ? { bounds } : {}),
      }).addTo(map);
    }
  }, [overlayMode, spectralTile?.tile_url, analysis?.alphaearth_gee]);

  // Smooth opacity updates without re-fetching tiles
  useEffect(() => {
    if (overlayLayerRef.current) {
      overlayLayerRef.current.setOpacity(opacity);
    }
  }, [opacity]);

  // Build Active Legend Metadata
  const activeLegend = (() => {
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
  })();

  const basemapIcon = basemap === 'dark' ? Moon : basemap === 'osm' ? Map : Globe;

  return (
    <>
      {/* Full-Bleed Interactive Map Canvas */}
      <div
        ref={containerRef}
        className="fixed inset-0 z-0 w-full h-full cursor-crosshair"
        aria-label="Carte satellite mondiale interactive — cliquez pour analyser un point"
      />

      {/* Bottom-Left Floating Map Controls & Active Legend HUD */}
      <div
        className={`fixed left-3 z-20 flex flex-col gap-2.5 pointer-events-none transition-all duration-300 ${
          dockOpen ? 'bottom-[65dvh] md:bottom-4' : 'bottom-4'
        }`}
      >
        {/* Active Spectral / Satellite Legend Card */}
        {(activeLegend || spectralLoading) && (
          <div className="spatial-panel pointer-events-auto rounded-2xl px-3.5 py-2.5 w-[268px] space-y-2">
            {spectralLoading ? (
              <div className="flex items-center gap-2.5 text-xs text-sky-300 py-0.5">
                <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping shrink-0" />
                <span className="font-medium">Calcul des tuiles Sentinel-2 en direct...</span>
              </div>
            ) : (
              activeLegend && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
                        <MorphIcon icon={Layers} size={13} className="text-sky-400 shrink-0" reducedMotion="user" />
                        <span className="truncate">{activeLegend.title}</span>
                      </div>
                      <p className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">{activeLegend.subtitle}</p>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 w-full rounded-full ring-1 ring-white/10" style={{ background: activeLegend.gradient }} />
                    <div className="flex justify-between text-[10px] font-mono text-slate-400">
                      <span>{activeLegend.left}</span>
                      <span>{activeLegend.right}</span>
                    </div>
                  </div>
                </>
              )
            )}
          </div>
        )}

        {/* Compact Basemap Pill + Zoom Controls */}
        <div className="flex items-center gap-2 pointer-events-auto">
          {/* Zoom Cluster */}
          <div className="spatial-panel rounded-xl p-1 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              aria-label="Zoomer sur la carte"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <MorphIcon icon={Plus} size={15} strokeWidth={2.2} reducedMotion="user" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              aria-label="Dézoomer sur la carte"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <MorphIcon icon={Minus} size={15} strokeWidth={2.2} reducedMotion="user" />
            </button>
            {selectedCoords && (
              <button
                type="button"
                onClick={() => mapRef.current?.flyTo([selectedCoords.lat, selectedCoords.lon], 12, { duration: 0.9 })}
                aria-label="Recentrer sur le point sélectionné"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-sky-400 hover:text-sky-300 hover:bg-sky-400/10 transition-colors"
              >
                <MorphIcon icon={Compass} size={15} strokeWidth={2.2} reducedMotion="user" />
              </button>
            )}
          </div>

          {/* Basemap Switcher Pill */}
          <div
            className="spatial-panel rounded-xl p-1 hidden sm:flex items-center gap-1"
            role="group"
            aria-label="Fond cartographique"
          >
            <span className="px-1.5 text-slate-400 flex items-center">
              <MorphIcon icon={basemapIcon} size={13} reducedMotion="user" />
            </span>
            {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => (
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
      </div>
    </>
  );
};
