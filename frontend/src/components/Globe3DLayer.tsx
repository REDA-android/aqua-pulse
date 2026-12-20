import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Compass, Mountain, RotateCw } from 'lucide-react';
import { BasemapId, GeeExecutionResult, MapOverlayMode } from '../types';
import { appendTileLiteParam } from '../utils/networkProfile';

if (typeof window !== 'undefined' && typeof maplibreWorkerUrl === 'string') {
  maplibregl.setWorkerUrl(maplibreWorkerUrl);
}

export interface GlobeOverlayConfig {
  url: string | null;
  mosaicUrl: string | null;
  globalMidUrl: string | null;
  globalWorldUrl: string | null;
  maxNativeZoom: number;
  minZoom?: number;
}

interface Props {
  basemap: BasemapId;
  appleSatelliteUrl?: string | null;
  appleHybridUrl?: string | null;
  overlayMode: MapOverlayMode;
  overlayConfig: GlobeOverlayConfig;
  opacity: number;
  initialCenter: { lat: number; lon: number };
  initialZoom: number;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  geeExecution?: GeeExecutionResult | null;
  geeExecSeq?: number;
  onSelectLocation: (lat: number, lon: number, name?: string) => void;
  onMapCenterChange?: (lat: number, lon: number) => void;
  onZoomChange?: (zoom: number) => void;
  recenterSeq?: number;
  topOffsetClass?: string;
  hideFloatingControls?: boolean;
  externalTerrainEnabled?: boolean;
  externalIsTilted?: boolean;
  resetNorthSeq?: number;
  lowBandwidth?: boolean;
}

const TERRARIUM_DEM_TILES = [
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
];

function resolveGlobeBasemapTile(
  basemap: BasemapId,
  appleSatelliteUrl?: string | null
): { tiles: string[]; tileSize: number; maxzoom: number } {
  if (basemap === 'apple4k' && appleSatelliteUrl) {
    return {
      tiles: [appleSatelliteUrl],
      tileSize: 512,
      maxzoom: 19,
    };
  }
  if (basemap === 'sentinel2') {
    return {
      tiles: [
        'https://a.tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg',
        'https://b.tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg',
        'https://c.tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg',
        'https://d.tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg',
      ],
      tileSize: 256,
      maxzoom: 13,
    };
  }
  if (basemap === 'dark') {
    return {
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 16,
    };
  }
  if (basemap === 'osm') {
    return {
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 18,
    };
  }
  return {
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ],
    tileSize: 256,
    maxzoom: 18,
  };
}

const OVERLAY_LAYER_IDS = [
  'aq-overlay-world',
  'aq-overlay-mid',
  'aq-overlay-primary',
] as const;

/**
 * Rewrites Planetary Computer TiTiler templates to the same-origin proxy so WebGL
 * raster fetches never trigger CORS AJAXError when ocean/nodata tiles return 404.
 */
function toGlobeSafeTileUrl(tileUrl: string, lowBandwidth = false): string {
  if (!tileUrl.startsWith('https://planetarycomputer.microsoft.com/api/data/v1/')) {
    return tileUrl;
  }
  const encoded = encodeURIComponent(tileUrl)
    .replace(/%7Bz%7D/gi, '{z}')
    .replace(/%7Bx%7D/gi, '{x}')
    .replace(/%7By%7D/gi, '{y}');
  return appendTileLiteParam(`/api/tiles/pc?url=${encoded}`, lowBandwidth);
}

export const Globe3DLayer: React.FC<Props> = ({
  basemap,
  appleSatelliteUrl = null,
  appleHybridUrl = null,
  overlayMode,
  overlayConfig,
  opacity,
  initialCenter,
  initialZoom,
  selectedCoords,
  geeExecution = null,
  geeExecSeq = 0,
  onSelectLocation,
  onMapCenterChange,
  onZoomChange,
  recenterSeq = 0,
  topOffsetClass = 'top-20',
  hideFloatingControls = false,
  externalTerrainEnabled,
  externalIsTilted,
  resetNorthSeq = 0,
  lowBandwidth = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);

  const [styleLoaded, setStyleLoaded] = useState(false);
  const [terrainEnabled, setTerrainEnabled] = useState(
    () => externalTerrainEnabled ?? (overlayMode === 'gee' && Boolean(geeExecution?.enable_3d_globe))
  );
  const [isTilted, setIsTilted] = useState(() => externalIsTilted ?? true);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    if (externalTerrainEnabled !== undefined) {
      setTerrainEnabled(externalTerrainEnabled);
    }
  }, [externalTerrainEnabled]);

  useEffect(() => {
    if (externalIsTilted === undefined) return;
    setIsTilted(externalIsTilted);
    const map = mapRef.current;
    if (map && styleLoaded) {
      map.easeTo({ pitch: externalIsTilted ? 55 : 0, duration: 420 });
    }
  }, [externalIsTilted, styleLoaded]);

  useEffect(() => {
    if (!resetNorthSeq || !mapRef.current || !styleLoaded) return;
    mapRef.current.easeTo({ bearing: 0, pitch: isTilted ? 45 : 0, duration: 400 });
  }, [resetNorthSeq, styleLoaded, isTilted]);

  const onSelectRef = useRef(onSelectLocation);
  const onCenterRef = useRef(onMapCenterChange);
  const onZoomRef = useRef(onZoomChange);
  const lastFlownKeyRef = useRef<string | null>(null);
  const lastGeeSeqRef = useRef<number>(0);

  useEffect(() => {
    onSelectRef.current = onSelectLocation;
    onCenterRef.current = onMapCenterChange;
    onZoomRef.current = onZoomChange;
  }, [onSelectLocation, onMapCenterChange, onZoomChange]);

  // Mount MapLibre GL 3D Globe once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    let mounted = true;
    const safeLon = Number.isFinite(initialCenter.lon) ? initialCenter.lon : -6;
    const safeLat = Number.isFinite(initialCenter.lat) ? initialCenter.lat : 31;
    const safeZoom = Number.isFinite(initialZoom) ? Math.max(2, Math.min(14, initialZoom)) : 5;

    const baseCfg = resolveGlobeBasemapTile(basemap, appleSatelliteUrl);
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        center: [safeLon, safeLat],
        zoom: safeZoom,
        pitch: 42,
        bearing: 0,
        maxPitch: 75,
        maxTileCacheSize: 24,
        dragPan: true,
        dragRotate: true,
        touchZoomRotate: true,
        touchPitch: true,
        pitchWithRotate: true,
        attributionControl: false,
        canvasContextAttributes: {
          antialias: true,
          preserveDrawingBuffer: true,
        },
        style: {
          version: 8,
          projection: { type: 'globe' },
          sky: {
            'sky-color': '#061224',
            'sky-horizon-blend': 0.35,
            'horizon-color': '#0ea5e9',
            'horizon-fog-blend': 0.25,
            'fog-color': '#0b1829',
            'fog-ground-blend': 0.15,
            'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 0.8, 7, 0],
          },
          sources: {
            'aq-basemap': {
              type: 'raster',
              tiles: baseCfg.tiles,
              tileSize: baseCfg.tileSize,
              maxzoom: baseCfg.maxzoom,
            },
          },
          layers: [
            {
              id: 'aq-basemap-layer',
              type: 'raster',
              source: 'aq-basemap',
            },
          ],
        },
      });
    } catch {
      setWebglError('WebGL 3D indisponible sur ce navigateur.');
      return;
    }

    map.on('load', () => {
      try {
        map.setProjection({ type: 'globe' });
      } catch {
        // Ignore if projection already set in style
      }
      setStyleLoaded(true);
    });

    // Swallow transient aborted/nodata tile fetch errors so MapLibre does not spam console
    map.on('error', () => {});

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (!mounted) return;
      const lat = e.lngLat.lat;
      const lon = e.lngLat.lng;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      queueMicrotask(() => {
        if (!mounted) return;
        onSelectRef.current(lat, lon);
      });
    });

    map.on('moveend', () => {
      if (!mounted) return;
      const c = map.getCenter();
      const z = map.getZoom();
      if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return;
      queueMicrotask(() => {
        if (!mounted) return;
        onCenterRef.current?.(c.lat, c.lng);
        if (Number.isFinite(z)) {
          onZoomRef.current?.(Math.round(z));
        }
      });
    });

    mapRef.current = map;

    const canvas = map.getCanvas();
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      if (mounted) {
        setWebglError('Le contexte WebGL 3D a été interrompu sur cet appareil.');
      }
    };
    canvas?.addEventListener('webglcontextlost', onContextLost);

    let resizeRaf: number | null = null;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!mounted || !mapRef.current) return;
            if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf);
            resizeRaf = window.requestAnimationFrame(() => {
              if (mounted && mapRef.current) {
                try {
                  mapRef.current.resize();
                } catch {
                  // Ignore resize errors during unmount
                }
              }
            });
          })
        : null;
    ro?.observe(el);

    return () => {
      mounted = false;
      if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf);
      ro?.disconnect();
      canvas?.removeEventListener('webglcontextlost', onContextLost);
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
      setStyleLoaded(false);
    };
  }, []);

  // Sync Basemap tiles cleanly without rebuilding the WebGL context
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    const baseCfg = resolveGlobeBasemapTile(basemap, appleSatelliteUrl);
    try {
      if (map.getLayer('aq-basemap-hybrid-layer')) {
        map.removeLayer('aq-basemap-hybrid-layer');
      }
      if (map.getSource('aq-basemap-hybrid')) {
        map.removeSource('aq-basemap-hybrid');
      }
      if (map.getLayer('aq-basemap-layer')) {
        map.removeLayer('aq-basemap-layer');
      }
      if (map.getSource('aq-basemap')) {
        map.removeSource('aq-basemap');
      }
      map.addSource('aq-basemap', {
        type: 'raster',
        tiles: baseCfg.tiles,
        tileSize: baseCfg.tileSize,
        maxzoom: baseCfg.maxzoom,
      });
      const beforeId = OVERLAY_LAYER_IDS.find((id) => Boolean(map.getLayer(id)));
      map.addLayer(
        {
          id: 'aq-basemap-layer',
          type: 'raster',
          source: 'aq-basemap',
        },
        beforeId
      );
      if (basemap === 'apple4k' && appleHybridUrl && !lowBandwidth) {
        map.addSource('aq-basemap-hybrid', {
          type: 'raster',
          tiles: [appleHybridUrl],
          tileSize: 512,
          maxzoom: 19,
        });
        map.addLayer(
          {
            id: 'aq-basemap-hybrid-layer',
            type: 'raster',
            source: 'aq-basemap-hybrid',
          },
          beforeId
        );
      }
    } catch {
      // Ignore transient style update errors
    }
  }, [basemap, appleSatelliteUrl, appleHybridUrl, lowBandwidth, styleLoaded]);

  // Sync 3D Terrain Exaggeration toggle (register DEM source lazily on first enable)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    try {
      if (terrainEnabled) {
        if (!map.getSource('aq-terrain-dem')) {
          map.addSource('aq-terrain-dem', {
            type: 'raster-dem',
            tiles: TERRARIUM_DEM_TILES,
            encoding: 'terrarium',
            tileSize: 256,
            maxzoom: 14,
          });
        }
        map.setTerrain({ source: 'aq-terrain-dem', exaggeration: 1.8 });
      } else {
        map.setTerrain(null);
      }
    } catch {
      // Ignore if terrain source is unavailable
    }
  }, [terrainEnabled, styleLoaded]);

  // Mount strictly disjoint raster spectral/GEE overlay tiers directly onto the 3D Globe
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;

    const clearOverlays = () => {
      for (const id of OVERLAY_LAYER_IDS) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
    };

    clearOverlays();

    if (overlayMode === 'none') return;

    const hasWorld = Boolean(overlayConfig.globalWorldUrl);
    const hasMid = Boolean(overlayConfig.globalMidUrl);
    const hiResUrl = overlayConfig.mosaicUrl || overlayConfig.url;
    const isTiered =
      overlayMode === 'spectral' || overlayMode === 'gee' || overlayMode === 'ndvi';

    const addRasterTier = (
      id: string,
      tileUrl: string,
      minzoom: number,
      maxzoom: number,
      sourceMaxZoom: number,
      sourceMinZoom: number = minzoom
    ) => {
      map.addSource(id, {
        type: 'raster',
        tiles: [toGlobeSafeTileUrl(tileUrl, lowBandwidth)],
        tileSize: 256,
        minzoom: sourceMinZoom,
        maxzoom: sourceMaxZoom,
      });
      map.addLayer({
        id,
        type: 'raster',
        source: id,
        minzoom,
        maxzoom,
        paint: {
          'raster-opacity': opacity,
          'raster-fade-duration': 120,
        },
      });
    };

    try {
      if (isTiered && (hasWorld || hasMid || overlayConfig.mosaicUrl)) {
        if (hasWorld && overlayConfig.globalWorldUrl) {
          addRasterTier('aq-overlay-world', overlayConfig.globalWorldUrl, 2, 5, 4);
        }
        if (hasMid && overlayConfig.globalMidUrl) {
          addRasterTier(
            'aq-overlay-mid',
            overlayConfig.globalMidUrl,
            hasWorld ? 5 : 2,
            hiResUrl && overlayMode !== 'ndvi' ? 9 : 19,
            lowBandwidth ? 7 : 8,
            hasWorld ? 5 : 3
          );
        }
        let hiResMinZ = 9;
        if (hiResUrl && (overlayMode !== 'ndvi' || !hasMid)) {
          const isPcTile = hiResUrl.startsWith(
            'https://planetarycomputer.microsoft.com/api/data/v1/'
          );
          hiResMinZ =
            overlayMode === 'spectral' && Boolean(overlayConfig.mosaicUrl)
              ? !hasMid && !hasWorld && overlayConfig.minZoom && overlayConfig.minZoom < 9
                ? overlayConfig.minZoom
                : !hasMid && hasWorld
                ? Math.max(5, overlayConfig.minZoom ?? 5)
                : 9
              : hasMid
              ? 9
              : hasWorld
              ? Math.max(5, overlayConfig.minZoom ?? 5)
              : overlayConfig.minZoom ?? (isPcTile ? 6 : 2);
          addRasterTier(
            'aq-overlay-primary',
            hiResUrl,
            hiResMinZ,
            19,
            Math.min(overlayConfig.maxNativeZoom, lowBandwidth ? 11 : 13)
          );
        }
        const effectiveFloor = hasWorld || hasMid ? 2 : hiResMinZ;
        if (map.getZoom() < effectiveFloor) {
          map.easeTo({ zoom: effectiveFloor, duration: 450 });
        }
      } else if (overlayConfig.url) {
        const isPcTile = overlayConfig.url.startsWith(
          'https://planetarycomputer.microsoft.com/api/data/v1/'
        );
        const minZ = overlayConfig.minZoom ?? (isPcTile ? 6 : 2);
        addRasterTier(
          'aq-overlay-primary',
          overlayConfig.url,
          minZ,
          19,
          Math.min(overlayConfig.maxNativeZoom, lowBandwidth ? 11 : 13)
        );
        if (map.getZoom() < minZ) {
          map.easeTo({ zoom: minZ, duration: 450 });
        }
      }
    } catch {
      // Ignore transient style error
    }
  }, [overlayMode, overlayConfig, lowBandwidth, styleLoaded]);

  // Smooth opacity updates without rebuilding sources
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    for (const id of OVERLAY_LAYER_IDS) {
      if (map.getLayer(id)) {
        map.setPaintProperty(id, 'raster-opacity', opacity);
      }
    }
  }, [opacity, styleLoaded]);

  // Sync Selected Marker & Fly ONLY when the user selects a new coordinate
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;

    if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }

    if (
      !selectedCoords ||
      !Number.isFinite(selectedCoords.lat) ||
      !Number.isFinite(selectedCoords.lon)
    ) {
      lastFlownKeyRef.current = null;
      return;
    }

    const pin = document.createElement('div');
    pin.className = 'w-4 h-4 rounded-full bg-sky-400 border-2 border-white shadow-lg shadow-sky-500/50';
    markerRef.current = new maplibregl.Marker({ element: pin })
      .setLngLat([selectedCoords.lon, selectedCoords.lat])
      .addTo(map);

    const key = `${selectedCoords.lat.toFixed(5)},${selectedCoords.lon.toFixed(5)}`;
    if (lastFlownKeyRef.current !== key) {
      lastFlownKeyRef.current = key;
      const curZ = map.getZoom();
      map.flyTo({
        center: [selectedCoords.lon, selectedCoords.lat],
        zoom: Number.isFinite(curZ) ? Math.max(curZ, 10) : 10,
        pitch: isTilted ? 52 : 0,
        duration: 900,
      });
    }
  }, [selectedCoords, styleLoaded, isTilted]);

  // Auto-enable 3D DEM terrain extrusion & fly camera when a 3D GEE dataset executes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded || overlayMode !== 'gee' || !geeExecution) return;
    if (geeExecSeq === 0 || lastGeeSeqRef.current === geeExecSeq) return;
    lastGeeSeqRef.current = geeExecSeq;

    if (geeExecution.enable_3d_globe) {
      setTerrainEnabled(true);
      setIsTilted(true);
    }

    if (
      !Number.isFinite(geeExecution.center.lat) ||
      !Number.isFinite(geeExecution.center.lon)
    ) {
      return;
    }

    const isCoarseGlobal = geeExecution.max_native_zoom <= 8;
    const rawZoom = Number.isFinite(geeExecution.zoom) ? geeExecution.zoom : 10;
    const targetZoom = isCoarseGlobal
      ? Math.max(5, Math.min(geeExecution.max_native_zoom, rawZoom))
      : Math.max(9, Math.min(12, rawZoom));

    map.flyTo({
      center: [geeExecution.center.lon, geeExecution.center.lat],
      zoom: targetZoom,
      pitch: geeExecution.enable_3d_globe ? 58 : isTilted ? 50 : 0,
      duration: 900,
    });
  }, [overlayMode, geeExecSeq, geeExecution, styleLoaded, isTilted]);

  // Recenter trigger
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !styleLoaded ||
      !selectedCoords ||
      recenterSeq === 0 ||
      !Number.isFinite(selectedCoords.lat) ||
      !Number.isFinite(selectedCoords.lon)
    ) {
      return;
    }
    map.flyTo({
      center: [selectedCoords.lon, selectedCoords.lat],
      zoom: 11,
      pitch: isTilted ? 52 : 0,
      bearing: 0,
      duration: 750,
    });
  }, [recenterSeq]);

  const handleToggleTilt = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    setIsTilted((prev) => {
      const next = !prev;
      map.easeTo({ pitch: next ? 55 : 0, duration: 450 });
      return next;
    });
  }, []);

  const handleResetNorth = useCallback(() => {
    mapRef.current?.easeTo({ bearing: 0, pitch: isTilted ? 45 : 0, duration: 400 });
  }, [isTilted]);

  if (webglError) {
    return (
      <div className="absolute inset-0 z-0 bg-[#050811] flex items-center justify-center p-6 text-center">
        <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-400/25 rounded-xl px-4 py-3">
          {webglError}
        </p>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-0 overflow-hidden bg-[#040812]" data-testid="globe-3d-canvas">
      <div
        ref={containerRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Globe 3D interactif avec relief topographique DEM"
      />

      {!hideFloatingControls && (
        <div
          className={`absolute ${topOffsetClass} z-20 flex items-center gap-1.5 bg-[#070d1a]/92 border border-white/15 rounded-full px-2 py-1 shadow-xl text-slate-100 pointer-events-auto`}
          data-testid="globe-3d-controls"
        >
          <button
            type="button"
            data-testid="toggle-dem-terrain-btn"
            onClick={() => setTerrainEnabled((v) => !v)}
            aria-pressed={terrainEnabled}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
              terrainEnabled
                ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                : 'bg-white/5 text-slate-200 border border-transparent hover:bg-white/10'
            }`}
          >
            <Mountain size={13} />
            <span>Relief DEM</span>
          </button>

          <button
            type="button"
            onClick={handleToggleTilt}
            aria-pressed={isTilted}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
              isTilted
                ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                : 'bg-white/5 text-slate-200 border border-transparent hover:bg-white/10'
            }`}
          >
            <RotateCw size={12} />
            <span>{isTilted ? 'Incliné' : 'Zénith'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetNorth}
            aria-label="Réorienter vers le Nord"
            title="Nord"
            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-white/5 text-slate-200 hover:bg-white/10 transition-colors"
          >
            <Compass size={13} />
            <span>Nord</span>
          </button>
        </div>
      )}
    </div>
  );
};
