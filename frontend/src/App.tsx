import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Droplets,
  Loader2,
  AlertTriangle,
  Activity,
  Satellite,
  Database,
  MapPin,
  X,
  MessageSquare,
  LogIn,
  LogOut,
} from 'lucide';
import {
  AnalysisResponse,
  BasemapId,
  GeeDatasetItem,
  GeeExecutionResult,
  GeocodeResult,
  LiveSpectralTile,
  MapOverlayMode,
  SoilMoistureHeatmapData,
  SoilMoistureParam,
  SpectralIndexItem,
  StudioTab,
} from './types';
import {
  executeGeeScript,
  fetchEarthScience,
  fetchGemmaBrief,
  fetchLiveSpectralTile,
  fetchNasaSoilHeatmap,
  geocodePlace,
  runHydricAnalysis,
  updateCachedAnalysisBrief,
  updateCachedAnalysisEarthScience,
} from './services/api';
import {
  LocalGeoTarget,
  parseGeoFilesFallback,
  pickGeoFolderNative,
} from './services/localGeoLoader';
import { MapCanvas } from './components/MapCanvas';

const TelemetryView = React.lazy(() =>
  import('./components/TelemetryView').then((m) => ({ default: m.TelemetryView }))
);
const SatelliteView = React.lazy(() =>
  import('./components/SatelliteView').then((m) => ({ default: m.SatelliteView }))
);
const CatalogView = React.lazy(() =>
  import('./components/CatalogView').then((m) => ({ default: m.CatalogView }))
);
const AssistantView = React.lazy(() =>
  import('./components/AssistantView').then((m) => ({ default: m.AssistantView }))
);
const PhoneShell = React.lazy(() =>
  import('./components/phone/PhoneShell').then((m) => ({ default: m.PhoneShell }))
);
const PhoneAssistantScreen = React.lazy(() =>
  import('./components/phone/PhoneAssistantScreen').then((m) => ({ default: m.PhoneAssistantScreen }))
);
const TabletShell = React.lazy(() =>
  import('./components/tablet/TabletShell').then((m) => ({ default: m.TabletShell }))
);
const DesktopShell = React.lazy(() =>
  import('./components/desktop/DesktopShell').then((m) => ({ default: m.DesktopShell }))
);
import { useFirebaseAuth } from './contexts/FirebaseAuthContext';
import { useViewportLayout } from './hooks/useViewportLayout';
import {
  computeLandscapeSplit,
  LandscapeSplitMode,
  SheetDetent,
} from './utils/viewportLayout';
import { pickDefaultCompareIndex } from './utils/spectralCompare';
import type { SpectralScope } from './utils/spectralAdvisor';

export const App: React.FC = () => {
  const {
    user,
    authBusy,
    authError,
    savedAnalyses,
    clearAuthError,
    signInWithGoogle,
    signOutUser,
    saveAnalysis,
    removeSavedAnalysis,
  } = useFirebaseAuth();

  // Google Maps Platform Demo Key quota banner state
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Core spatial state — Mandatory Empty State on startup (zero mock data)
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lon: number; name?: string } | null>(null);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number }>({ lat: 31.63, lon: -7.99 });
  const mapCenterRef = useRef<{ lat: number; lon: number }>({ lat: 31.63, lon: -7.99 });
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Independent 3-shell device classifier: 'phone' | 'tablet' | 'desktop'
  const viewport = useViewportLayout();
  const [sheetDetent, setSheetDetent] = useState<SheetDetent>('compact');
  const [phoneBasemapPickerOpen, setPhoneBasemapPickerOpen] = useState(false);
  const [landscapeSplitMode, setLandscapeSplitMode] = useState<LandscapeSplitMode>('map-major');
  const landscapeSplit = computeLandscapeSplit(landscapeSplitMode);

  // Studio dock & tabs
  const [dockOpen, setDockOpen] = useState(false);
  const [emptyBannerDismissed, setEmptyBannerDismissed] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>('telemetry');

  // Map & live satellite overlays
  const [basemap, setBasemap] = useState<BasemapId>('sentinel2');
  const [overlayMode, setOverlayMode] = useState<MapOverlayMode>('none');
  const [opacity, setOpacity] = useState<number>(0.78);

  // Live Sentinel-2 Planetary Computer spectral index state (Left / Primary + Right / Compare)
  const [activeSpectralIndex, setActiveSpectralIndex] = useState<string>('NDWI');
  const [spectralTile, setSpectralTile] = useState<LiveSpectralTile | null>(null);
  const [spectralLoading, setSpectralLoading] = useState(false);
  const [applyingIndex, setApplyingIndex] = useState<string | null>(null);
  const [spectralError, setSpectralError] = useState<string | null>(null);
  const [spectralScope, setSpectralScope] = useState<SpectralScope>('map');
  const [spectralScopeSeq, setSpectralScopeSeq] = useState(0);

  // Executable GEE Engine state
  const [geeExecution, setGeeExecution] = useState<GeeExecutionResult | null>(null);
  const [geeLoading, setGeeLoading] = useState(false);
  const [geeError, setGeeError] = useState<string | null>(null);
  const [geeExecSeq, setGeeExecSeq] = useState(0);
  const [executingGeeId, setExecutingGeeId] = useState<string | null>(null);

  const [compareMode, setCompareMode] = useState(false);
  const [compareRightIndex, setCompareRightIndex] = useState<string>('NDVI');
  const [compareRightTile, setCompareRightTile] = useState<LiveSpectralTile | null>(null);
  const [compareRightLoading, setCompareRightLoading] = useState(false);
  const [compareRightError, setCompareRightError] = useState<string | null>(null);

  // NASA POWER Regional Soil Moisture Heatmap state
  const [soilHeatmap, setSoilHeatmap] = useState<SoilMoistureHeatmapData | null>(null);
  const [soilHeatmapLoading, setSoilHeatmapLoading] = useState(false);
  const [soilHeatmapError, setSoilHeatmapError] = useState<string | null>(null);
  const [soilHeatmapParam, setSoilHeatmapParam] = useState<SoilMoistureParam>('GWETTOP');

  // Search, GPS & Local GeoJSON folder state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [localTargets, setLocalTargets] = useState<LocalGeoTarget[]>([]);
  const [gpsBusy, setGpsBusy] = useState(false);

  const fallbackInputRef = useRef<HTMLInputElement>(null);
  const isNativeFsSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

  const resolveSpectralTarget = useCallback(
    (scopeOverride?: SpectralScope) => {
      const activeScope = scopeOverride ?? spectralScope;
      const center = mapCenterRef.current;
      if (!selectedCoords) return center;
      if (activeScope === 'map') {
        const dist = Math.hypot(
          center.lat - selectedCoords.lat,
          center.lon - selectedCoords.lon
        );
        if (dist > 0.8) {
          return center;
        }
      }
      return selectedCoords;
    },
    [spectralScope, selectedCoords]
  );

  const loadSpectralTileFor = useCallback(async (lat: number, lon: number, indexCode: string) => {
    setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
    setActiveSpectralIndex(indexCode);
    setApplyingIndex(indexCode);
    setSpectralLoading(true);
    setSpectralError(null);
    try {
      const tile = await fetchLiveSpectralTile({ lat, lon, index: indexCode });
      setSpectralTile(tile);
      setOverlayMode('spectral');
    } catch (err: any) {
      const msg = err.message || 'Impossible de calculer cette couche Sentinel-2.';
      setSpectralError(msg);
      setError(msg);
    } finally {
      setSpectralLoading(false);
      setApplyingIndex(null);
    }
  }, []);

  const loadCompareRightTileFor = useCallback(async (lat: number, lon: number, indexCode: string) => {
    setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
    setCompareRightIndex(indexCode);
    setCompareRightLoading(true);
    setCompareRightError(null);
    try {
      const tile = await fetchLiveSpectralTile({ lat, lon, index: indexCode });
      setCompareRightTile(tile);
      setOverlayMode('spectral');
    } catch (err: any) {
      const msg = err.message || 'Impossible de calculer la couche de comparaison Sentinel-2.';
      setCompareRightError(msg);
      setError(msg);
    } finally {
      setCompareRightLoading(false);
    }
  }, []);

  const soilHeatmapReqIdRef = useRef(0);
  const loadSoilHeatmapFor = useCallback(
    async (lat: number, lon: number, param: SoilMoistureParam) => {
      const reqId = ++soilHeatmapReqIdRef.current;
      setSoilHeatmapLoading(true);
      setSoilHeatmapError(null);
      try {
        const data = await fetchNasaSoilHeatmap({ lat, lon, param });
        if (soilHeatmapReqIdRef.current !== reqId) return;
        setSoilHeatmap(data);
      } catch (err: any) {
        if (soilHeatmapReqIdRef.current !== reqId) return;
        setSoilHeatmapError(err.message || 'Carte thermique NASA POWER indisponible.');
      } finally {
        if (soilHeatmapReqIdRef.current === reqId) {
          setSoilHeatmapLoading(false);
        }
      }
    },
    []
  );

  const analysisReqIdRef = useRef(0);
  const [briefLoading, setBriefLoading] = useState(false);
  const [earthScienceLoading, setEarthScienceLoading] = useState(false);

  const executeAnalysis = useCallback(
    async (lat: number, lon: number, name?: string, idxOverride?: string) => {
      const reqId = ++analysisReqIdRef.current;
      const targetIdx = idxOverride ?? activeSpectralIndex;
      setSelectedCoords({ lat, lon, name });
      setDockOpen(true);
      setLandscapeSplitMode((prev) => (prev === 'map-only' ? 'map-major' : prev));
      setIsLoading(true);
      setError(null);
      setSearchResults([]);

      try {
        const res = await runHydricAnalysis({
          latitude: lat,
          longitude: lon,
          place_name: name,
          radius_m: 2000,
          spectral_index: targetIdx,
          skip_gemma: true,
        });
        if (analysisReqIdRef.current !== reqId) return;

        setAnalysis(res);
        setActiveTab('telemetry');
        setOverlayMode((prev) => (prev === 'none' ? 'smap' : prev));
        if (overlayMode === 'spectral' || compareMode) {
          loadSpectralTileFor(lat, lon, targetIdx);
        }
        if (overlayMode === 'soil_heatmap') {
          loadSoilHeatmapFor(lat, lon, soilHeatmapParam);
        }
        if (compareMode) {
          loadCompareRightTileFor(lat, lon, compareRightIndex);
        }

        // Upgrade cloud brief asynchronously without blocking telemetry
        if (res.gemma_advisor.mode !== 'cloud_gemma') {
          setBriefLoading(true);
          fetchGemmaBrief({
            latitude: lat,
            longitude: lon,
            place_name: name,
            radius_m: 2000,
          })
            .then((gemma) => {
              updateCachedAnalysisBrief(
                { latitude: lat, longitude: lon, radius_m: 2000, spectral_index: targetIdx },
                gemma
              );
              if (analysisReqIdRef.current !== reqId) return;
              setAnalysis((prev) => (prev ? { ...prev, gemma_advisor: gemma } : prev));
            })
            .catch(() => {})
            .finally(() => {
              if (analysisReqIdRef.current === reqId) setBriefLoading(false);
            });
        }

        // Load multi-disciplinary Earth Science APIs (SoilGrids, USGS, GBIF, ESA Copernicus) in parallel
        if (!res.earth_science) {
          setEarthScienceLoading(true);
          fetchEarthScience({ lat, lon })
            .then((earthScience) => {
              updateCachedAnalysisEarthScience(
                { latitude: lat, longitude: lon, radius_m: 2000, spectral_index: targetIdx },
                earthScience
              );
              if (analysisReqIdRef.current !== reqId) return;
              setAnalysis((prev) => (prev ? { ...prev, earth_science: earthScience } : prev));
            })
            .catch(() => {})
            .finally(() => {
              if (analysisReqIdRef.current === reqId) setEarthScienceLoading(false);
            });
        } else {
          setEarthScienceLoading(false);
        }
      } catch (err: any) {
        if (analysisReqIdRef.current === reqId) {
          setError(err.message || "Erreur lors de l'analyse satellitaire.");
        }
      } finally {
        if (analysisReqIdRef.current === reqId) {
          setIsLoading(false);
        }
      }
    },
    [
      activeSpectralIndex,
      overlayMode,
      compareMode,
      compareRightIndex,
      soilHeatmapParam,
      loadSpectralTileFor,
      loadSoilHeatmapFor,
      loadCompareRightTileFor,
    ]
  );

  const handleSelectMapLocation = useCallback(
    (lat: number, lon: number, name?: string) => {
      executeAnalysis(lat, lon, name);
    },
    [executeAnalysis]
  );

  const handleMapCenterChange = useCallback((lat: number, lon: number) => {
    mapCenterRef.current = { lat, lon };
  }, []);

  // Sync mapCenter state only when a view that displays coordinates (Satellite GEE script / Assistant) is opened
  useEffect(() => {
    const needsCenter =
      (activeTab === 'satellite' || activeTab === 'assistant') &&
      (viewport.isDesktopShell
        ? dockOpen
        : viewport.isPhone
        ? sheetDetent !== 'compact'
        : landscapeSplitMode !== 'map-only');
    if (needsCenter) {
      setMapCenter(mapCenterRef.current);
    }
  }, [activeTab, dockOpen, viewport.isDesktopShell, viewport.isPhone, sheetDetent, landscapeSplitMode]);

  const handleReanalyzeBrief = useCallback(() => {
    if (!selectedCoords) return;
    const reqId = analysisReqIdRef.current;
    setBriefLoading(true);
    fetchGemmaBrief({
      latitude: selectedCoords.lat,
      longitude: selectedCoords.lon,
      place_name: selectedCoords.name,
      radius_m: 2000,
      force_refresh: true,
    })
      .then((gemma) => {
        updateCachedAnalysisBrief(
          {
            latitude: selectedCoords.lat,
            longitude: selectedCoords.lon,
            radius_m: 2000,
            spectral_index: activeSpectralIndex,
          },
          gemma
        );
        if (analysisReqIdRef.current !== reqId) return;
        setAnalysis((prev) => (prev ? { ...prev, gemma_advisor: gemma } : prev));
      })
      .catch(() => {})
      .finally(() => {
        if (analysisReqIdRef.current === reqId) setBriefLoading(false);
      });
  }, [selectedCoords, activeSpectralIndex]);

  const handleApplyIndexByName = useCallback(
    (shortName: string) => {
      const target = resolveSpectralTarget();
      loadSpectralTileFor(target.lat, target.lon, shortName);
    },
    [resolveSpectralTarget, loadSpectralTileFor]
  );

  const handleApplyCompareRightIndex = useCallback(
    (shortName: string) => {
      const target = resolveSpectralTarget();
      loadCompareRightTileFor(target.lat, target.lon, shortName);
    },
    [resolveSpectralTarget, loadCompareRightTileFor]
  );

  const handleToggleCompareMode = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        setCompareMode(false);
        return;
      }
      if (basemap === 'google') {
        setBasemap('sentinel2');
      }
      const nextRight = pickDefaultCompareIndex(activeSpectralIndex, compareRightIndex);
      setCompareMode(true);
      setOverlayMode('spectral');
      const target = resolveSpectralTarget();

      if (!spectralTile || spectralTile.index !== activeSpectralIndex) {
        loadSpectralTileFor(target.lat, target.lon, activeSpectralIndex);
      }
      if (!compareRightTile || compareRightTile.index !== nextRight) {
        loadCompareRightTileFor(target.lat, target.lon, nextRight);
      }
    },
    [
      basemap,
      activeSpectralIndex,
      compareRightIndex,
      resolveSpectralTarget,
      spectralTile,
      compareRightTile,
      loadSpectralTileFor,
      loadCompareRightTileFor,
    ]
  );

  const handleSwapCompareIndices = useCallback(() => {
    setActiveSpectralIndex(compareRightIndex);
    setCompareRightIndex(activeSpectralIndex);
    setSpectralTile(compareRightTile);
    setCompareRightTile(spectralTile);
    setSpectralError(compareRightError);
    setCompareRightError(spectralError);
  }, [
    activeSpectralIndex,
    compareRightIndex,
    spectralTile,
    compareRightTile,
    spectralError,
    compareRightError,
  ]);

  const handleChangeOverlayMode = useCallback(
    (mode: MapOverlayMode) => {
      if (mode !== 'none') {
        setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
      }
      setOverlayMode(mode);
      if (mode !== 'spectral') {
        setCompareMode(false);
      }
      if (mode === 'soil_heatmap') {
        const target = selectedCoords ?? mapCenterRef.current;
        loadSoilHeatmapFor(target.lat, target.lon, soilHeatmapParam);
      }
    },
    [selectedCoords, soilHeatmapParam, loadSoilHeatmapFor]
  );

  const handleChangeSoilHeatmapParam = useCallback(
    (param: SoilMoistureParam) => {
      setSoilHeatmapParam(param);
      const target = selectedCoords ?? mapCenterRef.current;
      loadSoilHeatmapFor(target.lat, target.lon, param);
    },
    [selectedCoords, loadSoilHeatmapFor]
  );

  const handleChangeSpectralScope = useCallback(
    (scope: SpectralScope) => {
      setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
      setSpectralScope(scope);
      const target = resolveSpectralTarget(scope);

      if (scope === 'map') {
        setSpectralScopeSeq((s) => s + 1);
        const coversTarget = Boolean(
          spectralTile?.bbox &&
            target.lon >= spectralTile.bbox[0] &&
            target.lat >= spectralTile.bbox[1] &&
            target.lon <= spectralTile.bbox[2] &&
            target.lat <= spectralTile.bbox[3]
        );
        if (
          overlayMode !== 'spectral' ||
          !spectralTile ||
          spectralTile.index !== activeSpectralIndex ||
          !coversTarget
        ) {
          loadSpectralTileFor(target.lat, target.lon, activeSpectralIndex);
        }
        return;
      }

      if (overlayMode !== 'spectral') {
        if (!spectralTile || spectralTile.index !== activeSpectralIndex) {
          loadSpectralTileFor(target.lat, target.lon, activeSpectralIndex);
        } else {
          setOverlayMode('spectral');
        }
      }
    },
    [overlayMode, resolveSpectralTarget, spectralTile, activeSpectralIndex, loadSpectralTileFor]
  );

  const handleApplyCatalogIndex = useCallback(
    (idx: SpectralIndexItem) => {
      const target = resolveSpectralTarget();
      loadSpectralTileFor(target.lat, target.lon, idx.short_name);
      // On Phone, jump straight to the Map so the user sees the applied Sentinel-2 index live
      if (viewport.isPhone) {
        setSheetDetent('compact');
      }
    },
    [resolveSpectralTarget, loadSpectralTileFor, viewport.isPhone]
  );

  const geeReqIdRef = useRef(0);
  const handleExecuteGeeScript = useCallback(
    async (script: string, datasetId?: string) => {
      const reqId = ++geeReqIdRef.current;
      setGeeLoading(true);
      setGeeError(null);
      if (datasetId) setExecutingGeeId(datasetId);
      setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
      const fallback = selectedCoords ?? mapCenterRef.current;
      try {
        const result = await executeGeeScript({
          script,
          latitude: fallback.lat,
          longitude: fallback.lon,
        });
        if (geeReqIdRef.current !== reqId) return;
        setGeeExecution(result);
        setOverlayMode('gee');
        setCompareMode(false);
        setGeeExecSeq((s) => s + 1);
      } catch (err: any) {
        if (geeReqIdRef.current !== reqId) return;
        const msg = err?.message || "Impossible d'exécuter ce script GEE sur la carte.";
        setGeeError(msg);
        setError(msg);
      } finally {
        if (geeReqIdRef.current === reqId) {
          setGeeLoading(false);
          setExecutingGeeId(null);
        }
      }
    },
    [selectedCoords]
  );

  const handleExecuteGeeDataset = useCallback(
    async (ds: GeeDatasetItem) => {
      const target = selectedCoords ?? mapCenterRef.current;
      const safeName = ds.title.replace(/'/g, '');
      const script =
        ds.sample_code?.trim() ||
        `// GEE Dataset · ${safeName}
var point = ee.Geometry.Point([${target.lon.toFixed(5)}, ${target.lat.toFixed(5)}]);
var col = ee.ImageCollection('${ds.id}').filterBounds(point);
Map.centerObject(point, 10);
Map.addLayer(col.first(), {min: -0.5, max: 0.8, palette: ['#0f172a', '#0284c7', '#10b981', '#f59e0b']}, '${safeName}');`;
      await handleExecuteGeeScript(script, ds.id);
      if (viewport.isPhone) {
        setSheetDetent('compact');
      }
    },
    [selectedCoords, handleExecuteGeeScript, viewport.isPhone]
  );

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const found = await geocodePlace(query.trim());
      setSearchResults(found);
      if (found.length === 0) {
        setError('Aucun lieu trouvé. Essayez une ville, un lac ou un barrage.');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSearching(false);
    }
  };

  const handleGps = () => {
    if (!navigator.geolocation) {
      setError("La géolocalisation GPS n'est pas supportée sur cet appareil.");
      return;
    }
    setGpsBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        executeAnalysis(pos.coords.latitude, pos.coords.longitude, 'Ma Position GPS');
      },
      (err) => {
        setGpsBusy(false);
        setError(`GPS indisponible : ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handlePickNativeFolder = async () => {
    setError(null);
    try {
      const targets = await pickGeoFolderNative();
      setLocalTargets(targets);
      if (targets.length === 0) {
        setError('Aucun fichier .geojson ou .json avec coordonnées trouvé dans ce dossier.');
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') setError(err.message);
    }
  };

  const handlePickFolder = () => {
    if (isNativeFsSupported) {
      void handlePickNativeFolder();
    } else {
      fallbackInputRef.current?.click();
    }
  };

  const handleFallbackFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setError(null);
    const targets = await parseGeoFilesFallback(e.target.files);
    setLocalTargets(targets);
    if (targets.length === 0) {
      setError('Aucun fichier .geojson ou .json géolocalisé détecté dans ce dossier.');
    }
  };

  const handleReset = useCallback(() => {
    setAnalysis(null);
    setSelectedCoords(null);
    setSpectralTile(null);
    setSpectralScope('map');
    setSoilHeatmap(null);
    setSoilHeatmapError(null);
    setGeeExecution(null);
    setGeeError(null);
    setExecutingGeeId(null);
    setCompareMode(false);
    setCompareRightTile(null);
    setCompareRightError(null);
    setOverlayMode('none');
    setError(null);
    setSpectralError(null);
    setLocalTargets([]);
    setDockOpen(false);
    setSheetDetent('compact');
    setEmptyBannerDismissed(false);
  }, []);

  const handlePhoneSelectMap = useCallback(() => {
    setSheetDetent('compact');
  }, []);

  const handlePhoneSelectStudioTab = useCallback((tab: StudioTab) => {
    setActiveTab(tab);
    setSheetDetent('major');
  }, []);

  const handleSaveCurrentAnalysis = useCallback(async () => {
    if (!analysis) return;
    await saveAnalysis(analysis, activeSpectralIndex);
  }, [analysis, activeSpectralIndex, saveAnalysis]);

  const handleDeleteSavedZone = useCallback(
    (id: string) => {
      removeSavedAnalysis(id).catch((err: any) => {
        setError(err?.message || 'Suppression impossible.');
      });
    },
    [removeSavedAnalysis]
  );

  const headerMorphIcon =
    activeTab === 'telemetry'
      ? Activity
      : activeTab === 'satellite'
      ? Satellite
      : activeTab === 'catalog'
      ? Database
      : activeTab === 'assistant'
      ? MessageSquare
      : Droplets;

  const activeError = error || authError;

  const studioFallback = (
    <div className="spatial-card rounded-2xl p-4 flex items-center gap-2.5 text-xs text-slate-300">
      <MorphIcon icon={Loader2} size={14} className="animate-spin text-sky-400 shrink-0" reducedMotion="user" />
      <span>Chargement du module Studio...</span>
    </div>
  );

  const studioContent = (
    <React.Suspense fallback={studioFallback}>
      <div key={activeTab} className="phi-enter-up space-y-phi-3">
        {activeTab === 'telemetry' && (
          <TelemetryView
            data={analysis}
            activeSpectralIndex={activeSpectralIndex}
            spectralTile={spectralTile}
            compareMode={compareMode}
            compareRightIndex={compareRightIndex}
            compareRightTile={compareRightTile}
            spectralScope={spectralScope}
            onSelectSpectralIndex={handleApplyIndexByName}
            earthScienceLoading={earthScienceLoading}
            isSignedIn={Boolean(user)}
            savedAnalyses={savedAnalyses}
            onSaveAnalysis={handleSaveCurrentAnalysis}
            onRequireSignIn={signInWithGoogle}
            onSelectSavedZone={handleSelectMapLocation}
            onDeleteSavedZone={handleDeleteSavedZone}
          />
        )}

        {activeTab === 'satellite' && (
          <SatelliteView
            data={analysis}
            overlayMode={overlayMode}
            onChangeOverlayMode={handleChangeOverlayMode}
            opacity={opacity}
            onChangeOpacity={setOpacity}
            activeSpectralIndex={activeSpectralIndex}
            spectralTile={spectralTile}
            spectralLoading={spectralLoading}
            spectralError={spectralError}
            onApplySpectralIndex={handleApplyIndexByName}
            spectralScope={spectralScope}
            onChangeSpectralScope={handleChangeSpectralScope}
            hasSelectedCoords={Boolean(selectedCoords)}
            soilHeatmap={soilHeatmap}
            soilHeatmapLoading={soilHeatmapLoading}
            soilHeatmapError={soilHeatmapError}
            soilHeatmapParam={soilHeatmapParam}
            onChangeSoilHeatmapParam={handleChangeSoilHeatmapParam}
            compareMode={compareMode}
            onToggleCompareMode={handleToggleCompareMode}
            compareRightIndex={compareRightIndex}
            compareRightTile={compareRightTile}
            compareRightLoading={compareRightLoading}
            compareRightError={compareRightError}
            onApplyCompareRightIndex={handleApplyCompareRightIndex}
            onSwapCompareIndices={handleSwapCompareIndices}
            geeExecution={geeExecution}
            geeLoading={geeLoading}
            geeError={geeError}
            onExecuteGeeScript={(script) => void handleExecuteGeeScript(script)}
            mapCenter={mapCenter}
          />
        )}

        {activeTab === 'catalog' && (
          <CatalogView
            activeSpectralIndex={activeSpectralIndex}
            isSpectralActive={overlayMode === 'spectral' && Boolean(spectralTile)}
            applyingIndex={applyingIndex}
            onApplySpectralIndex={handleApplyCatalogIndex}
            executingGeeId={executingGeeId}
            onExecuteGeeDataset={(ds) => void handleExecuteGeeDataset(ds)}
          />
        )}

        {activeTab === 'assistant' && !viewport.isPhone && (
          <AssistantView
            analysis={analysis}
            selectedCoords={selectedCoords}
            mapCenter={mapCenter}
            activeSpectralIndex={activeSpectralIndex}
            onReanalyzeBrief={handleReanalyzeBrief}
            briefLoading={isLoading || briefLoading}
          />
        )}
      </div>
    </React.Suspense>
  );

  const phoneAssistantScreen = (
    <React.Suspense fallback={studioFallback}>
      <PhoneAssistantScreen
        analysis={analysis}
        selectedCoords={selectedCoords}
        mapCenter={mapCenter}
        activeSpectralIndex={activeSpectralIndex}
        onReanalyzeBrief={handleReanalyzeBrief}
        briefLoading={isLoading || briefLoading}
      />
    </React.Suspense>
  );

  const searchDropdowns = (
    <>
      {searchResults.length > 0 && (
        <ul
          aria-label="Résultats de recherche"
          className={`spatial-panel phi-menu-enter absolute top-12 inset-x-0 rounded-2xl overflow-hidden divide-y divide-white/[0.06] z-40 max-h-60 overflow-y-auto ${
            viewport.isPhone ? 'mobile-scroller' : 'scroller'
          }`}
        >
          {searchResults.map((r, i) => (
            <li key={`${r.latitude}-${r.longitude}-${i}`}>
              <button
                type="button"
                onClick={() => {
                  setQuery(r.name.split(',')[0]);
                  executeAnalysis(r.latitude, r.longitude, r.name.split(',').slice(0, 2).join(','));
                }}
                className="w-full px-phi-3 py-phi-2 text-left hover:bg-white/[0.07] flex items-center gap-phi-2 text-phi-caption text-slate-200 phi-transition"
              >
                <MorphIcon icon={MapPin} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
                <span className="line-clamp-1">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {localTargets.length > 0 && (
        <div className="spatial-panel phi-menu-enter absolute top-12 inset-x-0 rounded-2xl p-phi-3 space-y-phi-2 z-40">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-sky-300">
              Cibles GeoJSON locales ({localTargets.length})
            </span>
            <button
              type="button"
              onClick={() => setLocalTargets([])}
              className="text-slate-400 hover:text-white phi-transition"
              aria-label="Fermer les cibles locales"
            >
              <MorphIcon icon={X} size={13} reducedMotion="user" />
            </button>
          </div>
          <div className="flex flex-wrap gap-phi-1">
            {localTargets.map((t) => (
              <button
                key={t.fileName}
                type="button"
                onClick={() => {
                  setLocalTargets([]);
                  executeAnalysis(t.latitude, t.longitude, t.fileName);
                }}
                className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-sky-400/20 border border-white/10 text-[11px] text-white font-medium phi-transition"
              >
                {t.fileName} ({t.latitude.toFixed(2)}, {t.longitude.toFixed(2)})
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );

  const authButton = user ? (
    <button
      type="button"
      onClick={signOutUser}
      disabled={authBusy}
      title={`Connecté : ${user.displayName || user.email} — Cliquer pour se déconnecter`}
      aria-label="Se déconnecter du compte Google"
      className="spatial-panel h-11 px-2.5 rounded-2xl text-xs font-medium text-slate-200 hover:text-white hover:border-white/20 inline-flex items-center gap-1.5 phi-transition disabled:opacity-50 shrink-0"
    >
      {user.photoURL ? (
        <img
          src={user.photoURL}
          alt=""
          referrerPolicy="no-referrer"
          className="w-6 h-6 rounded-full ring-1 ring-white/20"
        />
      ) : (
        <span className="w-6 h-6 rounded-full bg-sky-400/20 text-sky-300 flex items-center justify-center text-[10px] font-bold">
          {(user.displayName || user.email || 'U')[0].toUpperCase()}
        </span>
      )}
      <MorphIcon icon={LogOut} size={13} className="text-slate-400" reducedMotion="user" />
    </button>
  ) : (
    <button
      type="button"
      onClick={signInWithGoogle}
      disabled={authBusy}
      aria-label="Se connecter avec Google"
      className="spatial-panel h-11 px-3 rounded-2xl text-xs font-semibold text-slate-200 hover:text-white hover:border-sky-400/40 inline-flex items-center gap-1.5 phi-transition disabled:opacity-50 shrink-0"
    >
      <MorphIcon
        icon={authBusy ? Loader2 : LogIn}
        size={14}
        className={authBusy ? 'animate-spin text-sky-400' : 'text-sky-400'}
        reducedMotion="user"
      />
      {viewport.isDesktopShell && <span>Connexion</span>}
    </button>
  );

  // Map stage bounds per completely independent shell (single persistent MapCanvas instance!)
  const mapStageStyle: React.CSSProperties | undefined = viewport.isPhone
    ? { bottom: 'calc(60px + env(safe-area-inset-bottom))' }
    : viewport.isTablet
    ? { width: `${landscapeSplit.mapPct}%` }
    : undefined;

  const mapStageClass = viewport.isPhone
    ? 'absolute inset-x-0 top-0'
    : viewport.isTablet
    ? 'absolute top-0 left-0 bottom-0 phi-split-transition'
    : 'absolute inset-0';

  const showWelcomeCard = !selectedCoords && !emptyBannerDismissed;

  return (
    <div
      data-device-shell={viewport.deviceShell}
      data-viewport-mode={viewport.mode}
      className="relative w-full h-[100dvh] overflow-hidden bg-[#050811] text-slate-100"
    >
      {/* Hidden local GeoJSON directory fallback input (shared across all 3 independent shells) */}
      <input
        id="geo-folder-fallback"
        name="geo_folder_fallback"
        ref={fallbackInputRef}
        type="file"
        onChange={handleFallbackFiles}
        {...({ webkitdirectory: '', directory: '' } as any)}
        multiple
        className="hidden"
        aria-hidden="true"
      />

      {/* Google Maps Platform Demo Quota Notice (sticky top, non-intrusive) */}
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-3 sm:px-4 py-2 text-[11px] sm:text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* 1. SINGLE PERSISTENT ADAPTIVE MAP STAGE (Never unmounts on resize or rotation) */}
      <div className={mapStageClass} style={mapStageStyle}>
        <MapCanvas
          selectedCoords={selectedCoords}
          analysis={analysis}
          savedAnalyses={savedAnalyses}
          basemap={basemap}
          onChangeBasemap={setBasemap}
          overlayMode={overlayMode}
          opacity={opacity}
          spectralTile={spectralTile}
          spectralLoading={spectralLoading}
          spectralScope={spectralScope}
          spectralScopeSeq={spectralScopeSeq}
          soilHeatmap={soilHeatmap}
          soilHeatmapLoading={soilHeatmapLoading}
          geeExecution={geeExecution}
          geeLoading={geeLoading}
          geeExecSeq={geeExecSeq}
          compareMode={compareMode}
          compareLeftIndex={activeSpectralIndex}
          compareRightIndex={compareRightIndex}
          compareRightTile={compareRightTile}
          compareRightLoading={compareRightLoading}
          onSelectLocation={handleSelectMapLocation}
          onMapCenterChange={handleMapCenterChange}
          dockOpen={dockOpen}
          deviceShell={viewport.deviceShell}
          viewportMode={viewport.mode}
          sheetDetent={sheetDetent}
          landscapeMapPct={landscapeSplit.mapPct}
          onOpenBasemapPicker={viewport.isPhone ? () => setPhoneBasemapPickerOpen(true) : undefined}
        />
      </div>

      {/* Non-blocking Floating Error Toast */}
      {activeError && (
        <div
          role="alert"
          className="fixed top-[62px] left-1/2 -translate-x-1/2 z-50 spatial-panel phi-menu-enter border-rose-500/40 bg-rose-950/90 rounded-2xl px-phi-3 py-phi-2 flex items-center gap-phi-2 text-phi-caption text-rose-100 w-[calc(100vw-20px)] max-w-md shadow-2xl"
        >
          <MorphIcon icon={AlertTriangle} size={15} className="text-rose-400 shrink-0" reducedMotion="user" />
          <span className="flex-1 break-words">{activeError}</span>
          <button
            type="button"
            onClick={() => {
              setError(null);
              clearAuthError();
            }}
            aria-label="Fermer l'alerte"
            className="text-rose-300 hover:text-white phi-transition shrink-0"
          >
            <MorphIcon icon={X} size={14} reducedMotion="user" />
          </button>
        </div>
      )}

      {/* 2A. COMPLETELY INDEPENDENT PHONE UI SHELL */}
      {viewport.isPhone && (
        <React.Suspense fallback={null}>
          <PhoneShell
            viewportHeight={viewport.height}
            gmpQuotaExceeded={gmpQuotaExceeded}
            basemap={basemap}
            onChangeBasemap={setBasemap}
            basemapPickerOpen={phoneBasemapPickerOpen}
            onCloseBasemapPicker={() => setPhoneBasemapPickerOpen(false)}
            activeTab={activeTab}
            sheetDetent={sheetDetent}
            onSelectMap={handlePhoneSelectMap}
            onSelectStudioTab={handlePhoneSelectStudioTab}
            onChangeDetent={setSheetDetent}
            selectedCoords={selectedCoords}
            analysis={analysis}
            isLoading={isLoading}
            query={query}
            onChangeQuery={setQuery}
            searching={searching}
            onSubmitSearch={handleSearch}
            searchDropdowns={searchDropdowns}
            authButton={authButton}
            gpsBusy={gpsBusy}
            onGps={handleGps}
            isNativeFsSupported={isNativeFsSupported}
            onPickFolder={handlePickFolder}
            onReset={handleReset}
            showWelcomeCard={showWelcomeCard}
            onDismissWelcomeCard={() => setEmptyBannerDismissed(true)}
            headerMorphIcon={headerMorphIcon}
            studioContent={studioContent}
            assistantScreen={phoneAssistantScreen}
          />
        </React.Suspense>
      )}

      {/* 2B. COMPLETELY INDEPENDENT TABLET UI SHELL (Golden Ratio 61.8% / 38.2% Split) */}
      {viewport.isTablet && (
        <React.Suspense fallback={null}>
          <TabletShell
            gmpQuotaExceeded={gmpQuotaExceeded}
            splitMode={landscapeSplitMode}
            onChangeSplitMode={setLandscapeSplitMode}
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            hasSelectedCoords={Boolean(selectedCoords)}
            isLoading={isLoading}
            query={query}
            onChangeQuery={setQuery}
            searching={searching}
            onSubmitSearch={handleSearch}
            searchDropdowns={searchDropdowns}
            authButton={authButton}
            gpsBusy={gpsBusy}
            onGps={handleGps}
            isNativeFsSupported={isNativeFsSupported}
            onPickFolder={handlePickFolder}
            onReset={handleReset}
            headerMorphIcon={headerMorphIcon}
            studioContent={studioContent}
          />
        </React.Suspense>
      )}

      {/* 2C. COMPLETELY INDEPENDENT DESKTOP PC UI SHELL */}
      {viewport.isDesktopShell && (
        <React.Suspense fallback={null}>
          <DesktopShell
            gmpQuotaExceeded={gmpQuotaExceeded}
            basemap={basemap}
            dockOpen={dockOpen}
            onToggleDock={() => setDockOpen((o) => !o)}
            onOpenCatalogDock={() => {
              setActiveTab('catalog');
              setDockOpen(true);
            }}
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            selectedCoords={selectedCoords}
            analysis={analysis}
            isLoading={isLoading}
            query={query}
            onChangeQuery={setQuery}
            searching={searching}
            onSubmitSearch={handleSearch}
            searchDropdowns={searchDropdowns}
            authButton={authButton}
            gpsBusy={gpsBusy}
            onGps={handleGps}
            isNativeFsSupported={isNativeFsSupported}
            onPickFolder={handlePickFolder}
            onPickFallbackFolder={() => fallbackInputRef.current?.click()}
            onReset={handleReset}
            showWelcomeCard={showWelcomeCard}
            onDismissWelcomeCard={() => setEmptyBannerDismissed(true)}
            headerMorphIcon={headerMorphIcon}
            studioContent={studioContent}
          />
        </React.Suspense>
      )}
    </div>
  );
};
