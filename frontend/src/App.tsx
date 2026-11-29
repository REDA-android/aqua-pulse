import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Droplets,
  Loader2,
  AlertTriangle,
  RotateCcw,
  Activity,
  Satellite,
  Database,
  Search,
  Crosshair,
  FolderOpen,
  UploadCloud,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  X,
  MessageSquare,
  LogIn,
  LogOut,
} from 'lucide';
import {
  AnalysisResponse,
  BasemapId,
  GeocodeResult,
  LiveSpectralTile,
  MapOverlayMode,
  SpectralIndexItem,
  StudioTab,
} from './types';
import {
  fetchGemmaBrief,
  fetchLiveSpectralTile,
  geocodePlace,
  runHydricAnalysis,
  updateCachedAnalysisBrief,
} from './services/api';
import {
  LocalGeoTarget,
  parseGeoFilesFallback,
  pickGeoFolderNative,
} from './services/localGeoLoader';
import { MapCanvas } from './components/MapCanvas';
import { TelemetryView } from './components/TelemetryView';
import { SatelliteView } from './components/SatelliteView';
import { CatalogView } from './components/CatalogView';
import { AssistantView } from './components/AssistantView';
import { useFirebaseAuth } from './contexts/FirebaseAuthContext';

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
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Studio dock & tabs
  const [dockOpen, setDockOpen] = useState(false);
  const [emptyBannerDismissed, setEmptyBannerDismissed] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>('telemetry');

  // Map & live satellite overlays
  const [basemap, setBasemap] = useState<BasemapId>('sentinel2');
  const [overlayMode, setOverlayMode] = useState<MapOverlayMode>('none');
  const [opacity, setOpacity] = useState<number>(0.78);

  // Live Sentinel-2 Planetary Computer spectral index state
  const [activeSpectralIndex, setActiveSpectralIndex] = useState<string>('NDWI');
  const [spectralTile, setSpectralTile] = useState<LiveSpectralTile | null>(null);
  const [spectralLoading, setSpectralLoading] = useState(false);
  const [applyingIndex, setApplyingIndex] = useState<string | null>(null);
  const [spectralError, setSpectralError] = useState<string | null>(null);

  // Search, GPS & Local GeoJSON folder state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [localTargets, setLocalTargets] = useState<LocalGeoTarget[]>([]);
  const [gpsBusy, setGpsBusy] = useState(false);

  const fallbackInputRef = useRef<HTMLInputElement>(null);
  const isNativeFsSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

  const loadSpectralTileFor = useCallback(async (lat: number, lon: number, indexCode: string) => {
    setActiveSpectralIndex(indexCode);
    setApplyingIndex(indexCode);
    setSpectralLoading(true);
    setSpectralError(null);
    try {
      const tile = await fetchLiveSpectralTile({ lat, lon, index: indexCode });
      setSpectralTile(tile);
      setOverlayMode('spectral');
    } catch (err: any) {
      setSpectralError(err.message || 'Impossible de calculer cette couche Sentinel-2.');
    } finally {
      setSpectralLoading(false);
      setApplyingIndex(null);
    }
  }, []);

  const analysisReqIdRef = useRef(0);
  const [briefLoading, setBriefLoading] = useState(false);

  const executeAnalysis = useCallback(
    async (lat: number, lon: number, name?: string, idxOverride?: string) => {
      const reqId = ++analysisReqIdRef.current;
      const targetIdx = idxOverride ?? activeSpectralIndex;
      setSelectedCoords({ lat, lon, name });
      setDockOpen(true);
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
        if (overlayMode === 'spectral') {
          loadSpectralTileFor(lat, lon, targetIdx);
        }

        // Upgrade Gemma 3 cloud brief asynchronously without blocking telemetry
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
    [activeSpectralIndex, overlayMode, loadSpectralTileFor]
  );

  const handleSelectMapLocation = useCallback(
    (lat: number, lon: number, name?: string) => {
      executeAnalysis(lat, lon, name);
    },
    [executeAnalysis]
  );

  const handleMapCenterChange = useCallback((lat: number, lon: number) => {
    setMapCenter({ lat, lon });
  }, []);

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
      const target = selectedCoords ?? mapCenter;
      loadSpectralTileFor(target.lat, target.lon, shortName);
    },
    [selectedCoords, mapCenter, loadSpectralTileFor]
  );

  const handleApplyCatalogIndex = useCallback(
    (idx: SpectralIndexItem) => {
      const target = selectedCoords ?? mapCenter;
      loadSpectralTileFor(target.lat, target.lon, idx.short_name);
    },
    [selectedCoords, mapCenter, loadSpectralTileFor]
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

  const handleFallbackFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setError(null);
    const targets = await parseGeoFilesFallback(e.target.files);
    setLocalTargets(targets);
    if (targets.length === 0) {
      setError('Aucun fichier .geojson ou .json géolocalisé détecté dans ce dossier.');
    }
  };

  const handleReset = () => {
    setAnalysis(null);
    setSelectedCoords(null);
    setSpectralTile(null);
    setOverlayMode('none');
    setError(null);
    setSpectralError(null);
    setLocalTargets([]);
    setDockOpen(false);
    setEmptyBannerDismissed(false);
  };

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

  const studioTabs: { id: StudioTab; label: string; icon: any }[] = [
    { id: 'telemetry', label: 'Hydrique', icon: Activity },
    { id: 'satellite', label: 'Satellite', icon: Satellite },
    { id: 'catalog', label: 'Catalogue', icon: Database },
    { id: 'assistant', label: 'Assistant', icon: MessageSquare },
  ];

  const activeError = error || authError;

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden bg-[#050811] text-slate-100">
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

      {/* 1. FULL-VIEWPORT INTERACTIVE SATELLITE / GOOGLE MAPS CANVAS */}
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
        onSelectLocation={handleSelectMapLocation}
        onMapCenterChange={handleMapCenterChange}
        dockOpen={dockOpen}
      />

      {/* 2. RESPONSIVE FLOATING TOP COMMAND BAR (2 clean rows on mobile, single compact row on md+) */}
      <header
        role="banner"
        className={`fixed inset-x-2.5 sm:inset-x-3 z-30 pointer-events-none flex flex-col gap-2 md:flex-row md:items-start md:justify-between md:gap-2.5 ${
          gmpQuotaExceeded ? 'top-12' : 'top-2.5 sm:top-3'
        }`}
      >
        {/* Row 1 on Mobile (Brand + Right Actions) / Transparent Flex Wrapper on Desktop */}
        <div className="flex items-center justify-between gap-2 w-full md:contents">
          {/* Brand Badge */}
          <div className="spatial-panel h-10 md:h-11 px-2.5 md:px-3 rounded-2xl flex items-center gap-2 md:gap-2.5 shrink-0 pointer-events-auto md:order-1">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-sky-400 to-emerald-400 flex items-center justify-center text-slate-950 shadow-md shadow-sky-500/20 shrink-0">
              <MorphIcon icon={headerMorphIcon} size={15} strokeWidth={2.5} reducedMotion="user" />
            </div>
            <div className="leading-tight">
              <h1 className="text-[11.5px] sm:text-xs font-extrabold tracking-tight text-white whitespace-nowrap">
                AQUA-PULSE
              </h1>
              <p className="hidden sm:block text-[9.5px] font-mono text-slate-400 whitespace-nowrap">
                Sentinel-2 · NASA · GEE
              </p>
            </div>
          </div>

          {/* Right: Google Auth + Reset + Studio Dock Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto shrink-0 md:order-3">
            {user ? (
              <button
                type="button"
                onClick={signOutUser}
                disabled={authBusy}
                title={`Connecté : ${user.displayName || user.email} — Cliquer pour se déconnecter`}
                aria-label="Se déconnecter du compte Google"
                className="spatial-panel h-10 md:h-11 px-2 sm:px-2.5 rounded-2xl text-xs font-medium text-slate-200 hover:text-white hover:border-white/20 inline-flex items-center gap-1.5 sm:gap-2 transition-all disabled:opacity-50"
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
                className="spatial-panel h-10 md:h-11 px-2.5 sm:px-3 rounded-2xl text-xs font-semibold text-slate-200 hover:text-white hover:border-sky-400/40 inline-flex items-center gap-1.5 transition-all disabled:opacity-50"
              >
                <MorphIcon
                  icon={authBusy ? Loader2 : LogIn}
                  size={14}
                  className={authBusy ? 'animate-spin text-sky-400' : 'text-sky-400'}
                  reducedMotion="user"
                />
                <span className="hidden md:inline">Connexion</span>
              </button>
            )}

            {selectedCoords && (
              <button
                type="button"
                onClick={handleReset}
                aria-label="Réinitialiser et revenir à l'état vide"
                className="spatial-panel h-10 md:h-11 px-2.5 sm:px-3 rounded-2xl text-xs font-medium text-slate-300 hover:text-white hover:border-white/20 inline-flex items-center gap-1.5 transition-all"
              >
                <MorphIcon icon={RotateCcw} size={14} reducedMotion="user" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDockOpen((o) => !o)}
              aria-expanded={dockOpen}
              aria-label={dockOpen ? 'Masquer le panneau Studio' : 'Ouvrir le panneau Studio'}
              className={`spatial-panel h-10 md:h-11 px-2.5 sm:px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 sm:gap-2 transition-all ${
                dockOpen
                  ? 'border-sky-400/40 text-sky-200'
                  : 'text-white hover:border-sky-400/40'
              }`}
            >
              <MorphIcon icon={dockOpen ? PanelRightClose : PanelRightOpen} size={15} reducedMotion="user" />
              <span className={analysis ? 'hidden sm:inline' : 'inline'}>Studio</span>
              {analysis && (
                <span className="px-1.5 py-0.5 rounded-md bg-emerald-400/20 text-emerald-300 font-mono text-[10px]">
                  {analysis.risk.score}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Row 2 on Mobile / Center-Left on Desktop: Omni-Search Input + Dropdown */}
        <div className="relative w-full md:flex-1 md:max-w-xl lg:max-w-2xl md:mr-auto min-w-0 pointer-events-auto md:order-2">
          <form
            onSubmit={handleSearch}
            role="search"
            aria-label="Rechercher un lieu sur Terre"
            className="spatial-panel h-10 md:h-11 rounded-2xl flex items-center pl-3 pr-1.5 gap-1.5 focus-within:border-sky-400/50 transition-colors"
          >
            <MorphIcon
              icon={searching || isLoading ? Loader2 : Search}
              size={15}
              className={searching || isLoading ? 'animate-spin text-sky-400 shrink-0' : 'text-slate-400 shrink-0'}
              reducedMotion="user"
            />
            <input
              id="place-search-input"
              name="place_query"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un barrage, lac, région..."
              aria-label="Nom du lieu à analyser"
              className="w-full bg-transparent text-[13px] md:text-xs text-white placeholder-slate-400 focus:outline-none min-w-0"
            />

            {/* Quick GPS Locate */}
            <button
              type="button"
              onClick={handleGps}
              disabled={gpsBusy || isLoading}
              title="Ma Position GPS"
              aria-label="Utiliser ma position GPS actuelle"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-emerald-400 hover:bg-emerald-400/15 transition-colors shrink-0 disabled:opacity-40"
            >
              <MorphIcon icon={gpsBusy ? Loader2 : Crosshair} size={15} className={gpsBusy ? 'animate-spin' : ''} reducedMotion="user" />
            </button>

            {/* Native showDirectoryPicker / webkitdirectory Fallback */}
            <button
              type="button"
              onClick={isNativeFsSupported ? handlePickNativeFolder : () => fallbackInputRef.current?.click()}
              disabled={isLoading}
              title="Charger un dossier local GeoJSON"
              aria-label="Charger un dossier local GeoJSON"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-sky-400 hover:bg-sky-400/15 transition-colors shrink-0 disabled:opacity-40"
            >
              <MorphIcon icon={isNativeFsSupported ? FolderOpen : UploadCloud} size={15} reducedMotion="user" />
            </button>

            {isNativeFsSupported && (
              <button
                type="button"
                onClick={() => fallbackInputRef.current?.click()}
                disabled={isLoading}
                title="Import dossier secours (webkitdirectory)"
                aria-label="Importer un dossier local de secours"
                className="hidden md:flex w-8 h-8 rounded-xl items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
              >
                <MorphIcon icon={UploadCloud} size={14} reducedMotion="user" />
              </button>
            )}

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
          </form>

          {/* Floating Geocode Results */}
          {searchResults.length > 0 && (
            <ul
              aria-label="Résultats de recherche"
              className="spatial-panel absolute top-11 md:top-12 inset-x-0 rounded-2xl overflow-hidden divide-y divide-white/[0.06] z-40 max-h-60 overflow-y-auto scroller"
            >
              {searchResults.map((r, i) => (
                <li key={`${r.latitude}-${r.longitude}-${i}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery(r.name.split(',')[0]);
                      executeAnalysis(r.latitude, r.longitude, r.name.split(',').slice(0, 2).join(','));
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-white/[0.07] flex items-center gap-2.5 text-xs text-slate-200 transition-colors"
                  >
                    <MorphIcon icon={MapPin} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
                    <span className="line-clamp-1">{r.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Floating Local GeoJSON Targets */}
          {localTargets.length > 0 && (
            <div className="spatial-panel absolute top-11 md:top-12 inset-x-0 rounded-2xl p-3 space-y-2 z-40">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-sky-300">
                  Cibles GeoJSON locales ({localTargets.length})
                </span>
                <button
                  type="button"
                  onClick={() => setLocalTargets([])}
                  className="text-slate-400 hover:text-white"
                  aria-label="Fermer les cibles locales"
                >
                  <MorphIcon icon={X} size={13} reducedMotion="user" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {localTargets.map((t) => (
                  <button
                    key={t.fileName}
                    type="button"
                    onClick={() => {
                      setLocalTargets([]);
                      executeAnalysis(t.latitude, t.longitude, t.fileName);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-sky-400/20 border border-white/10 text-[11px] text-white font-medium transition-colors"
                  >
                    {t.fileName} ({t.latitude.toFixed(2)}, {t.longitude.toFixed(2)})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Non-blocking Floating Error Toast */}
      {activeError && (
        <div
          role="alert"
          className="fixed top-[108px] md:top-16 left-1/2 -translate-x-1/2 z-40 spatial-panel border-rose-500/40 bg-rose-950/85 rounded-2xl px-3.5 sm:px-4 py-2.5 flex items-center gap-2.5 text-xs text-rose-100 w-[calc(100vw-20px)] max-w-md shadow-2xl"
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
            className="text-rose-300 hover:text-white shrink-0"
          >
            <MorphIcon icon={X} size={14} reducedMotion="user" />
          </button>
        </div>
      )}

      {/* 3. MANDATORY EMPTY STATE FLOATING CARD (Non-blocking, dismissible, disappears once a location is picked) */}
      {!selectedCoords && !dockOpen && !emptyBannerDismissed && (
        <div
          className={`fixed inset-x-2.5 sm:inset-x-auto sm:left-3 sm:max-w-[330px] z-20 spatial-panel rounded-2xl p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 transition-all ${
            basemap === 'google' ? 'bottom-[90px] sm:bottom-[84px]' : 'bottom-[82px] sm:bottom-16'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-sky-400/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                <MorphIcon icon={Satellite} size={16} reducedMotion="user" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs font-bold text-white truncate">Prêt pour l'analyse satellitaire</h2>
                <p className="text-[10.5px] text-slate-400">État vide · Zéro donnée fictive</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEmptyBannerDismissed(true)}
              aria-label="Fermer le message d'accueil"
              title="Fermer"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 -mr-1 -mt-1"
            >
              <MorphIcon icon={X} size={14} reducedMotion="user" />
            </button>
          </div>
          <p className="text-[11.5px] text-slate-300 leading-relaxed">
            Touchez n'importe quel point du globe pour lancer NASA POWER, WeatherNext et les indices Sentinel-2 en direct.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleGps}
              disabled={gpsBusy}
              className="flex-1 h-9 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <MorphIcon icon={gpsBusy ? Loader2 : Crosshair} size={14} className={gpsBusy ? 'animate-spin' : ''} reducedMotion="user" />
              <span>Ma Position</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('catalog');
                setDockOpen(true);
              }}
              className="flex-1 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 font-medium text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <MorphIcon icon={Database} size={14} className="text-sky-400" reducedMotion="user" />
              <span>280+ Indices</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. SLEEK FLOATING SIDE STUDIO DOCK (Compact beside the map on Desktop, Full-Width Bottom Sheet on Mobile) */}
      {dockOpen && (
        <aside
          aria-label="Panneau Studio AQUA-PULSE"
          className={`fixed z-30 spatial-panel flex flex-col overflow-hidden
                     inset-x-0 bottom-0 h-[66dvh] max-h-[66dvh] rounded-t-2xl rounded-b-none border-b-0
                     md:inset-x-auto md:top-[68px] md:right-3 md:h-auto md:max-h-none md:rounded-2xl md:border-b md:w-[392px] xl:w-[412px] ${
                       basemap === 'google' ? 'md:bottom-7' : 'md:bottom-3'
                     }`}
        >
          {/* Mobile Bottom-Sheet Centered Drag Handle & Header */}
          <div className="flex md:hidden flex-col pt-2 pb-1 shrink-0">
            <div className="flex justify-center pb-1.5">
              <span className="w-10 h-1 rounded-full bg-white/25" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between gap-2 px-3">
              <span className="text-[11px] font-semibold text-slate-300 truncate">
                {analysis?.location.name || selectedCoords?.name || 'Studio AQUA-PULSE'}
              </span>
              <button
                type="button"
                onClick={() => setDockOpen(false)}
                aria-label="Fermer le panneau Studio"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
              >
                <MorphIcon icon={X} size={15} reducedMotion="user" />
              </button>
            </div>
          </div>

          {/* Dock Segmented Tab Bar */}
          <nav
            aria-label="Sections du Studio"
            className="px-2 pb-2 pt-1 md:pt-2 border-b border-white/[0.07] shrink-0"
          >
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#050811]/90 border border-white/[0.06]">
              {studioTabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`h-9 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-semibold transition-all min-w-0 px-0.5 ${
                      isActive
                        ? 'bg-white/[0.12] text-white shadow-sm ring-1 ring-white/10'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    <MorphIcon
                      icon={tab.icon}
                      size={13}
                      strokeWidth={isActive ? 2.3 : 1.8}
                      className={isActive ? 'text-sky-400' : ''}
                      reducedMotion="user"
                    />
                    <span className="truncate max-w-full">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Loading Indicator inside Dock */}
          {isLoading && (
            <div
              role="status"
              aria-live="polite"
              className="mx-3 mt-3 px-3 py-2.5 rounded-xl bg-sky-500/10 border border-sky-400/30 flex items-center gap-2.5 text-xs shrink-0"
            >
              <MorphIcon icon={Loader2} size={15} className="text-sky-400 animate-spin shrink-0" reducedMotion="user" />
              <div className="min-w-0">
                <p className="font-semibold text-sky-200 truncate">Analyse satellitaire en cours...</p>
                <p className="text-[10px] text-sky-300/75 truncate">NASA POWER (30j) · WeatherNext (7j) · GIBS</p>
              </div>
            </div>
          )}

          {/* Dock Scrollable Content */}
          <main role="main" className="flex-1 overflow-y-auto overflow-x-hidden scroller p-3 space-y-3 safe-pb">
            {activeTab === 'telemetry' && (
              <TelemetryView
                data={analysis}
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
                onChangeOverlayMode={setOverlayMode}
                opacity={opacity}
                onChangeOpacity={setOpacity}
                activeSpectralIndex={activeSpectralIndex}
                spectralTile={spectralTile}
                spectralLoading={spectralLoading}
                spectralError={spectralError}
                onApplySpectralIndex={handleApplyIndexByName}
              />
            )}

            {activeTab === 'catalog' && (
              <CatalogView
                activeSpectralIndex={activeSpectralIndex}
                isSpectralActive={overlayMode === 'spectral' && Boolean(spectralTile)}
                applyingIndex={applyingIndex}
                onApplySpectralIndex={handleApplyCatalogIndex}
              />
            )}

            {activeTab === 'assistant' && (
              <AssistantView
                analysis={analysis}
                selectedCoords={selectedCoords}
                mapCenter={mapCenter}
                activeSpectralIndex={activeSpectralIndex}
                onReanalyzeBrief={handleReanalyzeBrief}
                briefLoading={isLoading || briefLoading}
              />
            )}
          </main>
        </aside>
      )}
    </div>
  );
};
