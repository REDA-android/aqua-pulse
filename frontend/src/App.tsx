import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import { LiquidGlassSurface } from './components/LiquidGlassSurface';
import {
  Globe,
  Loader2,
  AlertTriangle,
  Activity,
  BellRing,
  Satellite,
  Database,
  MapPin,
  X,
  MessageSquare,
  FlaskConical,
  LogIn,
  LogOut,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide';
import {
  AgentUiAction,
  AlphaEarthLiveResult,
  AnalysisResponse,
  AoiDrawMode,
  AoiPolygon,
  BasemapId,
  BiDateCompareState,
  GeeCloudState,
  GeeDatasetItem,
  GeeExecutionResult,
  GeocodeResult,
  LiveSpectralTile,
  MapOverlayMode,
  SoilMoistureHeatmapData,
  SoilMoistureParam,
  SpectralIndexItem,
  StudioTab,
  WatchedZoneDoc,
  WatchMetric,
  WatchOperator,
  WatchSeverity,
} from './types';
import {
  evaluateWatchZonesApi,
  executeGeeScript,
  fetchAlphaEarthLive,
  fetchEarthScience,
  fetchGeeCloudStatus,
  fetchGemmaBrief,
  fetchLiveSpectralTile,
  fetchNasaSoilHeatmap,
  geocodePlace,
  pollAgentActions,
  runHydricAnalysis,
  syncAgentState,
  updateCachedAnalysisBrief,
  updateCachedAnalysisEarthScience,
  verifyGeeCloudConnection,
} from './services/api';
import {
  clearGeeAccessToken,
  getGeeAccessToken,
  signInWithGoogleEarthEngine,
  subscribeGeeAccessToken,
} from './services/firebase';
import {
  LocalGeoTarget,
  parseGeoFilesFallback,
  pickGeoFolderNative,
} from './services/localGeoLoader';
import { parseGeoJsonToAoi } from './utils/aoiGeometry';
import { countActiveTriggeredAlerts } from './utils/watchlistStore';
import type { MonitoringSubTab } from './components/MonitoringView';
import type { LabSectionId } from './components/ScienceLabView';
import type { AlphaEarthRequestOptions } from './components/AlphaEarthCard';
import { MapCanvas } from './components/MapCanvas';
import { useNetworkProfile } from './hooks/useNetworkProfile';
import { lazyWithRetry } from './utils/lazyWithRetry';

const TelemetryView = lazyWithRetry(() =>
  import('./components/TelemetryView').then((m) => ({ default: m.TelemetryView }))
);
const SatelliteView = lazyWithRetry(() =>
  import('./components/SatelliteView').then((m) => ({ default: m.SatelliteView }))
);
const CatalogView = lazyWithRetry(() =>
  import('./components/CatalogView').then((m) => ({ default: m.CatalogView }))
);
const ScienceLabView = lazyWithRetry(() =>
  import('./components/ScienceLabView').then((m) => ({ default: m.ScienceLabView }))
);
const AssistantView = lazyWithRetry(() =>
  import('./components/AssistantView').then((m) => ({ default: m.AssistantView }))
);
const MonitoringView = lazyWithRetry(() =>
  import('./components/MonitoringView').then((m) => ({ default: m.MonitoringView }))
);
const PhoneShell = lazyWithRetry(() =>
  import('./components/phone/PhoneShell').then((m) => ({ default: m.PhoneShell }))
);
const PhoneAssistantScreen = lazyWithRetry(() =>
  import('./components/phone/PhoneAssistantScreen').then((m) => ({ default: m.PhoneAssistantScreen }))
);
const TabletShell = lazyWithRetry(() =>
  import('./components/tablet/TabletShell').then((m) => ({ default: m.TabletShell }))
);
const DesktopShell = lazyWithRetry(() =>
  import('./components/desktop/DesktopShell').then((m) => ({ default: m.DesktopShell }))
);
import { useFirebaseAuth } from './contexts/FirebaseAuthContext';
import { useLanguage } from './contexts/LanguageContext';
import { useViewportLayout } from './hooks/useViewportLayout';
import {
  computeLandscapeSplit,
  LandscapeSplitMode,
  SheetDetent,
} from './utils/viewportLayout';
import {
  computePhoneNavMetrics,
  PhoneBarVisualMode,
} from './utils/mobileNavBehavior';
import { pickDefaultCompareIndex } from './utils/spectralCompare';
import type { SpectralScope } from './utils/spectralAdvisor';
import { shouldShowMobileSplashOnInit } from './utils/mobileIntro';
import { PhoneIntroOverlay } from './components/phone/PhoneIntroOverlay';
import { parseCoordinatesInput } from './utils/quickSearch';
import { filterNewAgentActions } from './utils/agentActions';

const DEFAULT_GEE_CLOUD_PROJECT = 'openclaw-bot-494215';

export const App: React.FC = () => {
  const { t } = useLanguage();
  const {
    user,
    authBusy,
    authError,
    savedAnalyses,
    curatedItems,
    watchedZones,
    clearAuthError,
    signInWithGoogle,
    signOutUser,
    saveAnalysis,
    removeSavedAnalysis,
    saveCuratedItem,
    removeCuratedItem,
    saveWatchedZone,
    toggleWatchedZone,
    applyWatchedZoneEvaluations,
    removeWatchedZone,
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
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const lastAnalysisTargetRef = useRef<{ lat: number; lon: number; name?: string } | null>(null);

  // Independent 3-shell device classifier: 'phone' | 'tablet' | 'desktop'
  const viewport = useViewportLayout();
  const [sheetDetent, setSheetDetent] = useState<SheetDetent>('compact');
  const [phoneBasemapPickerOpen, setPhoneBasemapPickerOpen] = useState(false);
  const [phoneTerrain3D, setPhoneTerrain3D] = useState(false);
  const [phoneTilt3D, setPhoneTilt3D] = useState(true);
  const [phoneResetNorthSeq, setPhoneResetNorthSeq] = useState(0);
  const [phoneRecenterSeq, setPhoneRecenterSeq] = useState(0);
  const [phoneVoiceFullscreen, setPhoneVoiceFullscreen] = useState(false);
  const [phoneMapInteracting, setPhoneMapInteracting] = useState(false);
  const [phoneBarMode, setPhoneBarMode] = useState<PhoneBarVisualMode>('expanded');
  const phoneNavMetrics = computePhoneNavMetrics(viewport.width, viewport.height);
  const phoneLegendBottomPx =
    phoneBarMode === 'minimized'
      ? phoneNavMetrics.barBottomOffsetPx + phoneNavMetrics.fabSizePx + phoneNavMetrics.floatingGapPx
      : phoneNavMetrics.overlayBottomPx;
  const [mobileSplashOpen, setMobileSplashOpen] = useState<boolean>(() =>
    shouldShowMobileSplashOnInit({
      isPhone: viewport.isPhone,
      search: typeof window !== 'undefined' ? window.location.search : '',
    })
  );
  const prevIsPhoneRef = useRef<boolean>(viewport.isPhone);
  const [landscapeSplitMode, setLandscapeSplitMode] = useState<LandscapeSplitMode>('map-major');
  const landscapeSplit = computeLandscapeSplit(landscapeSplitMode);

  // Show splash when entering phone viewport from desktop/tablet; always hide above 768px
  useEffect(() => {
    const wasPhone = prevIsPhoneRef.current;
    prevIsPhoneRef.current = viewport.isPhone;
    if (!viewport.isPhone) {
      setMobileSplashOpen(false);
      return;
    }
    if (!wasPhone) {
      setMobileSplashOpen(
        shouldShowMobileSplashOnInit({
          isPhone: true,
          search: typeof window !== 'undefined' ? window.location.search : '',
        })
      );
    }
  }, [viewport.isPhone]);

  const handleCompleteMobileSplash = useCallback(() => {
    setMobileSplashOpen(false);
  }, []);

  // Studio dock & tabs
  const [dockOpen, setDockOpen] = useState(false);
  const [emptyBannerDismissed, setEmptyBannerDismissed] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>('telemetry');
  const [labSection, setLabSection] = useState<LabSectionId>('research');

  // Adaptive low-bandwidth / weak-connection profile (auto-detects 2G/3G/saveData + manual Éco toggle)
  const { profile: networkProfile, toggleEcoMode } = useNetworkProfile();
  const preEcoBasemapRef = useRef<BasemapId | null>(null);
  const prevEcoRef = useRef<boolean>(networkProfile.isEco);

  // Map & live satellite overlays (starts on lightweight Dark basemap directly if Eco is active on boot)
  const [basemap, setBasemap] = useState<BasemapId>(() =>
    networkProfile.isEco ? networkProfile.recommendedBasemap : 'apple4k'
  );
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [overlayMode, setOverlayMode] = useState<MapOverlayMode>('none');
  const [opacity, setOpacity] = useState<number>(0.78);

  useEffect(() => {
    const isEco = networkProfile.isEco;
    if (typeof document !== 'undefined') {
      if (isEco) {
        document.documentElement.dataset.perfTier = 'lite';
      } else if (prevEcoRef.current) {
        const nav = navigator as Navigator & { deviceMemory?: number };
        const hwLite =
          (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2) ||
          (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2);
        if (!hwLite) {
          delete document.documentElement.dataset.perfTier;
        }
      }
    }

    if (isEco && !prevEcoRef.current) {
      setBasemap((current) => {
        if (current === 'apple4k' || current === 'google') {
          preEcoBasemapRef.current = current;
          return networkProfile.recommendedBasemap;
        }
        return current;
      });
    } else if (!isEco && prevEcoRef.current) {
      const restore = preEcoBasemapRef.current;
      preEcoBasemapRef.current = null;
      if (restore) {
        setBasemap((current) => (current === networkProfile.recommendedBasemap ? restore : current));
      }
    }
    prevEcoRef.current = isEco;
  }, [networkProfile.isEco, networkProfile.recommendedBasemap]);

  // Live Sentinel-2 Planetary Computer spectral index state (Left / Primary + Right / Compare)
  const [activeSpectralIndex, setActiveSpectralIndex] = useState<string>('NDWI');
  const [spectralTile, setSpectralTile] = useState<LiveSpectralTile | null>(null);
  const [spectralLoading, setSpectralLoading] = useState(false);
  const [applyingIndex, setApplyingIndex] = useState<string | null>(null);
  const [spectralError, setSpectralError] = useState<string | null>(null);
  const [spectralScope, setSpectralScope] = useState<SpectralScope>('map');
  const [spectralScopeSeq, setSpectralScopeSeq] = useState(0);
  const [spectralApplySeq, setSpectralApplySeq] = useState(0);

  // Executable GEE Engine & AlphaEarth Foundations 64D state
  const [geeExecution, setGeeExecution] = useState<GeeExecutionResult | null>(null);
  const [geeLoading, setGeeLoading] = useState(false);
  const [geeError, setGeeError] = useState<string | null>(null);
  const [geeExecSeq, setGeeExecSeq] = useState(0);
  const [executingGeeId, setExecutingGeeId] = useState<string | null>(null);
  const [alphaEarthResult, setAlphaEarthResult] = useState<AlphaEarthLiveResult | null>(null);
  const [alphaEarthLoading, setAlphaEarthLoading] = useState(false);
  const [alphaEarthError, setAlphaEarthError] = useState<string | null>(null);
  const [geeCloud, setGeeCloud] = useState<GeeCloudState>(() => {
    let savedProject = DEFAULT_GEE_CLOUD_PROJECT;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const stored = window.localStorage.getItem('aqua_pulse_gee_project_v1');
        if (stored && /^[a-z][a-z0-9-]{4,29}$/.test(stored.trim())) {
          savedProject = stored.trim();
        }
      } catch {
        // Ignore storage errors
      }
    }
    return {
      connected: false,
      mode: 'open_cloud',
      projectId: savedProject,
      verifying: false,
      error: null,
      email: null,
      latencyMs: null,
    };
  });

  useEffect(() => {
    let cancelled = false;
    fetchGeeCloudStatus()
      .then((status) => {
        if (cancelled) return;
        const resolvedProject = status.defaultProjectId || DEFAULT_GEE_CLOUD_PROJECT;
        if (status.serverConfigured) {
          setGeeCloud({
            connected: true,
            mode: 'service_account',
            projectId: resolvedProject,
            verifying: false,
            error: null,
            email: null,
            latencyMs: null,
          });
        } else {
          setGeeCloud((prev) => ({
            ...prev,
            projectId: prev.projectId || resolvedProject,
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const syncToken = (token: string | null) => {
      setGeeCloud((prev) => {
        if (prev.mode === 'service_account' && prev.connected) return prev;
        if (token) {
          return {
            connected: true,
            mode: 'oauth',
            projectId: prev.projectId || DEFAULT_GEE_CLOUD_PROJECT,
            verifying: false,
            error: null,
            email: user?.email ?? prev.email,
            latencyMs: prev.latencyMs,
          };
        }
        return {
          connected: false,
          mode: 'open_cloud',
          projectId: prev.projectId || DEFAULT_GEE_CLOUD_PROJECT,
          verifying: false,
          error: null,
          email: null,
          latencyMs: null,
        };
      });
    };

    syncToken(getGeeAccessToken());
    return subscribeGeeAccessToken(syncToken);
  }, [user?.email]);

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

  // Veille / Monitoring state: Multi-date Bi-Date compare, AOI polygons, Threshold alerts
  const [monitoringSubTab, setMonitoringSubTab] = useState<MonitoringSubTab>('series');
  const [aoiDrawMode, setAoiDrawMode] = useState<AoiDrawMode>('none');
  const [activeAoi, setActiveAoi] = useState<AoiPolygon | null>(null);
  const [biDateCompare, setBiDateCompare] = useState<BiDateCompareState | null>(null);
  const [evaluatingAlerts, setEvaluatingAlerts] = useState(false);
  const [autoPollMinutes, setAutoPollMinutes] = useState<number>(() => {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    const saved = Number(window.localStorage.getItem('aqua_pulse_watch_poll_mins') || '0');
    return [0, 5, 15].includes(saved) ? saved : 0;
  });

  // Search, GPS & Local GeoJSON folder state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [localTargets, setLocalTargets] = useState<LocalGeoTarget[]>([]);
  const [gpsBusy, setGpsBusy] = useState(false);
  const suppressNextSuggestRef = useRef(false);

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

  const spectralReqIdRef = useRef(0);
  const loadSpectralTileFor = useCallback(
    async (lat: number, lon: number, indexCode: string, scopeOverride?: SpectralScope) => {
      const reqId = ++spectralReqIdRef.current;
      const scope = scopeOverride ?? spectralScope;
      setActiveSpectralIndex(indexCode);
      setApplyingIndex(indexCode);
      // Clear any previous mismatched index immediately so it never overlays/bleeds while loading
      setSpectralTile((prev) =>
        prev && prev.index.trim().toUpperCase() === indexCode.trim().toUpperCase() ? prev : null
      );
      setOverlayMode('spectral');
      setSpectralLoading(true);
      setSpectralError(null);
      try {
        const tile = await fetchLiveSpectralTile({ lat, lon, index: indexCode, scope });
        if (spectralReqIdRef.current !== reqId) return;
        setSpectralTile(tile);
        setOverlayMode('spectral');
      } catch (err: any) {
        if (spectralReqIdRef.current !== reqId) return;
        const msg = err.message || 'Impossible de calculer cet indice spectral.';
        // Never leave a stale/other index painted on the map when an index cannot be computed
        setSpectralTile(null);
        setOverlayMode('none');
        setSpectralError(msg);
        setError(msg);
      } finally {
        if (spectralReqIdRef.current === reqId) {
          setSpectralLoading(false);
          setApplyingIndex(null);
        }
      }
    },
    [spectralScope]
  );

  const compareRightReqIdRef = useRef(0);
  const loadCompareRightTileFor = useCallback(
    async (lat: number, lon: number, indexCode: string, scopeOverride?: SpectralScope) => {
      const reqId = ++compareRightReqIdRef.current;
      const scope = scopeOverride ?? spectralScope;
      setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
      setCompareRightIndex(indexCode);
      setCompareRightTile((prev) =>
        prev && prev.index.trim().toUpperCase() === indexCode.trim().toUpperCase() ? prev : null
      );
      setCompareRightLoading(true);
      setCompareRightError(null);
      try {
        const tile = await fetchLiveSpectralTile({ lat, lon, index: indexCode, scope });
        if (compareRightReqIdRef.current !== reqId) return;
        setCompareRightTile(tile);
        setOverlayMode('spectral');
      } catch (err: any) {
        if (compareRightReqIdRef.current !== reqId) return;
        const msg = err.message || 'Impossible de calculer la couche de comparaison Sentinel-2.';
        setCompareRightError(msg);
        setError(msg);
      } finally {
        if (compareRightReqIdRef.current === reqId) {
          setCompareRightLoading(false);
        }
      }
    },
    [spectralScope]
  );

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
    async (
      lat: number,
      lon: number,
      name?: string,
      idxOverride?: string,
      forceRefresh = false,
      preserveTab = false
    ) => {
      const reqId = ++analysisReqIdRef.current;
      const targetIdx = idxOverride ?? activeSpectralIndex;
      lastAnalysisTargetRef.current = { lat, lon, name };
      setSelectedCoords({ lat, lon, name });
      setDockOpen(true);
      setLandscapeSplitMode((prev) => (prev === 'map-only' ? 'map-major' : prev));
      setIsLoading(true);
      setError(null);
      setAnalysisError(null);
      setSearchResults([]);

      try {
        const res = await runHydricAnalysis(
          {
            latitude: lat,
            longitude: lon,
            place_name: name,
            radius_m: 2000,
            spectral_index: targetIdx,
            skip_gemma: true,
            accessToken: getGeeAccessToken(),
            projectId: geeCloud.projectId || DEFAULT_GEE_CLOUD_PROJECT,
          },
          forceRefresh
        );
        if (analysisReqIdRef.current !== reqId) return;

        setAnalysis(res);
        if (!preserveTab) {
          setActiveTab('telemetry');
        }
        if (overlayMode === 'spectral' || compareMode) {
          loadSpectralTileFor(lat, lon, targetIdx);
        }
        if (overlayMode === 'soil_heatmap') {
          loadSoilHeatmapFor(lat, lon, soilHeatmapParam);
        }
        if (compareMode) {
          loadCompareRightTileFor(lat, lon, compareRightIndex);
        }

        // Upgrade cloud brief asynchronously without blocking telemetry (deferred in Eco mode to save bandwidth)
        if (!networkProfile.deferBackgroundEnrichment && res.gemma_advisor.mode !== 'cloud_gemma') {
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
        } else {
          setBriefLoading(false);
        }

        // Load multi-disciplinary Earth Science APIs (deferred in Eco mode to avoid 4 extra upstream calls per click)
        if (!networkProfile.deferBackgroundEnrichment && !res.earth_science) {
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
          const msg = err.message || "Erreur lors de l'analyse satellitaire.";
          setAnalysisError(msg);
          setError(msg);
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
      networkProfile.deferBackgroundEnrichment,
      geeCloud.projectId,
    ]
  );

  const handleRetryAnalysis = useCallback(() => {
    const target = selectedCoords ?? lastAnalysisTargetRef.current;
    if (!target) return;
    void executeAnalysis(target.lat, target.lon, target.name, undefined, true);
  }, [selectedCoords, executeAnalysis]);

  const handleSelectMapLocation = useCallback(
    (lat: number, lon: number, name?: string) => {
      executeAnalysis(lat, lon, name);
    },
    [executeAnalysis]
  );

  const needsLiveCenterSync =
    (activeTab === 'satellite' || activeTab === 'assistant' || activeTab === 'monitoring') &&
    (viewport.isDesktopShell
      ? dockOpen
      : viewport.isPhone
      ? sheetDetent !== 'compact'
      : landscapeSplitMode !== 'map-only');
  const needsLiveCenterSyncRef = useRef(needsLiveCenterSync);
  needsLiveCenterSyncRef.current = needsLiveCenterSync;

  const handleMapCenterChange = useCallback((lat: number, lon: number) => {
    mapCenterRef.current = { lat, lon };
    if (needsLiveCenterSyncRef.current) {
      setMapCenter({ lat, lon });
    }
  }, []);

  // Sync mapCenter state only when a view that displays coordinates (Satellite GEE script / Assistant) is opened
  useEffect(() => {
    if (needsLiveCenterSync) {
      setMapCenter(mapCenterRef.current);
    }
  }, [needsLiveCenterSync]);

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
      setBiDateCompare(null);
      setSpectralApplySeq((s) => s + 1);
      const target = resolveSpectralTarget();
      loadSpectralTileFor(target.lat, target.lon, shortName);
    },
    [resolveSpectralTarget, loadSpectralTileFor]
  );

  const handleApplyCompareRightIndex = useCallback(
    (shortName: string) => {
      setSpectralApplySeq((s) => s + 1);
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
      setBiDateCompare(null);
      setCompareMode(true);
      setOverlayMode('spectral');
      setSpectralApplySeq((s) => s + 1);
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
      if (mode === 'soil_heatmap') {
        setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
      }
      setOverlayMode(mode);
      setBiDateCompare(null);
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
      if (scope === 'zone') {
        setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
      }
      setSpectralScope(scope);
      const target = resolveSpectralTarget(scope);

      if (scope === 'map') {
        setSpectralScopeSeq((s) => s + 1);
        if (
          overlayMode !== 'spectral' ||
          !spectralTile ||
          spectralTile.index !== activeSpectralIndex ||
          !spectralTile.mosaic_tile_url
        ) {
          loadSpectralTileFor(target.lat, target.lon, activeSpectralIndex, 'map');
        }
        if (compareMode) {
          loadCompareRightTileFor(target.lat, target.lon, compareRightIndex, 'map');
        }
        return;
      }

      loadSpectralTileFor(target.lat, target.lon, activeSpectralIndex, 'zone');
      if (compareMode) {
        loadCompareRightTileFor(target.lat, target.lon, compareRightIndex, 'zone');
      }
    },
    [
      overlayMode,
      resolveSpectralTarget,
      spectralTile,
      activeSpectralIndex,
      compareMode,
      compareRightIndex,
      loadSpectralTileFor,
      loadCompareRightTileFor,
    ]
  );

  const handleApplyCatalogIndex = useCallback(
    (idx: SpectralIndexItem) => {
      setSpectralApplySeq((s) => s + 1);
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
    async (
      script: string,
      datasetMeta?: { id?: string; type?: string; title?: string; executable?: boolean } | string
    ) => {
      const reqId = ++geeReqIdRef.current;
      const meta =
        typeof datasetMeta === 'string'
          ? { id: datasetMeta }
          : datasetMeta ?? {};
      setGeeLoading(true);
      setGeeError(null);
      if (meta.id) setExecutingGeeId(meta.id);
      const fallback = selectedCoords ?? mapCenterRef.current;
      try {
        const activeProjectId = geeCloud.projectId || DEFAULT_GEE_CLOUD_PROJECT;
        const accessToken = getGeeAccessToken();
        const useCloudEngine = geeCloud.mode === 'service_account' || Boolean(accessToken);
        const result = await executeGeeScript({
          script,
          latitude: fallback.lat,
          longitude: fallback.lon,
          projectId: useCloudEngine ? activeProjectId : undefined,
          accessToken,
          datasetId: meta.id,
          datasetType: meta.type,
          datasetTitle: meta.title,
        });
        if (geeReqIdRef.current !== reqId) return;
        setGeeExecution(result);
        setBiDateCompare(null);
        setOverlayMode('gee');
        setCompareMode(false);
        if (result.enable_3d_globe) {
          setViewMode('3d');
        }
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
    [selectedCoords, geeCloud.mode, geeCloud.projectId]
  );

  const handleUpdateGeeProjectId = useCallback((projectId: string) => {
    const cleaned = projectId.trim().toLowerCase().slice(0, 30);
    setGeeCloud((prev) => ({
      ...prev,
      projectId: cleaned || DEFAULT_GEE_CLOUD_PROJECT,
      error: null,
    }));
    if (typeof window !== 'undefined' && window.localStorage && /^[a-z][a-z0-9-]{4,29}$/.test(cleaned)) {
      try {
        window.localStorage.setItem('aqua_pulse_gee_project_v1', cleaned);
      } catch {
        // Ignore storage quota errors
      }
    }
  }, []);

  const handleConnectGeeOAuth = useCallback(
    async (projectIdInput: string) => {
      const targetProject = (projectIdInput || geeCloud.projectId || DEFAULT_GEE_CLOUD_PROJECT).trim().toLowerCase();
      setGeeCloud((prev) => ({
        ...prev,
        projectId: targetProject,
        verifying: true,
        error: null,
      }));
      setAlphaEarthError(null);
      try {
        let accessToken = getGeeAccessToken();
        let email = user?.email ?? geeCloud.email ?? null;
        if (!accessToken && geeCloud.mode !== 'service_account') {
          const authRes = await signInWithGoogleEarthEngine();
          accessToken = authRes.accessToken;
          email = authRes.user?.email ?? email;
        }
        const verified = await verifyGeeCloudConnection({
          projectId: targetProject,
          accessToken,
        });
        if (typeof window !== 'undefined' && window.localStorage) {
          try {
            window.localStorage.setItem('aqua_pulse_gee_project_v1', verified.projectId);
          } catch {
            // Ignore storage errors
          }
        }
        setGeeCloud({
          connected: true,
          mode: verified.mode,
          projectId: verified.projectId,
          verifying: false,
          error: null,
          email,
          latencyMs: verified.latencyMs,
        });
      } catch (err: any) {
        const msg = err?.message || 'Impossible de vérifier la connexion Google Earth Engine.';
        setGeeCloud((prev) => ({
          ...prev,
          verifying: false,
          error: msg,
        }));
      }
    },
    [geeCloud.projectId, geeCloud.mode, geeCloud.email, user?.email]
  );

  const handleDisconnectGeeOAuth = useCallback(() => {
    clearGeeAccessToken();
    setAlphaEarthResult(null);
    setAlphaEarthError(null);
  }, []);

  const alphaEarthReqIdRef = useRef(0);
  const handleRunAlphaEarth = useCallback(
    async (opts: AlphaEarthRequestOptions) => {
      const reqId = ++alphaEarthReqIdRef.current;
      const targetProject = (opts.projectId || geeCloud.projectId || DEFAULT_GEE_CLOUD_PROJECT).trim().toLowerCase();
      const target = selectedCoords ?? mapCenterRef.current;
      setAlphaEarthLoading(true);
      setAlphaEarthError(null);
      try {
        const accessToken = getGeeAccessToken();
        const result = await fetchAlphaEarthLive({
          mode: opts.mode,
          latitude: target.lat,
          longitude: target.lon,
          yearStart: opts.yearStart,
          yearEnd: opts.yearEnd,
          radiusM: 2500,
          bands: opts.bands,
          projectId: geeCloud.mode === 'service_account' || accessToken ? targetProject : undefined,
          accessToken,
        });
        if (alphaEarthReqIdRef.current !== reqId) return;

        setAlphaEarthResult(result);
        setGeeExecution(result.gee_execution);
        setBiDateCompare(null);
        setCompareMode(false);
        setOverlayMode('gee');
        setGeeExecSeq((s) => s + 1);
        setGeeCloud((prev) => ({
          ...prev,
          connected: result.auth_mode === 'oauth' || result.auth_mode === 'service_account',
          mode:
            result.auth_mode === 'public_open_data'
              ? 'open_cloud'
              : result.auth_mode,
          projectId:
            result.auth_mode === 'public_open_data' ? prev.projectId : result.project_id,
          latencyMs: result.latency_ms,
          error: null,
        }));
        if (result.mode === 'drift') {
          setAnalysis((prev) =>
            prev
              ? {
                  ...prev,
                  alphaearth_gee: {
                    ...prev.alphaearth_gee,
                    mode: 'live_gee',
                    project_id: result.project_id,
                    mean_cosine_drift: result.mean_cosine_drift,
                    p90_cosine_drift: result.p90_cosine_drift,
                    tile_url: result.tile_url,
                    status_message: `Google DeepMind AlphaEarth 64D actif (${result.year_start}→${result.year_end}).`,
                  },
                }
              : prev
          );
        }
        if (viewport.isPhone) {
          setSheetDetent('compact');
        }
      } catch (err: any) {
        if (alphaEarthReqIdRef.current !== reqId) return;
        const msg = err?.message || 'Erreur lors du calcul AlphaEarth Foundations 64D.';
        setAlphaEarthError(msg);
        setError(msg);
      } finally {
        if (alphaEarthReqIdRef.current === reqId) {
          setAlphaEarthLoading(false);
        }
      }
    },
    [selectedCoords, geeCloud.projectId, geeCloud.mode, viewport.isPhone]
  );

  const handleExecuteGeeDataset = useCallback(
    async (ds: GeeDatasetItem) => {
      const hasTokenOrServer = geeCloud.mode === 'service_account' || Boolean(getGeeAccessToken());
      if (hasTokenOrServer || ds.executable === false) {
        await handleExecuteGeeScript('', {
          id: ds.id,
          type: ds.type,
          title: ds.title,
          executable: ds.executable,
        });
        if (viewport.isPhone) {
          setSheetDetent('compact');
        }
        return;
      }

      const target = selectedCoords ?? mapCenterRef.current;
      const safeName = ds.title.replace(/'/g, '');
      const rawSample = ds.sample_code?.trim() ?? '';
      const hasInlineCode =
        Boolean(rawSample) &&
        !/^https?:\/\//i.test(rawSample) &&
        /(?:ee\.|Map\.)/i.test(rawSample);
      const tagsComment = ds.tags.length > 0 ? `\n// Tags: ${ds.tags.join(', ')}` : '';
      const header = `// GEE Dataset · ${safeName}\n// Asset: ${ds.id}\n// Type: ${ds.type}${tagsComment}`;
      const script = hasInlineCode
        ? `${header}\n${rawSample}`
        : `${header}
var point = ee.Geometry.Point([${target.lon.toFixed(5)}, ${target.lat.toFixed(5)}]);
var col = ee.ImageCollection('${ds.id}').filterBounds(point);
Map.centerObject(point, 10);
Map.addLayer(col.first(), {}, '${safeName}');`;
      await handleExecuteGeeScript(script, {
        id: ds.id,
        type: ds.type,
        title: ds.title,
        executable: ds.executable,
      });
      if (viewport.isPhone) {
        setSheetDetent('compact');
      }
    },
    [geeCloud.mode, selectedCoords, handleExecuteGeeScript, viewport.isPhone]
  );

  // Debounced place suggestions while typing (3+ chars, skipped for coordinate pairs)
  useEffect(() => {
    const trimmed = query.trim();
    if (suppressNextSuggestRef.current) {
      suppressNextSuggestRef.current = false;
      return;
    }
    if (trimmed.length < 3 || parseCoordinatesInput(trimmed)) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const found = await geocodePlace(trimmed);
        if (!cancelled) {
          setSearchResults(found);
        }
      } catch {
        // Silent fallback on background autocomplete; Enter submit surfaces explicit error
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleQuickSelectLocation = useCallback(
    (lat: number, lon: number, label: string) => {
      suppressNextSuggestRef.current = true;
      setSearchResults([]);
      void executeAnalysis(lat, lon, label);
    },
    [executeAnalysis]
  );

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    const directCoords = parseCoordinatesInput(trimmed);
    if (directCoords) {
      suppressNextSuggestRef.current = true;
      setSearchResults([]);
      setError(null);
      setQuery(directCoords.formatted);
      void executeAnalysis(
        directCoords.latitude,
        directCoords.longitude,
        directCoords.label
      );
      return;
    }

    setSearching(true);
    setError(null);
    try {
      const found =
        searchResults.length > 0 ? searchResults : await geocodePlace(trimmed);
      if (found.length === 0) {
        setSearchResults([]);
        setError('Aucun lieu ou formation trouvé. Essayez des coordonnées (ex : 31.63, -7.99) ou un site.');
        return;
      }
      const first = found[0];
      suppressNextSuggestRef.current = true;
      setSearchResults([]);
      setQuery(first.name.split(',')[0]);
      void executeAnalysis(
        first.latitude,
        first.longitude,
        first.name.split(',').slice(0, 2).join(',')
      );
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
    setBiDateCompare(null);
    setAoiDrawMode('none');
    setActiveAoi(null);
    setOverlayMode('none');
    setError(null);
    setAnalysisError(null);
    lastAnalysisTargetRef.current = null;
    setSpectralError(null);
    setLocalTargets([]);
    setDockOpen(false);
    setSheetDetent('compact');
    setEmptyBannerDismissed(false);
  }, []);

  const openMonitoringTab = useCallback((sub: MonitoringSubTab) => {
    setActiveTab('monitoring');
    setMonitoringSubTab(sub);
    setDockOpen(true);
    setSheetDetent('major');
    setLandscapeSplitMode((prev) => (prev === 'map-only' ? 'map-major' : prev));
  }, []);

  const openScienceLabSection = useCallback((section: LabSectionId) => {
    setLabSection(section);
    setActiveTab('lab');
    setDockOpen(true);
    setSheetDetent('major');
    setLandscapeSplitMode((prev) => (prev === 'map-only' ? 'map-major' : prev));
  }, []);

  // --- Orbis Live Agent Bridge & UI Action Executor ---
  const [agentSessionId] = useState(
    () => `orbis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  );
  const executedAgentActionIdsRef = useRef<Set<string>>(new Set());

  const handleExecuteAgentActions = useCallback(
    (rawActions: AgentUiAction[]) => {
      const actions = filterNewAgentActions(rawActions, executedAgentActionIdsRef.current);
      if (actions.length === 0) return;

      const flyAction = actions.find((a) => a.type === 'fly_to');
      const spectralAction = actions.find((a) => a.type === 'apply_spectral_index');

      for (const action of actions) {
        if (action.type === 'reset_zone') {
          handleReset();
        } else if (action.type === 'fly_to') {
          if (action.analyze !== false) {
            void executeAnalysis(
              action.latitude,
              action.longitude,
              action.placeName,
              spectralAction?.index,
              false,
              true
            );
          } else {
            setSelectedCoords({
              lat: action.latitude,
              lon: action.longitude,
              name: action.placeName,
            });
          }
        } else if (action.type === 'set_basemap') {
          setBasemap(action.basemap);
        } else if (action.type === 'set_view_mode') {
          setViewMode(action.viewMode);
        } else if (action.type === 'apply_spectral_index') {
          const target = flyAction
            ? { lat: flyAction.latitude, lon: flyAction.longitude }
            : resolveSpectralTarget(action.scope);
          setBiDateCompare(null);
          setSpectralApplySeq((s) => s + 1);
          void loadSpectralTileFor(target.lat, target.lon, action.index, action.scope);
        } else if (action.type === 'open_tab') {
          setActiveTab(action.tab);
          setDockOpen(true);
          if (viewport.isPhone) {
            setSheetDetent('major');
          }
          setLandscapeSplitMode((prev) => (prev === 'map-only' ? 'map-major' : prev));
        }
      }
    },
    [
      handleReset,
      executeAnalysis,
      resolveSpectralTarget,
      loadSpectralTileFor,
      viewport.isPhone,
    ]
  );

  // Publish compact live session snapshot so external Antigravity / MCP agents can read active state
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void syncAgentState({
        sessionId: agentSessionId,
        selectedCoords,
        mapCenter: mapCenterRef.current,
        basemap,
        viewMode,
        activeSpectralIndex,
        overlayMode,
        activeTab,
        placeName: analysis?.location.name || selectedCoords?.name,
        riskScore: analysis?.risk.score ?? null,
        riskLevel: analysis?.risk.level ?? null,
        riskLabel: analysis?.risk.label ?? null,
        aoiName: activeAoi?.name ?? null,
        aoiAreaKm2: activeAoi?.areaKm2 ?? null,
      });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    agentSessionId,
    selectedCoords,
    basemap,
    viewMode,
    activeSpectralIndex,
    overlayMode,
    activeTab,
    analysis?.location.name,
    analysis?.risk.score,
    analysis?.risk.level,
    analysis?.risk.label,
    activeAoi?.name,
    activeAoi?.areaKm2,
  ]);

  // Poll pending UI actions pushed via POST /api/agent/actions (from external Antigravity / MCP client)
  useEffect(() => {
    let active = true;
    const poll = async () => {
      if (!active || (typeof document !== 'undefined' && document.hidden)) return;
      const incoming = await pollAgentActions(agentSessionId);
      if (active && incoming.length > 0) {
        handleExecuteAgentActions(incoming);
      }
    };
    const interval = window.setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [agentSessionId, handleExecuteAgentActions]);

  const handleImportAoiGeoJson = useCallback(
    (file: File) => {
      setError(null);
      file
        .text()
        .then((text) => {
          const parsed = parseGeoJsonToAoi(text, file.name.replace(/\.[^.]+$/, ''));
          if (!parsed) {
            setError('GeoJSON invalide : fournissez un Polygon ou MultiPolygon valide.');
            return;
          }
          setActiveAoi(parsed);
          setAoiDrawMode('none');
          openMonitoringTab('aoi');
        })
        .catch(() => {
          setError('Impossible de lire le fichier GeoJSON.');
        });
    },
    [openMonitoringTab]
  );

  const handleActivateBiDateCompare = useCallback(
    (cmp: BiDateCompareState | null) => {
      setBiDateCompare(cmp);
      if (cmp) {
        setCompareMode(false);
        setBasemap((prev) => (prev === 'google' ? 'sentinel2' : prev));
        if (viewport.isPhone) {
          setSheetDetent('compact');
        }
      }
    },
    [viewport.isPhone]
  );

  const handleChangeAutoPollMinutes = useCallback((mins: number) => {
    setAutoPollMinutes(mins);
    try {
      window.localStorage.setItem('aqua_pulse_watch_poll_mins', String(mins));
    } catch {
      // Ignore storage error
    }
  }, []);

  const watchedZonesRef = useRef<WatchedZoneDoc[]>(watchedZones);
  watchedZonesRef.current = watchedZones;
  const evaluatingAlertsRef = useRef(false);

  const runWatchZoneEvaluation = useCallback(
    async (subset?: WatchedZoneDoc[]) => {
      if (evaluatingAlertsRef.current) return;
      const targets = (subset ?? watchedZonesRef.current).filter((z) =>
        subset ? true : z.enabled
      );
      if (targets.length === 0) return;
      evaluatingAlertsRef.current = true;
      setEvaluatingAlerts(true);
      try {
        const res = await evaluateWatchZonesApi(
          targets.slice(0, 12).map((z) => ({
            id: z.id,
            name: z.name,
            latitude: z.latitude,
            longitude: z.longitude,
            metric: z.metric,
            spectralIndex: z.spectralIndex,
            operator: z.operator,
            threshold: z.threshold,
            severity: z.severity,
          }))
        );
        await applyWatchedZoneEvaluations(res.results);
      } catch (err: any) {
        setError(err?.message || "Échec de l'évaluation des alertes géospatiales.");
      } finally {
        evaluatingAlertsRef.current = false;
        setEvaluatingAlerts(false);
      }
    },
    [applyWatchedZoneEvaluations]
  );

  // Automatic evaluation on startup when stale (>10 min) enabled watched zones exist
  const startupEvalDoneRef = useRef(false);
  useEffect(() => {
    if (startupEvalDoneRef.current) return;
    const staleEnabled = watchedZones.filter(
      (z) => z.enabled && (!z.lastCheckedAtMs || Date.now() - z.lastCheckedAtMs > 10 * 60_000)
    );
    if (staleEnabled.length === 0) return;
    startupEvalDoneRef.current = true;
    const timer = window.setTimeout(() => {
      void runWatchZoneEvaluation(staleEnabled);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [watchedZones, runWatchZoneEvaluation]);

  // Optional periodic polling during the session
  useEffect(() => {
    if (autoPollMinutes <= 0) return;
    const id = window.setInterval(() => {
      void runWatchZoneEvaluation();
    }, autoPollMinutes * 60_000);
    return () => window.clearInterval(id);
  }, [autoPollMinutes, runWatchZoneEvaluation]);

  const handleCreateWatchRule = useCallback(
    async (input: {
      name: string;
      latitude: number;
      longitude: number;
      metric: WatchMetric;
      spectralIndex?: string;
      operator: WatchOperator;
      threshold: number;
      severity: WatchSeverity;
      aoiAreaKm2?: number;
      aoiBbox?: [number, number, number, number];
    }) => {
      await saveWatchedZone(input);
    },
    [saveWatchedZone]
  );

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

  const activeAlertCount = countActiveTriggeredAlerts(watchedZones);

  const headerMorphIcon =
    activeTab === 'telemetry'
      ? Activity
      : activeTab === 'satellite'
      ? Satellite
      : activeTab === 'monitoring'
      ? BellRing
      : activeTab === 'catalog'
      ? Database
      : activeTab === 'lab'
      ? FlaskConical
      : activeTab === 'assistant'
      ? MessageSquare
      : Globe;

  const activeError = error || authError;

  const studioFallback = (
    <div className="spatial-card rounded-2xl p-4 flex items-center gap-2.5 text-xs text-slate-300">
      <MorphIcon icon={Loader2} size={14} className="animate-spin text-sky-400 shrink-0" reducedMotion="user" />
      <span>Chargement du module Studio...</span>
    </div>
  );

  const studioContent = (
    <React.Suspense fallback={studioFallback}>
      <div
        key={activeTab}
        className={
          activeTab === 'assistant'
            ? 'phi-enter-up h-full flex-1 min-h-0 flex flex-col'
            : 'phi-enter-up space-y-phi-3'
        }
      >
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
            onOpenTimeSeries={() => openMonitoringTab('series')}
            onOpenAlerts={() => openMonitoringTab('alerts')}
            onOpenSiteResearch={() => openScienceLabSection('research')}
            onOpenVectorStudio={() => openScienceLabSection('vector')}
            onOpenMap={viewport.isPhone ? handlePhoneSelectMap : undefined}
            onUseGps={handleGps}
            gpsBusy={gpsBusy}
            analysisError={analysisError}
            onRetryAnalysis={handleRetryAnalysis}
            loading={isLoading}
            isPhone={viewport.isPhone}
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
            geeCloud={geeCloud}
            onExecuteGeeScript={(script) => void handleExecuteGeeScript(script)}
            selectedCoords={selectedCoords}
            alphaEarthResult={alphaEarthResult}
            alphaEarthLoading={alphaEarthLoading}
            alphaEarthError={alphaEarthError}
            onUpdateGeeProjectId={handleUpdateGeeProjectId}
            onConnectGeeOAuth={handleConnectGeeOAuth}
            onDisconnectGeeOAuth={handleDisconnectGeeOAuth}
            onRunAlphaEarth={handleRunAlphaEarth}
            mapCenter={mapCenter}
            isPhone={viewport.isPhone}
          />
        )}

        {activeTab === 'catalog' && (
          <CatalogView
            activeSpectralIndex={activeSpectralIndex}
            isSpectralActive={overlayMode === 'spectral' && Boolean(spectralTile)}
            applyingIndex={applyingIndex}
            onApplySpectralIndex={handleApplyCatalogIndex}
            executingGeeId={executingGeeId}
            isGeeActive={overlayMode === 'gee' && Boolean(geeExecution)}
            geeExecution={geeExecution}
            geeError={geeError}
            geeCloud={geeCloud}
            onExecuteGeeDataset={(ds) => void handleExecuteGeeDataset(ds)}
            onInspectGeeResult={() => setActiveTab('satellite')}
            isPhone={viewport.isPhone}
          />
        )}

        {activeTab === 'monitoring' && (
          <MonitoringView
            subTab={monitoringSubTab}
            onChangeSubTab={setMonitoringSubTab}
            targetCoords={
              selectedCoords ?? {
                lat: mapCenter.lat,
                lon: mapCenter.lon,
                name: 'Centre de la carte',
              }
            }
            activeSpectralIndex={activeSpectralIndex}
            biDateCompare={biDateCompare}
            onActivateBiDateCompare={handleActivateBiDateCompare}
            aoiDrawMode={aoiDrawMode}
            onChangeAoiDrawMode={setAoiDrawMode}
            activeAoi={activeAoi}
            onChangeAoi={setActiveAoi}
            onImportGeoJsonFile={handleImportAoiGeoJson}
            isSignedIn={Boolean(user)}
            watchedZones={watchedZones}
            evaluatingAlerts={evaluatingAlerts}
            autoPollMinutes={autoPollMinutes}
            onChangeAutoPollMinutes={handleChangeAutoPollMinutes}
            onCreateWatchRule={handleCreateWatchRule}
            onEvaluateAllAlerts={() => runWatchZoneEvaluation()}
            onEvaluateOneAlert={(zone) => runWatchZoneEvaluation([zone])}
            onToggleWatchZone={toggleWatchedZone}
            onDeleteWatchZone={removeWatchedZone}
            onJumpToZone={(lat, lon, name) => executeAnalysis(lat, lon, name)}
          />
        )}

        {activeTab === 'lab' && (
          <ScienceLabView
            analysis={analysis}
            selectedCoords={selectedCoords}
            activeSpectralIndex={activeSpectralIndex}
            activeSection={labSection}
            onChangeSection={setLabSection}
            isSignedIn={Boolean(user)}
            curatedItems={curatedItems}
            onRequireSignIn={signInWithGoogle}
            onCurateItem={saveCuratedItem}
            onDeleteCuratedItem={removeCuratedItem}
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
            analysisError={analysisError}
            onRetryAnalysis={handleRetryAnalysis}
            agentSessionId={agentSessionId}
            onExecuteAgentActions={handleExecuteAgentActions}
            onSelectSavedZone={(lat, lon, name) => handleSelectMapLocation(lat, lon, name)}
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
        analysisError={analysisError}
        onRetryAnalysis={handleRetryAnalysis}
        onVoiceFullscreenChange={setPhoneVoiceFullscreen}
        agentSessionId={agentSessionId}
        onExecuteAgentActions={handleExecuteAgentActions}
        onSelectSavedZone={(lat, lon, name) => {
          handleSelectMapLocation(lat, lon, name);
          setSheetDetent('compact');
        }}
      />
    </React.Suspense>
  );

  const dropdownPositionClass = viewport.isDesktopShell
    ? 'phi-menu-enter absolute top-12 left-[108px] w-[min(360px,max(240px,calc(100vw-760px)))] z-40'
    : 'phi-menu-enter absolute top-12 inset-x-0 z-40';

  const searchDropdowns = (
    <>
      {searchResults.length > 0 && (
        <LiquidGlassSurface
          cornerRadius={18}
          bezelWidth={18}
          displacementScale={24}
          aberrationIntensity={1.5}
          tone="elevated"
          className={dropdownPositionClass}
        >
          <ul
            aria-label="Résultats de recherche"
            className={`divide-y divide-white/[0.06] max-h-60 overflow-y-auto ${
              viewport.isPhone ? 'mobile-scroller' : 'scroller'
            }`}
          >
            {searchResults.map((r, i) => (
              <li key={`${r.latitude}-${r.longitude}-${i}`}>
                <button
                  type="button"
                  onClick={() => {
                    suppressNextSuggestRef.current = true;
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
        </LiquidGlassSurface>
      )}

      {localTargets.length > 0 && (
        <LiquidGlassSurface
          cornerRadius={18}
          bezelWidth={18}
          displacementScale={24}
          aberrationIntensity={1.5}
          tone="elevated"
          className={dropdownPositionClass}
          contentClassName="p-phi-3 space-y-phi-2"
        >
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
              <Button
                key={t.fileName}
                type="button"
                size="sm"
                variant="glass"
                onClick={() => {
                  setLocalTargets([]);
                  executeAnalysis(t.latitude, t.longitude, t.fileName);
                }}
                className="aq-glisse-btn"
              >
                {t.fileName} ({t.latitude.toFixed(2)}, {t.longitude.toFixed(2)})
              </Button>
            ))}
          </div>
        </LiquidGlassSurface>
      )}
    </>
  );

  const authButton = user ? (
    <Button
      type="button"
      variant="glass"
      size="lg"
      onClick={signOutUser}
      disabled={authBusy}
      title={`Connecté : ${user.displayName || user.email} — Cliquer pour se déconnecter`}
      aria-label="Se déconnecter du compte Google"
      className="aq-glisse-btn !h-11 !px-3 shrink-0"
    >
      <span className="inline-flex items-center gap-1.5">
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt=""
            referrerPolicy="no-referrer"
            className="w-6 h-6 rounded-full ring-1 ring-white/25"
          />
        ) : (
          <span className="w-6 h-6 rounded-full bg-sky-400/25 text-sky-200 flex items-center justify-center text-[10px] font-bold">
            {(user.displayName || user.email || 'U')[0].toUpperCase()}
          </span>
        )}
        <MorphIcon icon={LogOut} size={13} className="text-slate-300" reducedMotion="user" />
      </span>
    </Button>
  ) : (
    <Button
      type="button"
      variant="glass"
      size="lg"
      loading={authBusy}
      onClick={signInWithGoogle}
      aria-label="Se connecter avec Google"
      icon={<MorphIcon icon={LogIn} size={14} className="text-sky-400" reducedMotion="user" />}
      className="aq-glisse-btn !h-11 shrink-0"
    >
      {viewport.isDesktopShell ? t('action.signIn') : undefined}
    </Button>
  );

  const ecoButton = (
    <Button
      type="button"
      variant={networkProfile.isEco ? 'filled' : 'glass'}
      tint={
        networkProfile.isOffline
          ? '#d97706'
          : networkProfile.isEco
          ? '#059669'
          : undefined
      }
      size="lg"
      onClick={toggleEcoMode}
      aria-pressed={networkProfile.isEco}
      aria-label={
        networkProfile.isOffline
          ? 'Hors-ligne — mode économie de données actif'
          : networkProfile.isEco
          ? 'Désactiver le mode connexion faible (Éco)'
          : 'Activer le mode connexion faible (Éco)'
      }
      title={networkProfile.summaryLabel}
      icon={
        <MorphIcon
          icon={networkProfile.isOffline ? WifiOff : networkProfile.isEco ? Zap : Wifi}
          size={14}
          spring="snappy"
          className={
            networkProfile.isEco
              ? 'text-white'
              : 'text-emerald-400'
          }
          reducedMotion="user"
        />
      }
      className="aq-glisse-btn !h-11 shrink-0"
    >
      {viewport.isDesktopShell
        ? networkProfile.isOffline
          ? t('action.offline')
          : t('action.eco')
        : undefined}
    </Button>
  );

  // Full-bleed map stage so satellite imagery refracts cleanly through floating Liquid Glass panels
  const mapStageStyle: React.CSSProperties | undefined = undefined;
  const mapStageClass = 'absolute inset-0';

  const showWelcomeCard = !selectedCoords && !emptyBannerDismissed && overlayMode === 'none';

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
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          overlayMode={overlayMode}
          opacity={opacity}
          spectralTile={spectralTile}
          spectralLoading={spectralLoading}
          spectralScope={spectralScope}
          spectralScopeSeq={spectralScopeSeq}
          spectralApplySeq={spectralApplySeq}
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
          onMapInteractionChange={viewport.isPhone ? setPhoneMapInteracting : undefined}
          dockOpen={dockOpen}
          deviceShell={viewport.deviceShell}
          viewportMode={viewport.mode}
          sheetDetent={sheetDetent}
          landscapeMapPct={landscapeSplit.mapPct}
          hideHud={viewport.isPhone && mobileSplashOpen}
          onOpenBasemapPicker={viewport.isPhone ? () => setPhoneBasemapPickerOpen(true) : undefined}
          aoiDrawMode={aoiDrawMode}
          onChangeAoiDrawMode={setAoiDrawMode}
          activeAoi={activeAoi}
          onChangeAoi={setActiveAoi}
          onImportAoiGeoJson={handleImportAoiGeoJson}
          onOpenAoiPanel={() => openMonitoringTab('aoi')}
          biDateCompare={biDateCompare}
          onClearBiDateCompare={() => setBiDateCompare(null)}
          watchedZones={watchedZones}
          phoneTerrain3D={phoneTerrain3D}
          phoneTilt3D={phoneTilt3D}
          phoneResetNorthSeq={phoneResetNorthSeq}
          phoneRecenterSeq={phoneRecenterSeq}
          phoneOverlayBottomPx={phoneLegendBottomPx}
          phonePanDropPx={0}
          phoneMapInteracting={viewport.isPhone && phoneMapInteracting}
          lowBandwidth={networkProfile.isEco}
        />
      </div>

      {/* Non-blocking Floating Error Toast (Bottom-aligned clear of top bars & Studio tabs) */}
      {activeError && (
        <LiquidGlassSurface
          cornerRadius={16}
          bezelWidth={16}
          displacementScale={22}
          aberrationIntensity={1.4}
          tone="elevated"
          role="alert"
          className={`fixed z-50 phi-menu-enter w-[calc(100vw-24px)] max-w-md -translate-x-1/2 shadow-2xl border border-rose-400/40 ${
            viewport.isPhone
              ? 'bottom-[68px] left-1/2'
              : viewport.isDesktopShell && dockOpen
              ? 'bottom-[68px] left-[calc(50%-216px)]'
              : 'bottom-[68px] left-1/2'
          }`}
          contentClassName="px-phi-3 py-phi-2 flex items-center gap-phi-2 text-phi-caption text-rose-50 bg-rose-950/65"
        >
          <MorphIcon icon={AlertTriangle} size={15} className="text-rose-200 shrink-0" reducedMotion="user" />
          <span className="flex-1 break-words leading-snug">{activeError}</span>
          {Boolean(error && (selectedCoords || lastAnalysisTargetRef.current)) && (
            <button
              type="button"
              onClick={handleRetryAnalysis}
              disabled={isLoading}
              className="px-2 py-1 rounded-lg bg-rose-500/30 hover:bg-rose-500/45 border border-rose-300/40 text-[10.5px] font-semibold text-white shrink-0 phi-transition disabled:opacity-45"
            >
              Réessayer
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setError(null);
              clearAuthError();
            }}
            aria-label="Fermer l'alerte"
            className="text-rose-200 hover:text-white phi-transition shrink-0"
          >
            <MorphIcon icon={X} size={14} reducedMotion="user" />
          </button>
        </LiquidGlassSurface>
      )}

      {/* 2A. COMPLETELY INDEPENDENT PHONE UI SHELL */}
      {viewport.isPhone && (
        <React.Suspense fallback={null}>
          <PhoneShell
            viewportWidth={viewport.width}
            viewportHeight={viewport.height}
            gmpQuotaExceeded={gmpQuotaExceeded}
            basemap={basemap}
            onChangeBasemap={setBasemap}
            viewMode={viewMode}
            onChangeViewMode={setViewMode}
            terrain3DEnabled={phoneTerrain3D}
            onToggleTerrain3D={() => setPhoneTerrain3D((v) => !v)}
            tilt3DEnabled={phoneTilt3D}
            onToggleTilt3D={() => setPhoneTilt3D((v) => !v)}
            onResetNorth={() => setPhoneResetNorthSeq((s) => s + 1)}
            onRecenterMap={() => setPhoneRecenterSeq((s) => s + 1)}
            basemapPickerOpen={phoneBasemapPickerOpen}
            onOpenBasemapPicker={() => setPhoneBasemapPickerOpen(true)}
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
            searchResults={searchResults}
            onQuickSelectLocation={handleQuickSelectLocation}
            searchDropdowns={searchDropdowns}
            authButton={authButton}
            ecoButton={ecoButton}
            gpsBusy={gpsBusy}
            onGps={handleGps}
            isNativeFsSupported={isNativeFsSupported}
            onPickFolder={handlePickFolder}
            onReset={handleReset}
            aoiDrawMode={aoiDrawMode}
            onChangeAoiDrawMode={setAoiDrawMode}
            activeAoi={activeAoi}
            onClearAoi={() => setActiveAoi(null)}
            onImportAoiGeoJson={handleImportAoiGeoJson}
            onOpenAoiPanel={() => openMonitoringTab('aoi')}
            headerMorphIcon={headerMorphIcon}
            studioContent={studioContent}
            assistantScreen={phoneAssistantScreen}
            activeAlertCount={activeAlertCount}
            voiceFullscreenActive={phoneVoiceFullscreen}
            splashActive={mobileSplashOpen}
            isMapInteracting={phoneMapInteracting}
            onBarModeChange={setPhoneBarMode}
            isEco={networkProfile.isEco}
            isOffline={networkProfile.isOffline}
            networkSummary={networkProfile.summaryLabel}
            onToggleEco={toggleEcoMode}
          />
        </React.Suspense>
      )}
      {viewport.isPhone && (
        <PhoneIntroOverlay
          open={mobileSplashOpen}
          onComplete={handleCompleteMobileSplash}
        />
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
            ecoButton={ecoButton}
            gpsBusy={gpsBusy}
            onGps={handleGps}
            isNativeFsSupported={isNativeFsSupported}
            onPickFolder={handlePickFolder}
            onReset={handleReset}
            headerMorphIcon={headerMorphIcon}
            studioContent={studioContent}
            activeAlertCount={activeAlertCount}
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
            ecoButton={ecoButton}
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
            activeAlertCount={activeAlertCount}
          />
        </React.Suspense>
      )}
    </div>
  );
};
