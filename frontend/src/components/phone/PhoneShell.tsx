import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Button, Glass, Spinner, TabBar } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronLeft,
  Crosshair,
  Database,
  FolderOpen,
  Layers,
  Loader2,
  Map,
  MessageSquare,
  Pentagon,
  RotateCcw,
  Satellite,
  Search,
  Square,
  Trash2,
  Upload,
  UploadCloud,
} from 'lucide';
import { AnalysisResponse, AoiDrawMode, AoiPolygon, BasemapId, StudioTab } from '../../types';
import { SheetDetent } from '../../utils/viewportLayout';
import { PHONE_BAR_SPRING, PhoneBarVisualMode } from '../../utils/mobileNavBehavior';
import { usePhoneBarInteraction } from '../../hooks/usePhoneBarInteraction';
import { APP_BRAND } from '../../config/brand';
import { LiquidGlassSurface } from '../LiquidGlassSurface';
import { PhoneBasemapSheet } from './PhoneBasemapSheet';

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
}

const TAB_TITLES: Record<StudioTab, string> = {
  telemetry: 'Analyse terrain',
  satellite: 'Couches satellite',
  monitoring: 'Veille & AOI',
  catalog: 'Catalogue d’indices',
  lab: 'Labo Science',
  assistant: 'Assistant IA',
};

function scoreBadgeTone(level?: AnalysisResponse['risk']['level']): string {
  if (level === 'CRITICAL') return 'bg-rose-500/20 text-rose-200 border-rose-400/40';
  if (level === 'HIGH') return 'bg-amber-500/20 text-amber-200 border-amber-400/40';
  if (level === 'MODERATE') return 'bg-yellow-500/20 text-yellow-100 border-yellow-400/40';
  return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40';
}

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
    searchDropdowns,
    authButton,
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
  }) => {
    const [mapSheetExpanded, setMapSheetExpanded] = useState(false);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const geoJsonInputRef = useRef<HTMLInputElement>(null);

    const isMapView = sheetDetent === 'compact';

    const {
      barMode,
      navMetrics,
      barMotionTarget,
      fabMotionTarget,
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
      mapSheetExpanded,
      aoiDrawModeActive: aoiDrawMode !== 'none',
      isMapInteracting,
      onBarModeChange,
    });

    // Auto-collapse the map bottom sheet when user begins drawing an AOI polygon/rectangle
    useEffect(() => {
      if (aoiDrawMode !== 'none') {
        setMapSheetExpanded(false);
      }
    }, [aoiDrawMode]);

    // Collapse the map bottom sheet when leaving map view
    useEffect(() => {
      if (!isMapView) {
        setMapSheetExpanded(false);
      }
    }, [isMapView]);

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
        setMapSheetExpanded(false);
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
          label: 'Carte',
          icon: <MorphIcon icon={Map} size={16} strokeWidth={2} reducedMotion="user" />,
        },
        {
          value: 'telemetry',
          label: 'Analyse',
          icon: <MorphIcon icon={Activity} size={16} strokeWidth={2} reducedMotion="user" />,
        },
        {
          value: 'satellite',
          label: 'Sat',
          icon: <MorphIcon icon={Satellite} size={16} strokeWidth={2} reducedMotion="user" />,
        },
        {
          value: 'catalog',
          label: 'Index',
          icon: <MorphIcon icon={Database} size={16} strokeWidth={2} reducedMotion="user" />,
        },
        {
          value: 'assistant',
          label: 'IA',
          icon: <MorphIcon icon={MessageSquare} size={16} strokeWidth={2} reducedMotion="user" />,
        },
      ],
      []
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

        {/* 1. VUE CARTE — UNIFIED LIQUID GLASS TOP EDGE (Brand Capsule + Grouped Action Dock) */}
        {isMapView && !voiceFullscreenActive && !splashActive && (
          <header
            role="banner"
            className={`fixed left-3 right-3 z-30 pointer-events-none flex items-center justify-between gap-2 ${
              gmpQuotaExceeded ? 'top-12' : 'top-3'
            }`}
          >
            {/* Left Brand Capsule: Unified Glisse Liquid Glass matching bottom TabBar */}
            <Glass className="aq-phone-top-brand pointer-events-auto h-11 px-3.5 rounded-full inline-flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full shrink-0 transition-colors duration-300 ${
                  isLoading
                    ? 'bg-sky-400 animate-pulse shadow-[0_0_8px_rgba(56,189,248,0.9)]'
                    : analysis
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                    : 'bg-sky-400/90 shadow-[0_0_6px_rgba(56,189,248,0.55)]'
                }`}
              />
              <span className="text-[11.5px] font-extrabold tracking-[0.04em] text-white/95 whitespace-nowrap truncate drop-shadow-[0_1px_2px_rgba(2,6,18,0.5)]">
                {APP_BRAND.name}
              </span>
            </Glass>

            {/* Right Grouped Control Dock: Calques & 3D + Éco + Auth on one continuous Liquid Glass pill */}
            <Glass className="aq-phone-top-dock pointer-events-auto h-11 p-1 rounded-full inline-flex items-center gap-0.5 shrink-0">
              <Button
                type="button"
                variant={viewMode === '3d' ? 'filled' : 'glass'}
                tint={viewMode === '3d' ? '#0284c7' : undefined}
                size="lg"
                onClick={onOpenBasemapPicker}
                aria-haspopup="dialog"
                aria-expanded={basemapPickerOpen}
                aria-label="Ouvrir Calques et 3D"
                data-testid="phone-layers-3d-btn"
                icon={
                  <MorphIcon
                    icon={Layers}
                    size={15}
                    className={viewMode === '3d' ? 'text-white' : 'text-sky-400'}
                    reducedMotion="user"
                  />
                }
                className="aq-glisse-btn shrink-0"
              >
                {viewMode === '3d' ? '3D' : undefined}
              </Button>

              {ecoButton}
              {authButton}
            </Glass>
          </header>
        )}

        {/* 2. VUE CARTE — LIQUID GLASS CIRCULAR ACTION FAB (Explorer une zone / AOI / GPS) */}
        {isMapView && !voiceFullscreenActive && !splashActive && aoiDrawMode === 'none' && !mapSheetExpanded && (
          <motion.div
            initial={false}
            animate={fabMotionTarget}
            transition={{
              scale: PHONE_BAR_SPRING,
              y: PHONE_BAR_SPRING,
              opacity: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
            }}
            style={{
              bottom: `calc(${navMetrics.overlayBottomPx}px + env(safe-area-inset-bottom))`,
              transformOrigin: '100% 100%',
            }}
            className="fixed right-3 z-30 pointer-events-auto will-change-transform"
          >
            <Button
              type="button"
              variant="glass"
              size="lg"
              onClick={() => setMapSheetExpanded(true)}
              aria-haspopup="dialog"
              aria-expanded={false}
              aria-label="Rechercher un lieu, outils AOI et résumé de la zone"
              data-testid="phone-map-action-btn"
              style={{
                width: `${navMetrics.fabSizePx}px`,
                height: `${navMetrics.fabSizePx}px`,
                padding: 0,
                borderRadius: '9999px',
              }}
              icon={
                <MorphIcon
                  icon={isLoading ? Loader2 : Search}
                  size={18}
                  className={isLoading ? 'animate-spin text-sky-400' : 'text-sky-400'}
                  reducedMotion="user"
                />
              }
              className="aq-glisse-btn !p-0 !rounded-full aspect-square shrink-0"
            />
          </motion.div>
        )}

        {isMapView && !voiceFullscreenActive && !splashActive && aoiDrawMode === 'none' && mapSheetExpanded && (
          <>
            <button
              type="button"
              aria-label="Fermer le panneau d'actions de la carte"
              onClick={() => setMapSheetExpanded(false)}
              className="fixed inset-0 z-20 bg-black/30 backdrop-blur-[2px]"
            />
            <LiquidGlassSurface
              cornerRadius={24}
              bezelWidth={20}
              tone="elevated"
              overflowVisible
              role="region"
              aria-label="Actions rapides et résumé de la carte"
              data-testid="phone-map-bottom-sheet"
              data-expanded="true"
              style={{
                bottom: `calc(${navMetrics.overlayBottomPx}px + env(safe-area-inset-bottom))`,
              }}
              className="fixed inset-x-2.5 z-30 shadow-[0_-12px_36px_rgba(0,0,0,0.72)] phi-enter-up"
            >
              {/* Compact Sheet Header */}
              <div className="px-3 pt-1.5 pb-2">
                <button
                  type="button"
                  onClick={() => setMapSheetExpanded(false)}
                  aria-label="Replier la feuille de la carte"
                  className="w-full flex flex-col items-center pb-1.5 focus:outline-none"
                >
                  <span className="w-9 h-1 rounded-full bg-white/25" aria-hidden="true" />
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <div className="flex-1 min-w-0 flex items-center gap-2.5 min-h-[40px]">
                    {analysis ? (
                      <span
                        className={`h-9 min-w-[44px] px-2 rounded-xl border font-mono text-xs font-bold tabular-nums inline-flex items-center justify-center shrink-0 ${scoreBadgeTone(
                          analysis.risk.level
                        )}`}
                      >
                        {Math.round(analysis.risk.score)}
                      </span>
                    ) : (
                      <span className="w-9 h-9 rounded-xl bg-sky-400/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                        <MorphIcon
                          icon={isLoading ? Loader2 : Search}
                          size={16}
                          className={isLoading ? 'animate-spin' : ''}
                          reducedMotion="user"
                        />
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold text-white truncate leading-tight">
                        {locationTitle || 'Explorer une zone'}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {isLoading
                          ? 'Analyse satellitaire en cours...'
                          : analysis
                          ? `${analysis.risk.label} · ${analysis.risk.score}/100`
                          : 'Recherche, outils AOI et position GPS'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMapSheetExpanded(false)}
                    aria-label="Fermer"
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] border border-white/10 text-sky-300 active:bg-white/15 flex items-center justify-center shrink-0"
                  >
                    <MorphIcon icon={ChevronDown} size={17} reducedMotion="user" />
                  </button>
                </div>
              </div>

              {/* Body: Search + AOI Tools + Score/Summary Actions */}
              <div className="px-3 pb-3 pt-2 border-t border-white/[0.08] space-y-3">
                {/* Inline Search Bar + GPS + Folder */}
                <div className="relative">
                  <form
                    onSubmit={(e) => {
                      onSubmitSearch(e);
                    }}
                    role="search"
                    aria-label="Rechercher un lieu sur Terre"
                    className="h-11 rounded-xl bg-[#050811] border border-white/15 focus-within:border-sky-400/50 focus-within:ring-1 focus-within:ring-sky-400/25 flex items-center pl-3 pr-1 gap-1.5 phi-transition"
                  >
                    <MorphIcon
                      icon={searching ? Loader2 : Search}
                      size={15}
                      className={`text-slate-400 shrink-0 ${searching ? 'animate-spin' : ''}`}
                      reducedMotion="user"
                    />
                    <input
                      ref={searchInputRef}
                      id="place-search-input"
                      name="place_query"
                      type="search"
                      value={query}
                      onChange={(e) => onChangeQuery(e.target.value)}
                      placeholder="Ville, bassin, barrage, coordonnées..."
                      aria-label="Nom du lieu à analyser"
                      className="w-full bg-transparent text-[13px] text-white placeholder-slate-400 focus:outline-none min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onGps();
                        setMapSheetExpanded(false);
                      }}
                      disabled={gpsBusy || isLoading}
                      aria-label="Utiliser ma position GPS actuelle"
                      className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-emerald-400 active:bg-emerald-400/15 shrink-0 disabled:opacity-40"
                    >
                      <MorphIcon
                        icon={gpsBusy ? Loader2 : Crosshair}
                        size={16}
                        className={gpsBusy ? 'animate-spin' : ''}
                        reducedMotion="user"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={onPickFolder}
                      disabled={isLoading}
                      aria-label="Charger un dossier local GeoJSON"
                      className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-sky-400 active:bg-sky-400/15 shrink-0 disabled:opacity-40"
                    >
                      <MorphIcon
                        icon={isNativeFsSupported ? FolderOpen : UploadCloud}
                        size={16}
                        reducedMotion="user"
                      />
                    </button>
                  </form>
                  {searchDropdowns}
                </div>

                {/* AOI / Zone Tools */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-300">Zone d’étude (AOI)</span>
                    {activeAoi && (
                      <span className="font-mono text-emerald-300 tabular-nums">
                        {activeAoi.areaKm2 >= 1
                          ? `${activeAoi.areaKm2.toFixed(2)} km²`
                          : `${activeAoi.areaHa.toFixed(1)} ha`}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (viewMode === '3d') onChangeViewMode('2d');
                        onChangeAoiDrawMode('polygon');
                        setMapSheetExpanded(false);
                      }}
                      className="min-h-[44px] px-2 rounded-xl bg-white/[0.04] border border-white/[0.09] active:bg-sky-500/20 text-[11.5px] font-medium text-slate-200 flex items-center justify-center gap-1.5"
                    >
                      <MorphIcon icon={Pentagon} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
                      <span className="truncate">Polygone</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (viewMode === '3d') onChangeViewMode('2d');
                        onChangeAoiDrawMode('rectangle');
                        setMapSheetExpanded(false);
                      }}
                      className="min-h-[44px] px-2 rounded-xl bg-white/[0.04] border border-white/[0.09] active:bg-sky-500/20 text-[11.5px] font-medium text-slate-200 flex items-center justify-center gap-1.5"
                    >
                      <MorphIcon icon={Square} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
                      <span className="truncate">Rectangle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => geoJsonInputRef.current?.click()}
                      className="min-h-[44px] px-2 rounded-xl bg-white/[0.04] border border-white/[0.09] active:bg-sky-500/20 text-[11.5px] font-medium text-slate-200 flex items-center justify-center gap-1.5"
                    >
                      <MorphIcon icon={Upload} size={14} className="text-emerald-400 shrink-0" reducedMotion="user" />
                      <span className="truncate">GeoJSON</span>
                    </button>
                  </div>

                  {activeAoi && (
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setMapSheetExpanded(false);
                          onOpenAoiPanel();
                        }}
                        className="flex-1 min-h-[44px] px-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <MorphIcon icon={BarChart3} size={14} reducedMotion="user" />
                        <span>Statistiques zonales AOI</span>
                      </button>
                      <button
                        type="button"
                        onClick={onClearAoi}
                        aria-label="Effacer le polygone AOI actif"
                        className="min-w-[44px] min-h-[44px] rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 flex items-center justify-center shrink-0"
                      >
                        <MorphIcon icon={Trash2} size={15} reducedMotion="user" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Active Zone Score Summary or Quick Launch Actions */}
                {analysis ? (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMapSheetExpanded(false);
                        onSelectStudioTab('telemetry');
                      }}
                      className="flex-1 min-h-[44px] px-3 rounded-xl bg-sky-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5"
                    >
                      <MorphIcon icon={Activity} size={15} strokeWidth={2.2} reducedMotion="user" />
                      <span>Ouvrir l’analyse complète</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onReset();
                        setMapSheetExpanded(false);
                      }}
                      aria-label="Réinitialiser la zone"
                      className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] border border-white/10 text-slate-300 flex items-center justify-center shrink-0"
                    >
                      <MorphIcon icon={RotateCcw} size={15} reducedMotion="user" />
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        onGps();
                        setMapSheetExpanded(false);
                      }}
                      disabled={gpsBusy || isLoading}
                      className="min-h-[44px] px-3 rounded-xl bg-sky-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <MorphIcon icon={Crosshair} size={14} strokeWidth={2.3} reducedMotion="user" />
                      <span>Ma position</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMapSheetExpanded(false);
                        onSelectStudioTab('catalog');
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-white/[0.06] border border-white/10 text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5"
                    >
                      <MorphIcon icon={Database} size={14} className="text-sky-400" reducedMotion="user" />
                      <span>Catalogue</span>
                    </button>
                  </div>
                )}
              </div>
            </LiquidGlassSurface>
          </>
        )}

        {/* 3. STUDIO FULL-HEIGHT VIEW (Analyse, Sat, Veille, Index, IA) */}
        <section
          aria-label={`Écran mobile ${TAB_TITLES[activeTab]}`}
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
          {/* Compact Hierarchical Mobile Top App Bar (48px — hidden during fullscreen Live Voice) */}
          {!voiceFullscreenActive && (
            <header className="h-[48px] px-2 border-b border-white/[0.08] bg-[#070b15] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={onSelectMap}
                  aria-label="Retour à la carte"
                  className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 active:bg-white/10 shrink-0"
                >
                  <MorphIcon icon={ChevronLeft} size={20} reducedMotion="user" />
                </button>
                <h1 className="text-[15px] font-bold text-white truncate leading-none">
                  {TAB_TITLES[activeTab]}
                </h1>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 pr-1">
                {locationTitle && activeTab === 'satellite' && (
                  <span className="max-w-[125px] px-2 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[10.5px] font-medium text-slate-300 truncate">
                    {locationTitle}
                  </span>
                )}
                {selectedCoords && activeTab === 'telemetry' && (
                  <button
                    type="button"
                    onClick={onReset}
                    aria-label="Réinitialiser la zone"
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
                Analyse satellitaire en cours...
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
                bottom: `calc(${navMetrics.barBottomOffsetPx}px + env(safe-area-inset-bottom))`,
                transformOrigin: '24px 50%',
                touchAction: isMapView ? 'pan-x' : 'manipulation',
                '--aq-tab-height': `${navMetrics.tabHeightPx}px`,
                '--aq-tab-inset': `${navMetrics.tabInsetPx}px`,
                '--aq-tab-font-size': navMetrics.isCompactPhone ? '9px' : '9.5px',
                '--aq-tab-icon-size': navMetrics.isCompactPhone ? '15px' : '16px',
              } as React.CSSProperties
            }
            className="fixed inset-x-0 z-40 px-3 overflow-visible pointer-events-none will-change-transform"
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
      </MotionConfig>
    );
  }
);
