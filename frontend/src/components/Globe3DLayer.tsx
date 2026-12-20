import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { MapboxOverlay } from '@deck.gl/mapbox';
import {
  Box,
  Building2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Compass,
  Download,
  ExternalLink,
  Globe2,
  Layers,
  MapPin,
  Mountain,
  Orbit,
  Radar,
  RotateCw,
  Sun,
  X,
} from 'lucide-react';
import { BasemapId, GeeExecutionResult, MapOverlayMode } from '../types';
import { appendTileLiteParam } from '../utils/networkProfile';
import {
  fetchOsintFeed,
  fetchOsmUrbanScene,
  type OsintFeedData,
  type OsmUrbanSceneData,
} from '../services/api';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import {
  computeSolarEphemeris,
  GEOSPATIAL_3D_ENGINES_REGISTRY,
  type EngineIntegrationStatus,
  type GlobeEngineMode,
} from '../utils/geospatial3DEngine';
import type { TerrainBlockStats, ThreeTilesStatus } from './ThreePlanetaryStudio';
import type { UrbanCityStats, UrbanCityStyleMode } from './ThreeUrbanCityStudio';

const ThreePlanetaryStudio = lazyWithRetry(() =>
  import('./ThreePlanetaryStudio').then((m) => ({ default: m.ThreePlanetaryStudio }))
);
const ThreeUrbanCityStudio = lazyWithRetry(() =>
  import('./ThreeUrbanCityStudio').then((m) => ({ default: m.ThreeUrbanCityStudio }))
);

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

const OPENFREEMAP_PLANET_URL = 'https://tiles.openfreemap.org/planet';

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

const ENGINE_STATUS_LABELS: Record<
  EngineIntegrationStatus,
  { label: string; badgeClass: string }
> = {
  'active-runtime': {
    label: 'Actif WebGL',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35',
  },
  'compatible-protocol': {
    label: 'Standard compatible',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-400/35',
  },
  'native-desktop-only': {
    label: 'Desktop C++/Unreal/Unity',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/35',
  },
};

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
  hideFloatingControls = false,
  externalTerrainEnabled,
  externalIsTilted,
  resetNorthSeq = 0,
  lowBandwidth = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const deckOverlayRef = useRef<MapboxOverlay | null>(null);

  const [styleLoaded, setStyleLoaded] = useState(false);
  const [engineMode, setEngineMode] = useState<GlobeEngineMode>('maplibre-deck');
  const [terrainEnabled, setTerrainEnabled] = useState(
    () => externalTerrainEnabled ?? (overlayMode === 'gee' && Boolean(geeExecution?.enable_3d_globe))
  );
  const [isTilted, setIsTilted] = useState(() => externalIsTilted ?? true);
  const [osmBuildingsEnabled, setOsmBuildingsEnabled] = useState(false);
  const [osintEnabled, setOsintEnabled] = useState(true);
  const [solarHour, setSolarHour] = useState<number>(() => {
    const now = new Date();
    return Number((now.getUTCHours() + now.getUTCMinutes() / 60).toFixed(1));
  });
  const [siderealSpin, setSiderealSpin] = useState(true);
  const [showClouds, setShowClouds] = useState(true);
  const [tilesetDraftUrl, setTilesetDraftUrl] = useState('');
  const [activeTilesetUrl, setActiveTilesetUrl] = useState<string | null>(null);
  const [tilesStatus, setTilesStatus] = useState<ThreeTilesStatus>({ state: 'idle' });
  const [exportGlbSeq, setExportGlbSeq] = useState(0);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [enginesModalOpen, setEnginesModalOpen] = useState(false);
  const [enginesFilter, setEnginesFilter] = useState<'all' | EngineIntegrationStatus>('all');
  const [osintFeed, setOsintFeed] = useState<OsintFeedData | null>(null);
  const [osintLoading, setOsintLoading] = useState(false);
  const [urbanStyle, setUrbanStyle] = useState<UrbanCityStyleMode>('osm-architect');
  const [osmUrbanScene, setOsmUrbanScene] = useState<OsmUrbanSceneData | null>(null);
  const [osmUrbanLoading, setOsmUrbanLoading] = useState(false);
  const [urbanStats, setUrbanStats] = useState<UrbanCityStats | null>(null);
  const [urbanOverrideCoords, setUrbanOverrideCoords] = useState<{
    lat: number;
    lon: number;
    name?: string;
  } | null>(null);
  const [terrainOverrideCoords, setTerrainOverrideCoords] = useState<{
    lat: number;
    lon: number;
    name?: string;
    zoom?: number;
  } | null>(null);
  const [terrainExaggeration, setTerrainExaggeration] = useState<number>(2.4);
  const [terrainStats, setTerrainStats] = useState<TerrainBlockStats>({ loading: false });
  const [webglError, setWebglError] = useState<string | null>(null);

  const activeCenter = useMemo(() => {
    if (
      selectedCoords &&
      Number.isFinite(selectedCoords.lat) &&
      Number.isFinite(selectedCoords.lon)
    ) {
      return {
        lat: selectedCoords.lat,
        lon: selectedCoords.lon,
        name: selectedCoords.name,
      };
    }
    return {
      lat: Number.isFinite(initialCenter.lat) ? initialCenter.lat : 31,
      lon: Number.isFinite(initialCenter.lon) ? initialCenter.lon : -6,
    };
  }, [selectedCoords, initialCenter.lat, initialCenter.lon]);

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

  // Fetch live GodsEye OSINT data (USGS earthquakes, ISS + CelesTrak EO satellites, OpenSky flights)
  useEffect(() => {
    const needFeed = osintEnabled && (engineMode === 'maplibre-deck' || engineMode === 'three-planet');
    if (!needFeed) return;
    let cancelled = false;
    setOsintLoading(true);
    fetchOsintFeed(activeCenter.lat, activeCenter.lon)
      .then((data) => {
        if (!cancelled) {
          setOsintFeed(data);
        }
      })
      .catch(() => {
        // Keep previous feed if network call fails transiently
      })
      .finally(() => {
        if (!cancelled) setOsintLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [osintEnabled, engineMode, activeCenter.lat, activeCenter.lon]);

  // Clear overrides when user selects a new map coordinate
  useEffect(() => {
    setUrbanOverrideCoords(null);
    setTerrainOverrideCoords(null);
  }, [selectedCoords?.lat, selectedCoords?.lon]);

  const urbanCenter = urbanOverrideCoords ?? activeCenter;
  const terrainCenter = terrainOverrideCoords ?? activeCenter;

  // Fetch live OpenStreetMap Overpass urban footprints when Ville 3D & Voxels mode is active
  useEffect(() => {
    if (engineMode !== 'three-urban-city') return;
    let cancelled = false;
    setOsmUrbanLoading(true);
    fetchOsmUrbanScene(urbanCenter.lat, urbanCenter.lon, 280)
      .then((data) => {
        if (!cancelled) setOsmUrbanScene(data);
      })
      .catch(() => {
        if (!cancelled) setOsmUrbanScene(null);
      })
      .finally(() => {
        if (!cancelled) setOsmUrbanLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [engineMode, urbanCenter.lat, urbanCenter.lon]);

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
      if (deckOverlayRef.current) {
        try {
          map.removeControl(deckOverlayRef.current as unknown as maplibregl.IControl);
        } catch {
          // Ignore cleanup errors
        }
        try {
          deckOverlayRef.current.finalize();
        } catch {
          // Ignore cleanup errors
        }
        deckOverlayRef.current = null;
      }
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
      setStyleLoaded(false);
    };
  }, []);

  // Resize MapLibre cleanly when switching back from Three.js engine modes
  useEffect(() => {
    if (engineMode === 'maplibre-deck' && mapRef.current && styleLoaded) {
      window.requestAnimationFrame(() => {
        try {
          mapRef.current?.resize();
        } catch {
          // Ignore
        }
      });
    }
  }, [engineMode, styleLoaded]);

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
      const beforeId =
        OVERLAY_LAYER_IDS.find((id) => Boolean(map.getLayer(id))) ??
        (map.getLayer('aq-osm-buildings-3d') ? 'aq-osm-buildings-3d' : undefined);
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

  // Sync OpenFreeMap OSM 3D extruded buildings (#20 osm-3d-viewer + #23 MapTiler 3D GL Style)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    try {
      if (osmBuildingsEnabled) {
        if (!map.getSource('aq-openfreemap')) {
          map.addSource('aq-openfreemap', {
            type: 'vector',
            url: OPENFREEMAP_PLANET_URL,
          });
        }
        if (!map.getLayer('aq-osm-buildings-3d')) {
          map.addLayer({
            id: 'aq-osm-buildings-3d',
            type: 'fill-extrusion',
            source: 'aq-openfreemap',
            'source-layer': 'building',
            minzoom: 13,
            paint: {
              'fill-extrusion-color': [
                'interpolate',
                ['linear'],
                ['coalesce', ['get', 'render_height'], 12],
                0,
                '#d6cfc2',
                20,
                '#e2ddd3',
                50,
                '#cbd5e1',
                110,
                '#93c5fd',
              ],
              'fill-extrusion-height': [
                'interpolate',
                ['linear'],
                ['zoom'],
                13,
                0,
                13.8,
                ['coalesce', ['get', 'render_height'], 12],
              ],
              'fill-extrusion-base': [
                'interpolate',
                ['linear'],
                ['zoom'],
                13,
                0,
                13.8,
                ['coalesce', ['get', 'render_min_height'], 0],
              ],
              'fill-extrusion-opacity': 0.86,
            },
          });
        }
        if (map.getZoom() < 14.5) {
          map.easeTo({
            zoom: 15.2,
            pitch: 58,
            duration: 650,
          });
          setIsTilted(true);
        }
      } else {
        if (map.getLayer('aq-osm-buildings-3d')) {
          map.removeLayer('aq-osm-buildings-3d');
        }
      }
    } catch {
      // Ignore if OpenFreeMap vector source is unreachable
    }
  }, [osmBuildingsEnabled, styleLoaded]);

  // Sync dynamic solar directional lighting on MapLibre (#2 Navara / #12 globe-threejs)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;
    try {
      const eph = computeSolarEphemeris(new Date(), solarHour);
      map.setLight({
        anchor: 'map',
        color: '#fff4df',
        intensity: 0.48,
        position: eph.maplibrePolarLight,
      });
    } catch {
      // Ignore if style does not support light update
    }
  }, [solarHour, styleLoaded]);

  // Sync deck.gl WebGL Overlay (#9 deck.gl + #25 GodsEye live USGS/Satellites/OpenSky)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded) return;

    const shouldRenderDeck = engineMode === 'maplibre-deck' && osintEnabled && Boolean(osintFeed);

    if (!shouldRenderDeck) {
      if (deckOverlayRef.current) {
        try {
          deckOverlayRef.current.setProps({ layers: [] });
        } catch {
          // Ignore
        }
      }
      return;
    }

    let cancelled = false;
    const feed = osintFeed!;

    Promise.all([import('@deck.gl/mapbox'), import('@deck.gl/layers')])
      .then(([deckMapbox, deckLayers]) => {
        if (cancelled || !mapRef.current) return;
        const { MapboxOverlay: DeckMapboxOverlay } = deckMapbox;
        const { ColumnLayer, PathLayer, ScatterplotLayer } = deckLayers;

        const layers = [
          new ColumnLayer({
            id: 'godseye-quakes',
            data: feed.quakes,
            diskResolution: 12,
            radius: 36000,
            extruded: true,
            elevationScale: 18000,
            getPosition: (d: (typeof feed.quakes)[number]) => [d.lon, d.lat],
            getElevation: (d: (typeof feed.quakes)[number]) =>
              Math.pow(Math.max(2, d.magnitude), 2.1),
            getFillColor: (d: (typeof feed.quakes)[number]) =>
              d.magnitude >= 5
                ? [244, 63, 94, 225]
                : d.magnitude >= 4
                ? [249, 115, 22, 215]
                : [250, 204, 21, 195],
            pickable: false,
          }),
          new PathLayer({
            id: 'godseye-sat-tracks',
            data: feed.satellites,
            widthUnits: 'pixels',
            widthMinPixels: 1.5,
            getPath: (d: (typeof feed.satellites)[number]) =>
              d.orbitTrack.map(([lon, lat]) => [lon, lat] as [number, number]),
            getColor: (d: (typeof feed.satellites)[number]) =>
              d.name.includes('ISS') ? [251, 191, 36, 175] : [56, 189, 248, 130],
            getWidth: 2,
          }),
          new ScatterplotLayer({
            id: 'godseye-sat-nodes',
            data: feed.satellites,
            radiusUnits: 'pixels',
            radiusMinPixels: 5,
            radiusMaxPixels: 9,
            stroked: true,
            lineWidthMinPixels: 1.5,
            getPosition: (d: (typeof feed.satellites)[number]) => [d.lon, d.lat],
            getFillColor: (d: (typeof feed.satellites)[number]) =>
              d.name.includes('ISS') ? [251, 191, 36, 240] : [56, 189, 248, 235],
            getLineColor: [255, 255, 255, 220],
            getRadius: (d: (typeof feed.satellites)[number]) => (d.name.includes('ISS') ? 7 : 5),
          }),
          new ScatterplotLayer({
            id: 'godseye-aircraft',
            data: feed.aircraft,
            radiusUnits: 'pixels',
            radiusMinPixels: 3.5,
            radiusMaxPixels: 6,
            getPosition: (d: (typeof feed.aircraft)[number]) => [d.lon, d.lat],
            getFillColor: [52, 211, 153, 220],
            getRadius: 4,
          }),
        ];

        try {
          if (!deckOverlayRef.current) {
            const overlay = new DeckMapboxOverlay({
              interleaved: false,
              layers,
            });
            map.addControl(overlay as unknown as maplibregl.IControl);
            deckOverlayRef.current = overlay;
          } else {
            deckOverlayRef.current.setProps({ layers });
          }
        } catch {
          // Gracefully skip deck.gl overlay if WebGL context cannot host secondary canvas
        }
      })
      .catch(() => {
        // Gracefully keep MapLibre 3D running if deck.gl chunk cannot initialize on this device
      });

    return () => {
      cancelled = true;
    };
  }, [engineMode, osintEnabled, osintFeed, styleLoaded]);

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

    const beforeBuildings = map.getLayer('aq-osm-buildings-3d')
      ? 'aq-osm-buildings-3d'
      : undefined;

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
      map.addLayer(
        {
          id,
          type: 'raster',
          source: id,
          minzoom,
          maxzoom,
          paint: {
            'raster-opacity': opacity,
            'raster-fade-duration': 120,
          },
        },
        beforeBuildings
      );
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

  const handleApplyTilesetUrl = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = tilesetDraftUrl.trim();
      setActiveTilesetUrl(trimmed.length > 0 ? trimmed : null);
    },
    [tilesetDraftUrl]
  );

  const filteredEngines = useMemo(() => {
    if (enginesFilter === 'all') return GEOSPATIAL_3D_ENGINES_REGISTRY;
    return GEOSPATIAL_3D_ENGINES_REGISTRY.filter((item) => item.status === enginesFilter);
  }, [enginesFilter]);

  const engineCounts = useMemo(() => {
    let active = 0;
    let compatible = 0;
    let desktop = 0;
    for (const e of GEOSPATIAL_3D_ENGINES_REGISTRY) {
      if (e.status === 'active-runtime') active++;
      else if (e.status === 'compatible-protocol') compatible++;
      else desktop++;
    }
    return { active, compatible, desktop };
  }, []);

  const formattedSolarHour = useMemo(() => {
    const h = Math.floor(solarHour) % 24;
    const m = Math.round((solarHour - Math.floor(solarHour)) * 60) % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} UTC`;
  }, [solarHour]);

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
      {/* Primary MapLibre GL + deck.gl + OpenFreeMap 3D Canvas */}
      <div
        ref={containerRef}
        className={`w-full h-full cursor-grab active:cursor-grabbing ${
          engineMode === 'maplibre-deck' ? 'block' : 'hidden'
        }`}
        aria-label="Globe 3D interactif MapLibre GL et deck.gl avec relief topographique DEM"
      />

      {/* Secondary Three.js Multi-Mode Studio (Planetary Navara/Globe.gl + ProceduralTerrains/NASA 3DTilesRendererJS) */}
      {(engineMode === 'three-planet' || engineMode === 'three-terrain-tiles') && (
        <React.Suspense
          fallback={
            <div className="absolute inset-0 z-[5] bg-[#040812] flex items-center justify-center text-xs text-sky-300">
              Initialisation du moteur Three.js WebGL...
            </div>
          }
        >
          <ThreePlanetaryStudio
            mode={engineMode}
            center={engineMode === 'three-terrain-tiles' ? terrainCenter : activeCenter}
            osintFeed={osintFeed}
            solarHour={solarHour}
            siderealSpin={siderealSpin}
            showClouds={showClouds}
            showOsint={osintEnabled}
            terrainZoom={terrainOverrideCoords?.zoom ?? 11}
            terrainExaggeration={terrainExaggeration}
            tilesetUrl={activeTilesetUrl}
            exportGlbSeq={exportGlbSeq}
            onSelectLocation={(lat, lon) => onSelectLocation(lat, lon)}
            onTilesStatus={setTilesStatus}
            onTerrainStats={setTerrainStats}
          />
        </React.Suspense>
      )}

      {/* Three.js Urban City & VoxCity Voxel Studio (OSMBuildings + osm-architect + map3d + 3dcitybuilder + VoxCity + pycity + OpenCity3D) */}
      {engineMode === 'three-urban-city' && (
        <React.Suspense
          fallback={
            <div className="absolute inset-0 z-[5] bg-[#040812] flex items-center justify-center text-xs text-sky-300">
              Initialisation du studio Ville 3D &amp; VoxCity...
            </div>
          }
        >
          <ThreeUrbanCityStudio
            center={urbanCenter}
            cityStyle={urbanStyle}
            osmScene={osmUrbanScene}
            solarHour={solarHour}
            exportGlbSeq={exportGlbSeq}
            onStats={setUrbanStats}
          />
        </React.Suspense>
      )}

      {/* Sleek Bottom-Center Multi-Engine 3D Dock (no backdrop-blur over WebGL for 60fps stability) */}
      <div
        data-testid="globe-3d-engine-dock"
        className={`absolute z-[28] pointer-events-auto ${
          hideFloatingControls
            ? 'bottom-[92px] left-2 right-2'
            : 'bottom-16 left-1/2 -translate-x-1/2 max-w-[min(860px,calc(100vw-220px))]'
        }`}
      >
        <div className="bg-[#070d1a] border border-white/20 rounded-2xl shadow-2xl px-2 py-2 sm:px-2.5 text-slate-100">
          {/* Row 1: 4 Distinct Real-Data 3D Modes (grid on mobile so ZERO tabs clip!) + Registry + Collapse */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 justify-between">
            <div
              className="grid grid-cols-4 sm:flex items-center gap-1 w-full sm:w-auto"
              role="tablist"
              aria-label="Moteurs de rendu 3D"
            >
              <button
                type="button"
                role="tab"
                aria-selected={engineMode === 'maplibre-deck'}
                data-testid="engine-tab-maplibre"
                onClick={() => setEngineMode('maplibre-deck')}
                className={`flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium whitespace-nowrap transition-colors ${
                  engineMode === 'maplibre-deck'
                    ? 'bg-sky-500 text-white shadow-sm'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Globe2 size={12} className="shrink-0" />
                <span className="truncate">Globe Sat</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={engineMode === 'three-planet'}
                data-testid="engine-tab-planet"
                onClick={() => setEngineMode('three-planet')}
                className={`flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium whitespace-nowrap transition-colors ${
                  engineMode === 'three-planet'
                    ? 'bg-indigo-500 text-white shadow-sm'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Orbit size={12} className="shrink-0" />
                <span className="truncate">Terre HD</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={engineMode === 'three-terrain-tiles'}
                data-testid="engine-tab-terrain"
                onClick={() => setEngineMode('three-terrain-tiles')}
                className={`flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium whitespace-nowrap transition-colors ${
                  engineMode === 'three-terrain-tiles'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Mountain size={12} className="shrink-0" />
                <span className="truncate">Relief DEM</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={engineMode === 'three-urban-city'}
                data-testid="engine-tab-urban"
                onClick={() => setEngineMode('three-urban-city')}
                className={`flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium whitespace-nowrap transition-colors ${
                  engineMode === 'three-urban-city'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Building2 size={12} className="shrink-0" />
                <span className="truncate">Ville 3D</span>
              </button>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-1 shrink-0">
              <button
                type="button"
                data-testid="open-engines-matrix-btn"
                onClick={() => setEnginesModalOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10.5px] sm:text-[11px] font-medium bg-white/8 hover:bg-white/14 text-sky-200 border border-white/10 transition-colors whitespace-nowrap"
                title="Voir la compatibilité des 34 moteurs 3D"
              >
                <Layers size={12} />
                <span>{GEOSPATIAL_3D_ENGINES_REGISTRY.length} Moteurs</span>
              </button>

              <button
                type="button"
                onClick={() => setDockCollapsed((c) => !c)}
                aria-label={dockCollapsed ? 'Déplier les contrôles 3D' : 'Replier les contrôles 3D'}
                className="p-1.5 rounded-xl bg-white/5 hover:bg-white/12 text-slate-300 transition-colors"
              >
                {dockCollapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            </div>
          </div>

          {/* Row 2: Contextual Engine Controls */}
          {!dockCollapsed && (
            <div className="mt-2 pt-2 border-t border-white/10 flex flex-wrap items-center gap-1.5">
              {engineMode === 'maplibre-deck' && (
                <>
                  <button
                    type="button"
                    data-testid="toggle-dem-terrain-btn"
                    onClick={() => setTerrainEnabled((v) => !v)}
                    aria-pressed={terrainEnabled}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      terrainEnabled
                        ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <Mountain size={12} />
                    <span>Relief DEM</span>
                  </button>

                  <button
                    type="button"
                    data-testid="toggle-osm-3d-btn"
                    onClick={() => setOsmBuildingsEnabled((v) => !v)}
                    aria-pressed={osmBuildingsEnabled}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      osmBuildingsEnabled
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                    title="Villes 3D OpenFreeMap (OpenStreetMap sans clé API)"
                  >
                    <Building2 size={12} />
                    <span>OSM 3D</span>
                  </button>

                  <button
                    type="button"
                    data-testid="toggle-godseye-btn"
                    onClick={() => setOsintEnabled((v) => !v)}
                    aria-pressed={osintEnabled}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      osintEnabled
                        ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                    title="GodsEye deck.gl : séismes USGS, satellites orbitaux et vols OpenSky"
                  >
                    <Radar size={12} />
                    <span>GodsEye</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleTilt}
                    aria-pressed={isTilted}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10 transition-colors"
                  >
                    <RotateCw size={11} />
                    <span>{isTilted ? '3D' : 'Zénith'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResetNorth}
                    aria-label="Réorienter vers le Nord"
                    title="Nord"
                    className="p-1.5 rounded-lg bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10 transition-colors"
                  >
                    <Compass size={12} />
                  </button>

                  <label className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-amber-200 ml-auto">
                    <Sun size={12} />
                    <input
                      type="range"
                      min={0}
                      max={23.9}
                      step={0.5}
                      value={solarHour}
                      onChange={(e) => setSolarHour(Number(e.target.value))}
                      aria-label="Heure solaire UTC"
                      className="w-16 accent-amber-400 cursor-pointer"
                    />
                    <span className="tabular-nums text-[10px] text-slate-300 w-[56px] text-right">
                      {formattedSolarHour}
                    </span>
                  </label>
                </>
              )}

              {engineMode === 'three-planet' && (
                <>
                  <button
                    type="button"
                    onClick={() => setSiderealSpin((v) => !v)}
                    aria-pressed={siderealSpin}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      siderealSpin
                        ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <RotateCw size={12} />
                    <span>Rotation</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowClouds((v) => !v)}
                    aria-pressed={showClouds}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      showClouds
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <Cloud size={12} />
                    <span>Nuages</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOsintEnabled((v) => !v)}
                    aria-pressed={osintEnabled}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      osintEnabled
                        ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <Radar size={12} />
                    <span>GodsEye</span>
                  </button>

                  <label className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-amber-200 ml-auto">
                    <Sun size={12} />
                    <input
                      type="range"
                      min={0}
                      max={23.9}
                      step={0.5}
                      value={solarHour}
                      onChange={(e) => setSolarHour(Number(e.target.value))}
                      aria-label="Terminateur solaire UTC"
                      className="w-20 accent-amber-400 cursor-pointer"
                    />
                    <span className="tabular-nums text-[10px] text-slate-300 w-[56px] text-right">
                      {formattedSolarHour}
                    </span>
                  </label>
                </>
              )}

              {engineMode === 'three-terrain-tiles' && (
                <div className="w-full flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      data-testid="terrain-preset-toubkal"
                      onClick={() =>
                        setTerrainOverrideCoords({
                          lat: 31.0592,
                          lon: -7.9158,
                          name: 'Jbel Toubkal · Atlas',
                          zoom: 11,
                        })
                      }
                      className="flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-medium bg-white/6 hover:bg-white/14 text-emerald-200 border border-white/10 transition-colors"
                    >
                      <Mountain size={10} className="shrink-0" />
                      <span>Toubkal</span>
                    </button>

                    <button
                      type="button"
                      data-testid="terrain-preset-montblanc"
                      onClick={() =>
                        setTerrainOverrideCoords({
                          lat: 45.8326,
                          lon: 6.8652,
                          name: 'Mont Blanc · Alpes',
                          zoom: 11,
                        })
                      }
                      className="flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-medium bg-white/6 hover:bg-white/14 text-sky-200 border border-white/10 transition-colors"
                    >
                      <Mountain size={10} className="shrink-0" />
                      <span>Mont Blanc</span>
                    </button>

                    <button
                      type="button"
                      data-testid="terrain-preset-canyon"
                      onClick={() =>
                        setTerrainOverrideCoords({
                          lat: 36.1069,
                          lon: -112.1129,
                          name: 'Grand Canyon',
                          zoom: 11,
                        })
                      }
                      className="flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-medium bg-white/6 hover:bg-white/14 text-amber-200 border border-white/10 transition-colors"
                    >
                      <Mountain size={10} className="shrink-0" />
                      <span>Canyon</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setTerrainExaggeration((v) => (v >= 3.6 ? 1.5 : Number((v + 1.1).toFixed(1))))
                      }
                      className="px-1.5 sm:px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-medium bg-white/6 hover:bg-white/14 text-slate-200 border border-white/10 transition-colors tabular-nums"
                      title="Exagération verticale du relief DEM"
                    >
                      ×{terrainExaggeration.toFixed(1)}
                    </button>

                    <button
                      type="button"
                      data-testid="export-glb-btn"
                      onClick={() => setExportGlbSeq((s) => s + 1)}
                      className="flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-medium bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/40 transition-colors ml-auto"
                    >
                      <Download size={10} className="shrink-0" />
                      <span>.GLB</span>
                    </button>
                  </div>

                  <form
                    onSubmit={handleApplyTilesetUrl}
                    className="flex items-center gap-1 w-full"
                  >
                    <input
                      type="url"
                      value={tilesetDraftUrl}
                      onChange={(e) => setTilesetDraftUrl(e.target.value)}
                      placeholder="URL OGC 3D Tiles (tileset.json — NASA 3DTilesRendererJS)"
                      aria-label="URL OGC 3D Tiles tileset.json"
                      className="flex-1 min-w-0 bg-white/6 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="submit"
                      className="px-2 py-1 rounded-lg text-[11px] font-medium bg-sky-500/25 hover:bg-sky-500/35 text-sky-200 border border-sky-400/40 transition-colors whitespace-nowrap"
                    >
                      3D Tiles
                    </button>
                    {activeTilesetUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setTilesetDraftUrl('');
                          setActiveTilesetUrl(null);
                          setTilesStatus({ state: 'idle' });
                        }}
                        className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
                        aria-label="Réinitialiser le tileset 3D"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </form>

                  <div className="w-full flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-white/8">
                    <span className="truncate">
                      {tilesStatus.state !== 'idle' && tilesStatus.message
                        ? tilesStatus.message
                        : terrainStats.loading
                        ? 'Extraction DEM AWS Terrarium & satellite Esri...'
                        : terrainStats.error
                        ? terrainStats.error
                        : terrainStats.maxElevM !== undefined
                        ? `DEM Terrarium + Satellite Esri · ${terrainStats.minElevM}m → ${terrainStats.maxElevM}m (${((terrainStats.spanMeters ?? 0) / 1000).toFixed(1)} km)`
                        : 'Bloc topographique 3D réel prêt'}
                    </span>
                    <span className="tabular-nums text-slate-500 shrink-0 ml-2">
                      {terrainCenter.lat.toFixed(3)}°, {terrainCenter.lon.toFixed(3)}°
                    </span>
                  </div>
                </div>
              )}

              {engineMode === 'three-urban-city' && (
                <>
                  <button
                    type="button"
                    data-testid="urban-style-osm"
                    onClick={() => setUrbanStyle('osm-architect')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      urbanStyle === 'osm-architect'
                        ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <Building2 size={12} />
                    <span>Architecte OSM</span>
                  </button>

                  <button
                    type="button"
                    data-testid="urban-style-voxcity"
                    onClick={() => setUrbanStyle('voxcity')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      urbanStyle === 'voxcity'
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <Box size={12} />
                    <span>VoxCity 3D</span>
                  </button>

                  <button
                    type="button"
                    data-testid="urban-style-procedural"
                    onClick={() => setUrbanStyle('procedural')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      urbanStyle === 'procedural'
                        ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                        : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <Layers size={12} />
                    <span>Cité Procédurale</span>
                  </button>

                  <button
                    type="button"
                    data-testid="urban-preset-paris"
                    onClick={() =>
                      setUrbanOverrideCoords({
                        lat: 48.8606,
                        lon: 2.3376,
                        name: 'Paris · Louvre',
                      })
                    }
                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-white/5 hover:bg-white/12 text-sky-200 border border-white/10 transition-colors"
                    title="Charger les empreintes réelles OpenStreetMap de Paris"
                  >
                    <MapPin size={11} />
                    <span>Paris OSM</span>
                  </button>

                  <button
                    type="button"
                    data-testid="urban-export-glb-btn"
                    onClick={() => setExportGlbSeq((s) => s + 1)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/35 transition-colors"
                  >
                    <Download size={11} />
                    <span>.GLB</span>
                  </button>

                  <label className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-amber-200 ml-auto">
                    <Sun size={12} />
                    <input
                      type="range"
                      min={0}
                      max={23.9}
                      step={0.5}
                      value={solarHour}
                      onChange={(e) => setSolarHour(Number(e.target.value))}
                      aria-label="Ombres solaires urbaines UTC"
                      className="w-16 accent-amber-400 cursor-pointer"
                    />
                    <span className="tabular-nums text-[10px] text-slate-300 w-[56px] text-right">
                      {formattedSolarHour}
                    </span>
                  </label>

                  <div className="w-full flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-white/8">
                    <span>
                      {osmUrbanLoading
                        ? 'Chargement des bâtiments et routes OpenStreetMap Overpass...'
                        : urbanStyle === 'voxcity' && urbanStats?.voxelAnalysis
                        ? `VoxCity 3D (${urbanStats.sourceLabel}) : ${urbanStats.voxelAnalysis.buildingVoxelCount} voxels bâti · ${urbanStats.voxelAnalysis.canopyVoxelCount} canopée · H moy. ${urbanStats.voxelAnalysis.meanHeightM}m · SVF ${urbanStats.voxelAnalysis.estimatedSvf}`
                        : urbanStats
                        ? `${urbanStats.sourceLabel} : ${urbanStats.buildingCount} bâtiments · ${urbanStats.roadCount} voies · ${urbanStats.treeCount} arbres`
                        : 'Studio urbain 3D prêt'}
                    </span>
                    <span className="tabular-nums text-slate-500">
                      {urbanCenter.lat.toFixed(4)}°, {urbanCenter.lon.toFixed(4)}°
                    </span>
                  </div>
                </>
              )}

              {/* Compact Live GodsEye Feed Summary when active */}
              {osintEnabled &&
                (engineMode === 'maplibre-deck' || engineMode === 'three-planet') && (
                <div className="w-full flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-white/8">
                  <span>
                    {osintLoading && !osintFeed
                      ? 'Synchronisation des flux GodsEye (USGS · CelesTrak · OpenSky)...'
                      : osintFeed
                      ? `GodsEye en direct : ${osintFeed.quakes.length} séismes M2.5+ · ${osintFeed.satellites.length} satellites · ${osintFeed.aircraft.length} vols`
                      : 'Flux GodsEye prêt'}
                  </span>
                  <span className="tabular-nums text-slate-500">
                    {activeCenter.lat.toFixed(2)}°, {activeCenter.lon.toFixed(2)}°
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Honest 34-Engine Geospatial & Urban 3D Architecture Matrix Modal (portaled above all HUD layers) */}
      {enginesModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="engines-matrix-modal"
            className="fixed inset-0 z-[999] bg-black/75 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Matrice des 34 moteurs géospatiaux et urbains 3D"
            onClick={() => setEnginesModalOpen(false)}
          >
            <div
              className="w-full max-w-2xl max-h-[84vh] bg-[#091122] border border-white/20 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Architecture 3D Multi-Moteurs — {GEOSPATIAL_3D_ENGINES_REGISTRY.length} dépôts
                    géospatiaux &amp; urbains
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {engineCounts.active} actifs en WebGL · {engineCounts.compatible} standards
                    ouverts compatibles · {engineCounts.desktop} SDK desktop C++/Unreal/Unity hors
                    navigateur
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="close-engines-matrix-btn"
                  onClick={() => setEnginesModalOpen(false)}
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200"
                  aria-label="Fermer la fenêtre des moteurs 3D"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="px-4 py-2 border-b border-white/10 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'all', label: `Tous (${GEOSPATIAL_3D_ENGINES_REGISTRY.length})` },
                    { id: 'active-runtime', label: `Actifs WebGL (${engineCounts.active})` },
                    {
                      id: 'compatible-protocol',
                      label: `Standards ouverts (${engineCounts.compatible})`,
                    },
                    {
                      id: 'native-desktop-only',
                      label: `Desktop natif (${engineCounts.desktop})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setEnginesFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                      enginesFilter === tab.id
                        ? 'bg-sky-500 text-white'
                        : 'bg-white/10 text-slate-300 hover:bg-white/15'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {filteredEngines.map((engine) => {
                  const statusMeta = ENGINE_STATUS_LABELS[engine.status];
                  return (
                    <div
                      key={engine.id}
                      className="flex items-start justify-between gap-3 px-3 py-2 rounded-xl bg-slate-900/90 border border-white/10"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-mono text-slate-500">
                            #{String(engine.id).padStart(2, '0')}
                          </span>
                          <span className="text-xs font-semibold text-white">{engine.name}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-md border ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                          {engine.runtimeRole}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <a
                          href={engine.repoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Dépôt Git de ${engine.name}`}
                          title={engine.repoUrl}
                          className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 transition-colors"
                        >
                          <ExternalLink size={12} />
                        </a>
                        {engine.targetMode && (
                          <button
                            type="button"
                            onClick={() => {
                              setEngineMode(engine.targetMode!);
                              if (engine.id === 20 || engine.id === 23) {
                                setOsmBuildingsEnabled(true);
                              }
                              if (engine.id === 9 || engine.id === 25) {
                                setOsintEnabled(true);
                              }
                              if (engine.id === 30) {
                                setUrbanStyle('voxcity');
                              } else if (engine.id === 31 || engine.id === 33 || engine.id === 34) {
                                setUrbanStyle('procedural');
                              } else if (
                                engine.id === 26 ||
                                engine.id === 27 ||
                                engine.id === 29 ||
                                engine.id === 32
                              ) {
                                setUrbanStyle('osm-architect');
                              }
                              setEnginesModalOpen(false);
                            }}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 border border-sky-400/30 transition-colors"
                          >
                            Ouvrir
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
