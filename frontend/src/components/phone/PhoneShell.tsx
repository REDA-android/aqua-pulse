import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Button, Spinner, TabBar } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  Activity,
  ChevronLeft,
  Compass,
  Database,
  Globe,
  Layers,
  Loader2,
  LogIn,
  Map,
  MessageSquare,
  Mountain,
  RotateCcw,
  RotateCw,
  Satellite,
  Search,
  X,
} from 'lucide';
import {
  AnalysisResponse,
  AoiDrawMode,
  AoiPolygon,
  BasemapId,
  GeocodeResult,
  StudioTab,
} from '../../types';
import { SheetDetent } from '../../utils/viewportLayout';
import {
  computePhoneTopBarLayout,
  PHONE_BAR_SPRING,
  PhoneBarVisualMode,
} from '../../utils/mobileNavBehavior';
import { usePhoneBarInteraction } from '../../hooks/usePhoneBarInteraction';
import { useLanguage } from '../../contexts/LanguageContext';
import { useFirebaseAuth } from '../../contexts/FirebaseAuthContext';
import { PhoneAuthSheet } from './PhoneAuthSheet';
import { PhoneBasemapSheet } from './PhoneBasemapSheet';
import { PhoneQuickSearchPopover } from './PhoneQuickSearchPopover';

interface Props {
  viewportWidth: number;
  viewportHeight: number;
  gmpQuotaExceeded: boolean;
  basemap: BasemapId;
  onChangeBasemap: (id: BasemapId) => void;
  viewMode: '2d' | '3d';
  onChangeViewMode: (mode: '2d' | '3d') => void;
  terrain3DEnabled: boolean;
  onToggleTerrain3D: () => void;
  tilt3DEnabled: boolean;
  onToggleTilt3D: () => void;
  onResetNorth: () => void;
  onRecenterMap: () => void;
  basemapPickerOpen: boolean;
  onOpenBasemapPicker: () => void;
  onCloseBasemapPicker: () => void;
  activeTab: StudioTab;
  sheetDetent: SheetDetent;
  onSelectMap: () => void;
  onSelectStudioTab: (tab: StudioTab) => void;
  onChangeDetent: (detent: SheetDetent) => void;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  analysis: AnalysisResponse | null;
  isLoading: boolean;
  query: string;
  onChangeQuery: (q: string) => void;
  searching: boolean;
  onSubmitSearch: (e: React.FormEvent) => void;
  searchResults: GeocodeResult[];
  onQuickSelectLocation: (lat: number, lon: number, label: string) => void;
  searchDropdowns: React.ReactNode;
  authButton: React.ReactNode;
  gpsBusy: boolean;
  onGps: () => void;
  isNativeFsSupported: boolean;
  onPickFolder: () => void;
  onReset: () => void;
  aoiDrawMode: AoiDrawMode;
  onChangeAoiDrawMode: (mode: AoiDrawMode) => void;
  activeAoi: AoiPolygon | null;
  onClearAoi: () => void;
  onImportAoiGeoJson: (file: File) => void;
  onOpenAoiPanel: () => void;
  headerMorphIcon: any;
  studioContent: React.ReactNode;
  assistantScreen: React.ReactNode;
  activeAlertCount?: number;
  voiceFullscreenActive?: boolean;
  splashActive?: boolean;
  isMapInteracting?: boolean;
  onBarModeChange?: (mode: PhoneBarVisualMode) => void;
  ecoButton?: React.ReactNode;
  isEco?: boolean;
  isOffline?: boolean;
  networkSummary?: string;
  onToggleEco?: () => void;
}

import type { I18nKey } from '../../utils/i18n';

const TAB_TITLE_KEYS: Record<StudioTab, I18nKey> = {
  telemetry: 'tab.telemetry',
  satellite: 'tab.satellite',
  monitoring: 'tab.monitoring',
  catalog: 'tab.catalog',
  lab: 'tab.lab',
  assistant: 'tab.assistant',
};

/**
 * Independent Mobile-Only Shell (< 768px):
 * - Unobstructed Map canvas with compact "Calques & 3D" button & expandable Map Bottom Sheet
 * - Compact hierarchical header (48px, no redundant stacked metadata rows)
 * - Clean, spaced mobile bottom navigation bar (hidden ONLY during fullscreen Live Voice)
 * - Zero horizontal overflow on all mobile widths (360px - 767px)
 */
export const PhoneShell: React.FC<Props> = React.memo(
  ({
    viewportWidth,
    viewportHeight,
    gmpQuotaExceeded,
    basemap,
    onChangeBasemap,
    viewMode,
    onChangeViewMode,
    terrain3DEnabled,
    onToggleTerrain3D,
    tilt3DEnabled,
    onToggleTilt3D,
    onResetNorth,
    onRecenterMap,
    basemapPickerOpen,
    onOpenBasemapPicker,
    onCloseBasemapPicker,
    activeTab,
    sheetDetent,
    onSelectMap,
    onSelectStudioTab,
    selectedCoords,
    analysis,
    isLoading,
    query,
    onChangeQuery,
    searching,
    onSubmitSearch,
    searchResults,
    onQuickSelectLocation,
    authButton: _authButton,
    gpsBusy,
    onGps,
    isNativeFsSupported,
    onPickFolder,
    onReset,
    aoiDrawMode,
    onChangeAoiDrawMode,
    activeAoi,
    onClearAoi,
    onImportAoiGeoJson,
    onOpenAoiPanel,
    studioContent,
    assistantScreen,
    voiceFullscreenActive = false,
    splashActive = false,
    isMapInteracting = false,
    onBarModeChange,
    ecoButton,
    isEco = false,
    isOffline = false,
    networkSummary = '',
    onToggleEco,
  }) => {
    const [quickSearchOpen, setQuickSearchOpen] = useState(false);
    const [authSheetOpen, setAuthSheetOpen] = useState(false);
    const geoJsonInputRef = useRef<HTMLInputElement>(null);
    const { t } = useLanguage();
    const {
      user,
      authBusy,
      authError,
      clearAuthError,
      signInWithGoogle,
      signOutUser,
      savedAnalyses,
      watchedZones,
      chatSessions,
    } = useFirebaseAuth();

    const isMapView = sheetDetent === 'compact';
    const topBarLayout = useMemo(
      () => computePhoneTopBarLayout(viewportWidth, viewportHeight),
      [viewportWidth, viewportHeight]
    );

    const {
      barMode,
      navMetrics,
      barMotionTarget,
      showCompactPill,
      setUserMinimized,
      expandBar,
      studioMainRef,
      handleStudioScroll,
      handleNavPointerDown,
      handleNavPointerMove,
      handleNavPointerUp,
      handleNavClickCapture,
    } = usePhoneBarInteraction({
      viewportWidth,
      viewportHeight,
      isMapView,
      activeTab,
      voiceFullscreenActive,
      splashActive,
      basemapPickerOpen,
      mapSheetExpanded: quickSearchOpen,
      aoiDrawModeActive: aoiDrawMode !== 'none',
      isMapInteracting,
      onBarModeChange,
    });

    // Auto-collapse quick search popover when drawing AOI, leaving map view, or opening basemap sheet
    useEffect(() => {
      if (aoiDrawMode !== 'none') {
        setQuickSearchOpen(false);
      }
    }, [aoiDrawMode]);

    useEffect(() => {
      if (!isMapView || basemapPickerOpen) {
        setQuickSearchOpen(false);
      }
      if (!isMapView || basemapPickerOpen || quickSearchOpen) {
        setAuthSheetOpen(false);
      }
    }, [isMapView, basemapPickerOpen, quickSearchOpen]);

    const locationTitle =
      analysis?.location.name ||
      selectedCoords?.name ||
      (selectedCoords
        ? `${selectedCoords.lat.toFixed(3)}°, ${selectedCoords.lon.toFixed(3)}°`
        : null);

    const handleAoiFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        onImportAoiGeoJson(file);
        setQuickSearchOpen(false);
      }
      e.target.value = '';
    };

    const activePhoneNavValue: 'map' | StudioTab | null = isMapView
      ? 'map'
      : activeTab === 'monitoring'
      ? null
      : activeTab;

    const compactNavIcon = useMemo(() => {
      if (isMapView) return Map;
      if (activeTab === 'telemetry') return Activity;
      if (activeTab === 'satellite') return Satellite;
      if (activeTab === 'catalog') return Database;
      if (activeTab === 'monitoring') return Layers;
      if (activeTab === 'assistant') return MessageSquare;
      return Map;
    }, [isMapView, activeTab]);

    const phoneTabItems = useMemo(
      () => [
        {
          value: 'map',
          label: t('nav.map'),
          icon: <MorphIcon icon={Map} size={16} strokeWidth={2} reducedMotion="user" />,
        },
        {
          value: 'telemetry',
          label: t('nav.telemetry'),
          icon: <MorphIcon icon={Activity} size={16} strokeWidth={2} reducedMotion="user" />,
        },
        {
          value: 'satellite',
          label: t('nav.satellite'),
          icon: <MorphIcon icon={Satellite} size={16} strokeWidth={2} reducedMotion="user" />,
        },
        {
          value: 'catalog',
          label: t('nav.catalog'),
          icon: <MorphIcon icon={Database} size={16} strokeWidth={2} reducedMotion="user" />,
        },
        {
          value: 'assistant',
          label: t('nav.assistant'),
          icon: <MorphIcon icon={MessageSquare} size={16} strokeWidth={2} reducedMotion="user" />,
        },
      ],
      [t]
    );

    return (
      <MotionConfig reducedMotion="user">
        <input
          ref={geoJsonInputRef}
          type="file"
          accept=".geojson,.json,application/geo+json,application/json"
          onChange={handleAoiFileChange}
          className="hidden"
          aria-hidden="true"
        />

        {/* 1. VUE CARTE — ADAPTIVE SAFE-AREA TOP BAR (Recherche, Carte 3D, Calques, Connexion) */}
        {isMapView && !voiceFullscreenActive && !splashActive && (
          <header
            role="banner"
            style={{
              top: gmpQuotaExceeded
                ? 'calc(env(safe-area-inset-top, 0px) + 46px)'
                : 'calc(env(safe-area-inset-top, 0px) + 10px)',
              left: 'max(12px, env(safe-area-inset-left, 0px))',
              right: 'max(12px, env(safe-area-inset-right, 0px))',
              gap: `${topBarLayout.gapPx}px`,
            }}
            className="fixed z-30 pointer-events-none flex items-center justify-between"
          >
            {/* Dedicated Search Trigger Pill */}
            <button
              type="button"
              onClick={() => {
                setAuthSheetOpen(false);
                setQuickSearchOpen((v) => !v);
              }}
              aria-haspopup="dialog"
              aria-expanded={quickSearchOpen}
              aria-label="Rechercher un lieu, coordonnées, formations et outils AOI"
              data-testid="phone-quick-search-btn"
              className={`pointer-events-auto flex-1 min-w-0 h-11 min-h-[44px] rounded-full border px-3 flex items-center gap-2 text-left backdrop-blur-md shadow-[0_10px_28px_rgba(2,6,18,0.45)] phi-transition active:scale-[0.98] ${
                quickSearchOpen
                  ? 'bg-sky-600/90 border-sky-300/60 text-white'
                  : 'bg-[#091224]/70 border-white/25 text-slate-200'
              }`}
            >
              <MorphIcon
                icon={quickSearchOpen ? X : isLoading ? Loader2 : Search}
                size={15}
                className={
                  quickSearchOpen
                    ? 'text-white shrink-0'
                    : isLoading
                    ? 'animate-spin text-sky-400 shrink-0'
                    : 'text-sky-400 shrink-0'
                }
                reducedMotion="user"
              />
              <span
                className={`text-[12.5px] font-medium truncate ${
                  quickSearchOpen
                    ? 'text-white'
                    : query.trim() || locationTitle
                    ? 'text-white'
                    : 'text-slate-300'
                }`}
              >
                {quickSearchOpen
                  ? 'Fermer'
                  : query.trim() || locationTitle || topBarLayout.searchPlaceholder}
              </span>
            </button>

            <div
              style={{ gap: `${topBarLayout.gapPx}px` }}
              className="aq-phone-top-actions pointer-events-auto flex items-center shrink-0"
            >
              {/* Direct 1-Tap 3D Map Toggle */}
              <Button
                type="button"
                variant={viewMode === '3d' ? 'filled' : 'glass'}
                tint={viewMode === '3d' ? '#0284c7' : undefined}
                size="lg"
                onClick={() => {
                  setQuickSearchOpen(false);
                  setAuthSheetOpen(false);
                  onChangeViewMode(viewMode === '3d' ? '2d' : '3d');
                }}
                aria-pressed={viewMode === '3d'}
                aria-label={viewMode === '3d' ? 'Revenir à la carte 2D' : 'Activer la carte Globe 3D'}
                data-testid="phone-3d-toggle-btn"
                icon={
                  <MorphIcon
                    icon={Globe}
                    size={15}
                    className={viewMode === '3d' ? 'text-white' : 'text-sky-400'}
                    reducedMotion="user"
                  />
                }
                className="aq-glisse-btn !h-11 !px-2.5 shrink-0"
              >
                3D
              </Button>

              {/* Basemaps & Layers Drawer */}
              <Button
                type="button"
                variant="glass"
                size="lg"
                onClick={() => {
                  setQuickSearchOpen(false);
                  setAuthSheetOpen(false);
                  onOpenBasemapPicker();
                }}
                aria-haspopup="dialog"
                aria-expanded={basemapPickerOpen}
                aria-label="Ouvrir Calques et fonds cartographiques"
                data-testid="phone-layers-3d-btn"
                icon={
                  <MorphIcon
                    icon={Layers}
                    size={15}
                    className="text-sky-400"
                    reducedMotion="user"
                  />
                }
                className="aq-glisse-btn !h-11 shrink-0"
              />

              {topBarLayout.showEcoInTopBar && ecoButton}

              {/* Dedicated Connection / Account Sheet Trigger */}
              <Button
                type="button"
                variant={user ? 'filled' : 'glass'}
                tint={user ? '#0f172a' : undefined}
                size="lg"
                onClick={() => {
                  setQuickSearchOpen(false);
                  onCloseBasemapPicker();
                  setAuthSheetOpen(true);
                }}
                aria-haspopup="dialog"
                aria-expanded={authSheetOpen}
                aria-label={
                  user
                    ? `Compte connecté : ${user.displayName || user.email || 'Google'}`
                    : 'Connexion Google et synchronisation'
                }
                data-testid="phone-auth-btn"
                className={`aq-glisse-btn !h-11 shrink-0 ${
                  topBarLayout.showAuthLabelInTopBar && !user ? '!px-3' : '!px-2.5'
                }`}
              >
                {user ? (
                  <span className="inline-flex items-center gap-1.5">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full ring-1 ring-emerald-400/70"
                      />
                    ) : (
                      <span className="w-6 h-6 rounded-full bg-sky-400/25 text-sky-200 flex items-center justify-center text-[10px] font-bold">
                        {(user.displayName || user.email || 'U')[0].toUpperCase()}
                      </span>
                    )}
                    {topBarLayout.showAuthLabelInTopBar && (
                      <span className="text-[11px] font-semibold text-emerald-300">Compte</span>
                    )}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <MorphIcon
                      icon={authBusy ? Loader2 : LogIn}
                      size={15}
                      className={authBusy ? 'animate-spin text-sky-300' : 'text-sky-400'}
                      reducedMotion="user"
                    />
                    {topBarLayout.showAuthLabelInTopBar && (
                      <span className="text-[11.5px] font-semibold text-white">Connexion</span>
                    )}
                  </span>
                )}
              </Button>
            </div>
          </header>
        )}

        {/* Quick 3D Camera & Relief Strip when Globe 3D is active on phone */}
        {isMapView &&
          viewMode === '3d' &&
          !quickSearchOpen &&
          !basemapPickerOpen &&
          !authSheetOpen &&
          !voiceFullscreenActive &&
          !splashActive && (
            <div
              data-testid="phone-3d-controls-strip"
              role="group"
              aria-label="Contrôles rapides de la carte 3D"
              style={{
                top: gmpQuotaExceeded
                  ? 'calc(env(safe-area-inset-top, 0px) + 100px)'
                  : 'calc(env(safe-area-inset-top, 0px) + 62px)',
                left: 'max(12px, env(safe-area-inset-left, 0px))',
                right: 'max(12px, env(safe-area-inset-right, 0px))',
              }}
              className="fixed z-20 pointer-events-none flex items-center"
            >
              <div
                className={`pointer-events-auto inline-flex items-center max-w-full overflow-x-auto no-scrollbar py-0.5 ${
                  topBarLayout.isUltraNarrow ? 'gap-1' : 'gap-1.5'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={terrain3DEnabled}
                  onClick={onToggleTerrain3D}
                  className={`min-h-[38px] rounded-full border backdrop-blur-md font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 phi-transition ${
                    topBarLayout.isUltraNarrow ? 'px-2.5 text-[10.5px]' : 'px-3 text-[11px]'
                  } ${
                    terrain3DEnabled
                      ? 'bg-emerald-500/85 border-emerald-300/60 text-slate-950'
                      : 'bg-[#091224]/70 border-white/20 text-slate-100'
                  }`}
                >
                  <MorphIcon icon={Mountain} size={13} reducedMotion="user" />
                  <span>{topBarLayout.isUltraNarrow ? 'DEM 3D' : 'Relief DEM'}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={tilt3DEnabled}
                  onClick={onToggleTilt3D}
                  className={`min-h-[38px] rounded-full border backdrop-blur-md font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 phi-transition ${
                    topBarLayout.isUltraNarrow ? 'px-2.5 text-[10.5px]' : 'px-3 text-[11px]'
                  } ${
                    tilt3DEnabled
                      ? 'bg-sky-500/85 border-sky-300/60 text-slate-950'
                      : 'bg-[#091224]/70 border-white/20 text-slate-100'
                  }`}
                >
                  <MorphIcon icon={RotateCw} size={13} reducedMotion="user" />
                  <span>{tilt3DEnabled ? 'Incliné' : 'Zénith'}</span>
                </button>
                <button
                  type="button"
                  onClick={onResetNorth}
                  className={`min-h-[38px] rounded-full border border-white/20 bg-[#091224]/70 backdrop-blur-md font-semibold text-slate-100 inline-flex items-center gap-1 whitespace-nowrap shrink-0 active:bg-white/15 ${
                    topBarLayout.isUltraNarrow ? 'px-2.5 text-[10.5px]' : 'px-3 text-[11px]'
                  }`}
                >
                  <MorphIcon icon={Compass} size={13} className="text-sky-300" reducedMotion="user" />
                  <span>Nord</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeViewMode('2d')}
                  className={`min-h-[38px] rounded-full border border-white/20 bg-[#091224]/70 backdrop-blur-md font-semibold text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 active:bg-white/15 ${
                    topBarLayout.isUltraNarrow ? 'px-2.5 text-[10.5px]' : 'px-3 text-[11px]'
                  }`}
                >
                  <span>2D</span>
                </button>
              </div>
            </div>
          )}

        {isMapView && !voiceFullscreenActive && !splashActive && (
          <PhoneQuickSearchPopover
            open={quickSearchOpen}
            gmpQuotaExceeded={gmpQuotaExceeded}
            query={query}
            onChangeQuery={onChangeQuery}
            searching={searching}
            isLoading={isLoading}
            searchResults={searchResults}
            gpsBusy={gpsBusy}
            onGps={onGps}
            onSelectCoordinates={onQuickSelectLocation}
            onSubmitFallbackSearch={onSubmitSearch}
            onClose={() => setQuickSearchOpen(false)}
            isNativeFsSupported={isNativeFsSupported}
            onPickFolder={onPickFolder}
            viewMode={viewMode}
            onChangeViewMode={onChangeViewMode}
            activeAoi={activeAoi}
            onChangeAoiDrawMode={onChangeAoiDrawMode}
            onTriggerAoiImport={() => geoJsonInputRef.current?.click()}
            onOpenAoiPanel={onOpenAoiPanel}
            onClearAoi={onClearAoi}
            analysis={analysis}
            onSelectStudioTab={onSelectStudioTab}
            onReset={onReset}
          />
        )}

        {/* 3. STUDIO FULL-HEIGHT VIEW (Analyse, Sat, Veille, Index, Géo, IA) */}
        <section
          aria-label={t(TAB_TITLE_KEYS[activeTab])}
          aria-hidden={isMapView}
          data-phone-view={isMapView ? 'map' : activeTab}
          style={{
            top: gmpQuotaExceeded ? '38px' : '0px',
            bottom: '0px',
          }}
          className={`fixed inset-x-0 z-30 flex flex-col overflow-hidden bg-[#050811] phi-sheet-transition ${
            isMapView
              ? 'translate-y-full opacity-0 pointer-events-none invisible'
              : 'translate-y-0 opacity-100 pointer-events-auto visible'
          }`}
        >
          {/* Compact Hierarchical Mobile Top App Bar (48px + safe-area top) */}
          {!voiceFullscreenActive && (
            <header
              style={{
                paddingTop: 'env(safe-area-inset-top, 0px)',
                minHeight: 'calc(48px + env(safe-area-inset-top, 0px))',
                paddingLeft: 'max(8px, env(safe-area-inset-left, 0px))',
                paddingRight: 'max(8px, env(safe-area-inset-right, 0px))',
              }}
              className="border-b border-white/[0.08] bg-[#070b15] flex items-center justify-between gap-2 shrink-0"
            >
              <div className="flex items-center gap-1 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={onSelectMap}
                  aria-label={t('action.backToMap')}
                  className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 active:bg-white/10 shrink-0"
                >
                  <MorphIcon icon={ChevronLeft} size={20} reducedMotion="user" />
                </button>
                <h1 className="text-[15px] font-bold text-white truncate leading-none">
                  {t(TAB_TITLE_KEYS[activeTab])}
                </h1>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 pr-1">
                {locationTitle && (activeTab === 'satellite' || activeTab === 'lab') && (
                  <span className="max-w-[115px] px-2 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[10.5px] font-medium text-slate-300 truncate">
                    {locationTitle}
                  </span>
                )}
                {selectedCoords && activeTab === 'telemetry' && (
                  <button
                    type="button"
                    onClick={onReset}
                    aria-label={t('action.resetZone')}
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.05] text-slate-300 active:bg-white/15 flex items-center justify-center shrink-0"
                  >
                    <MorphIcon icon={RotateCcw} size={15} reducedMotion="user" />
                  </button>
                )}
              </div>
            </header>
          )}

          {/* Non-blocking Satellite Analysis Loading Strip */}
          {isLoading && !voiceFullscreenActive && (
            <div
              role="status"
              aria-live="polite"
              className="mx-3 mt-2 px-3 py-2 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center gap-2 text-xs shrink-0"
            >
              <Spinner size="sm" className="text-sky-400 shrink-0" />
              <span className="font-semibold text-sky-200 truncate">
                {t('status.analyzingSatellite')}
              </span>
            </div>
          )}

          {isMapView ? null : activeTab === 'assistant' ? (
            <div
              className="flex-1 min-h-0 overflow-hidden"
              style={{
                paddingBottom: voiceFullscreenActive
                  ? '0px'
                  : `calc(${navMetrics.overlayBottomPx + 8}px + env(safe-area-inset-bottom))`,
              }}
            >
              {assistantScreen}
            </div>
          ) : (
            <div className="relative flex-1 min-h-0 flex flex-col">
              <main
                ref={studioMainRef}
                role="main"
                onScroll={handleStudioScroll}
                style={{
                  paddingBottom: `calc(${
                    navMetrics.overlayBottomPx + 24
                  }px + env(safe-area-inset-bottom))`,
                }}
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden mobile-scroller px-3 py-3 space-y-3"
              >
                {studioContent}
              </main>
              {!voiceFullscreenActive && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#050811] via-[#050811]/75 to-transparent aq-phone-bar-transition ${
                    barMode === 'expanded' ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              )}
            </div>
          )}
        </section>

        {/* 4. LIQUID GLASS MOBILE BOTTOM TAB BAR (Morphs cleanly into X-style bottom-left circular button) */}
        {!voiceFullscreenActive && !splashActive && (
          <motion.nav
            aria-label="Navigation principale téléphone"
            aria-hidden={barMode === 'retracted'}
            data-testid="phone-bottom-nav"
            data-bar-mode={barMode}
            initial={false}
            animate={barMotionTarget}
            transition={{
              scale: PHONE_BAR_SPRING,
              scaleY: PHONE_BAR_SPRING,
              y: PHONE_BAR_SPRING,
              opacity: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
            }}
            onPointerDown={handleNavPointerDown}
            onPointerMove={handleNavPointerMove}
            onPointerUp={handleNavPointerUp}
            onPointerCancel={handleNavPointerUp}
            onClickCapture={handleNavClickCapture}
            style={
              {
                bottom: `calc(${navMetrics.barBottomOffsetPx}px + env(safe-area-inset-bottom, 0px))`,
                paddingLeft: 'max(12px, env(safe-area-inset-left, 0px))',
                paddingRight: 'max(12px, env(safe-area-inset-right, 0px))',
                transformOrigin: '24px 50%',
                touchAction: isMapView ? 'pan-x' : 'manipulation',
                '--aq-tab-height': `${navMetrics.tabHeightPx}px`,
                '--aq-tab-inset': `${navMetrics.tabInsetPx}px`,
                '--aq-tab-font-size': navMetrics.isCompactPhone ? '9px' : '9.5px',
                '--aq-tab-icon-size': navMetrics.isCompactPhone ? '15px' : '16px',
              } as React.CSSProperties
            }
            className="fixed inset-x-0 z-40 overflow-visible pointer-events-none will-change-transform"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {showCompactPill ? (
                <motion.div
                  key="phone-nav-compact-pill"
                  initial={{ opacity: 0, scale: 0.68 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.68 }}
                  transition={{
                    scale: PHONE_BAR_SPRING,
                    opacity: { duration: 0.16, ease: [0.22, 1, 0.36, 1] },
                  }}
                  style={{ transformOrigin: '22px 50%' }}
                  className="inline-flex pointer-events-auto"
                >
                  <Button
                    type="button"
                    variant="glass"
                    size="lg"
                    data-testid="phone-nav-compact-pill"
                    onClick={expandBar}
                    aria-label="Afficher la barre de navigation complète"
                    style={{
                      width: `${navMetrics.fabSizePx}px`,
                      height: `${navMetrics.fabSizePx}px`,
                      padding: 0,
                      borderRadius: '9999px',
                    }}
                    icon={
                      <MorphIcon
                        icon={compactNavIcon}
                        size={18}
                        className="text-sky-400 shrink-0"
                        reducedMotion="user"
                      />
                    }
                    className="aq-glisse-btn !p-0 !rounded-full aspect-square shrink-0"
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="phone-nav-full-bar"
                  initial={{ opacity: 0, scaleX: 0.22, scaleY: 0.86 }}
                  animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
                  exit={{ opacity: 0, scaleX: 0.22, scaleY: 0.86 }}
                  transition={{
                    scaleX: PHONE_BAR_SPRING,
                    scaleY: PHONE_BAR_SPRING,
                    opacity: { duration: 0.16, ease: [0.22, 1, 0.36, 1] },
                  }}
                  style={{ transformOrigin: '22px 50%' }}
                  className={`relative w-full aq-cqi-host overflow-visible ${
                    barMode === 'expanded' ? 'pointer-events-auto' : 'pointer-events-none'
                  }`}
                >
                  <TabBar
                    className="aq-phone-tabbar"
                    items={phoneTabItems}
                    value={activePhoneNavValue}
                    onValueChange={(val) => {
                      setUserMinimized(false);
                      if (val === 'map') {
                        onSelectMap();
                      } else {
                        onSelectStudioTab(val as StudioTab);
                      }
                    }}
                    aria-label="Navigation principale téléphone"
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </motion.nav>
        )}

        {/* 5. UNIFIED MOBILE "CALQUES & 3D" DRAWER */}
        <PhoneBasemapSheet
          open={basemapPickerOpen}
          basemap={basemap}
          onSelect={onChangeBasemap}
          viewMode={viewMode}
          onChangeViewMode={onChangeViewMode}
          terrain3DEnabled={terrain3DEnabled}
          onToggleTerrain3D={onToggleTerrain3D}
          tilt3DEnabled={tilt3DEnabled}
          onToggleTilt3D={onToggleTilt3D}
          onResetNorth={onResetNorth}
          hasSelectedCoords={Boolean(selectedCoords)}
          onRecenter={onRecenterMap}
          onClose={onCloseBasemapPicker}
        />

        {/* 6. MOBILE ACCOUNT & CLOUD SYNC DRAWER */}
        <PhoneAuthSheet
          open={authSheetOpen}
          onClose={() => setAuthSheetOpen(false)}
          user={user}
          authBusy={authBusy}
          authError={authError}
          onSignIn={signInWithGoogle}
          onSignOut={signOutUser}
          onClearError={clearAuthError}
          savedCount={savedAnalyses.length}
          watchedCount={watchedZones.length}
          chatCount={chatSessions.length}
          isEco={isEco}
          isOffline={isOffline}
          networkSummary={networkSummary}
          onToggleEco={onToggleEco || (() => {})}
        />
      </MotionConfig>
    );
  }
);
