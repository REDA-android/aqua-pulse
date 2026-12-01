import React, { useEffect, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Activity,
  ChevronLeft,
  ChevronUp,
  Crosshair,
  Database,
  FolderOpen,
  Loader2,
  Map,
  Maximize2,
  Minimize2,
  MessageSquare,
  RotateCcw,
  Satellite,
  UploadCloud,
  X,
} from 'lucide';
import { AnalysisResponse, BasemapId, StudioTab } from '../../types';
import { computeGoldenSheetMetrics, SheetDetent } from '../../utils/viewportLayout';
import { PhoneBasemapSheet } from './PhoneBasemapSheet';

interface Props {
  viewportHeight: number;
  gmpQuotaExceeded: boolean;
  basemap: BasemapId;
  onChangeBasemap: (id: BasemapId) => void;
  basemapPickerOpen: boolean;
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
  showWelcomeCard: boolean;
  onDismissWelcomeCard: () => void;
  headerMorphIcon: any;
  studioContent: React.ReactNode;
  assistantScreen: React.ReactNode;
}

const TAB_TITLES: Record<StudioTab, string> = {
  telemetry: 'Hydrique',
  satellite: 'Satellite',
  catalog: 'Catalogue',
  assistant: 'Assistant IA',
};

/**
 * Completely Independent Phone UI Shell (decoupled from Tablet & PC Desktop).
 * - Full-bleed Map screen with unobstructed Leaflet/Google attribution & native bottom basemap sheet
 * - Dedicated full-height mobile screens for Hydrique, Satellite, Catalogue & Assistant
 *   with an instant Golden Ratio (61.8%) split-map peek toggle in the mobile App Bar
 * - Native .mobile-scroller everywhere (ZERO desktop scrollbars, ZERO double scrollbars)
 */
export const PhoneShell: React.FC<Props> = React.memo(
  ({
    viewportHeight,
    gmpQuotaExceeded,
    basemap,
    onChangeBasemap,
    basemapPickerOpen,
    onCloseBasemapPicker,
    activeTab,
    sheetDetent,
    onSelectMap,
    onSelectStudioTab,
    onChangeDetent,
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
    showWelcomeCard,
    onDismissWelcomeCard,
    headerMorphIcon,
    studioContent,
    assistantScreen,
  }) => {
    // Allow user to switch Phone screens between Full-Screen (100%) and Golden Split (61.8% map peek)
    // Assistant defaults to Full-Screen so chat + keyboard have full breathing room.
    const [fullScreenMode, setFullScreenMode] = useState(true);

    useEffect(() => {
      if (activeTab === 'assistant') {
        setFullScreenMode(true);
      }
    }, [activeTab]);

    const isMapView = sheetDetent === 'compact';
    const goldenMetrics = computeGoldenSheetMetrics(viewportHeight, 'major');
    const panelHeightPx = fullScreenMode ? goldenMetrics.usableHeight : goldenMetrics.majorHeightPx;

    const locationTitle =
      analysis?.location.name ||
      selectedCoords?.name ||
      (selectedCoords
        ? `${selectedCoords.lat.toFixed(3)}, ${selectedCoords.lon.toFixed(3)}`
        : TAB_TITLES[activeTab]);

    const navItems: Array<{
      id: 'map' | StudioTab;
      label: string;
      icon: any;
      active: boolean;
      onClick: () => void;
      badge?: string;
    }> = [
      {
        id: 'map',
        label: 'Carte',
        icon: Map,
        active: isMapView,
        onClick: onSelectMap,
      },
      {
        id: 'telemetry',
        label: 'Hydrique',
        icon: Activity,
        active: !isMapView && activeTab === 'telemetry',
        onClick: () => onSelectStudioTab('telemetry'),
        badge: analysis ? String(Math.round(analysis.risk.score)) : undefined,
      },
      {
        id: 'satellite',
        label: 'Satellite',
        icon: Satellite,
        active: !isMapView && activeTab === 'satellite',
        onClick: () => onSelectStudioTab('satellite'),
      },
      {
        id: 'catalog',
        label: 'Catalogue',
        icon: Database,
        active: !isMapView && activeTab === 'catalog',
        onClick: () => onSelectStudioTab('catalog'),
      },
      {
        id: 'assistant',
        label: 'Assistant',
        icon: MessageSquare,
        active: !isMapView && activeTab === 'assistant',
        onClick: () => onSelectStudioTab('assistant'),
      },
    ];

    return (
      <>
        {/* 1. COMPACT MOBILE MAP SEARCH BAR (Visible on Map View or Golden Split Peek) */}
        {(isMapView || !fullScreenMode) && (
          <header
            role="banner"
            className={`fixed left-2.5 right-2.5 z-30 pointer-events-none flex items-center gap-phi-2 ${
              gmpQuotaExceeded ? 'top-12' : 'top-2.5'
            }`}
          >
            <div className="relative flex-1 min-w-0 pointer-events-auto">
              <form
                onSubmit={onSubmitSearch}
                role="search"
                aria-label="Rechercher un lieu sur Terre"
                className="spatial-panel h-11 rounded-2xl flex items-center pl-2 pr-1.5 gap-1.5 focus-within:border-sky-400/50 phi-transition"
              >
                <div
                  className="w-7 h-7 rounded-xl bg-gradient-to-br from-sky-400 to-emerald-400 flex items-center justify-center text-slate-950 shadow-sm shrink-0"
                  title="AQUA-PULSE"
                >
                  <MorphIcon
                    icon={searching || isLoading ? Loader2 : headerMorphIcon}
                    size={14}
                    strokeWidth={2.5}
                    className={searching || isLoading ? 'animate-spin' : ''}
                    reducedMotion="user"
                  />
                </div>
                <input
                  id="place-search-input"
                  name="place_query"
                  type="search"
                  value={query}
                  onChange={(e) => onChangeQuery(e.target.value)}
                  placeholder="Rechercher un lieu..."
                  aria-label="Nom du lieu à analyser"
                  className="w-full bg-transparent text-[13px] text-white placeholder-slate-400 focus:outline-none min-w-0"
                />
                <button
                  type="button"
                  onClick={onGps}
                  disabled={gpsBusy || isLoading}
                  title="Ma Position GPS"
                  aria-label="Utiliser ma position GPS actuelle"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-emerald-400 active:bg-emerald-400/15 shrink-0 disabled:opacity-40"
                >
                  <MorphIcon
                    icon={gpsBusy ? Loader2 : Crosshair}
                    size={15}
                    className={gpsBusy ? 'animate-spin' : ''}
                    reducedMotion="user"
                  />
                </button>
                <button
                  type="button"
                  onClick={onPickFolder}
                  disabled={isLoading}
                  title="Charger un dossier local GeoJSON"
                  aria-label="Charger un dossier local GeoJSON"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-sky-400 active:bg-sky-400/15 shrink-0 disabled:opacity-40"
                >
                  <MorphIcon
                    icon={isNativeFsSupported ? FolderOpen : UploadCloud}
                    size={15}
                    reducedMotion="user"
                  />
                </button>
              </form>
              {searchDropdowns}
            </div>

            <div className="flex items-center pointer-events-auto shrink-0">{authButton}</div>
          </header>
        )}

        {/* 2. DISMISSIBLE EMPTY-STATE WELCOME CARD (Map View Only — Clean clearance above HUD) */}
        {isMapView && showWelcomeCard && (
          <div
            style={{
              bottom:
                basemap === 'google'
                  ? 'calc(154px + env(safe-area-inset-bottom))'
                  : 'calc(146px + env(safe-area-inset-bottom))',
            }}
            className="fixed inset-x-2.5 z-20 spatial-panel phi-panel-transition phi-enter-up rounded-2xl p-phi-3 space-y-phi-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-sky-400/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                  <MorphIcon icon={Satellite} size={16} reducedMotion="user" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-xs font-bold text-white truncate">
                    Prêt pour l'analyse satellitaire
                  </h2>
                  <p className="text-[11px] text-slate-400">État vide · Zéro donnée fictive</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onDismissWelcomeCard}
                aria-label="Fermer le message d'accueil"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 active:text-white active:bg-white/10 shrink-0 -mr-1 -mt-1"
              >
                <MorphIcon icon={X} size={14} reducedMotion="user" />
              </button>
            </div>
            <p className="text-[12px] text-slate-300 leading-relaxed">
              Touchez un point sur la carte pour lancer NASA POWER, WeatherNext et Sentinel-2 en direct.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onGps}
                disabled={gpsBusy}
                className="flex-1 h-10 rounded-xl bg-sky-400 active:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
              >
                <MorphIcon
                  icon={gpsBusy ? Loader2 : Crosshair}
                  size={14}
                  className={gpsBusy ? 'animate-spin' : ''}
                  reducedMotion="user"
                />
                <span>Ma Position</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectStudioTab('catalog')}
                className="flex-1 h-10 rounded-xl bg-white/[0.06] active:bg-white/[0.12] border border-white/10 text-slate-200 font-medium text-xs inline-flex items-center justify-center gap-1.5"
              >
                <MorphIcon icon={Database} size={14} className="text-sky-400" reducedMotion="user" />
                <span>280+ Indices</span>
              </button>
            </div>
          </div>
        )}

        {/* 3. MAP VIEW ZONE SUMMARY BANNER (Positioned cleanly ABOVE Leaflet/Google attribution!) */}
        {isMapView && selectedCoords && (
          <div
            style={{
              bottom: 'calc(88px + env(safe-area-inset-bottom))',
            }}
            className="fixed inset-x-2.5 z-30 flex items-center gap-phi-2 spatial-panel rounded-2xl px-phi-3 py-2 shadow-2xl phi-enter-up"
          >
            <button
              type="button"
              onClick={() => onChangeDetent('major')}
              aria-label="Ouvrir l'analyse hydrique complète"
              className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
            >
              <span className="w-8 h-8 rounded-xl bg-sky-400/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                <MorphIcon icon={ChevronUp} size={16} reducedMotion="user" />
              </span>
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold text-white truncate">{locationTitle}</div>
                <div className="text-[11px] text-slate-400 truncate">
                  {isLoading
                    ? 'Analyse satellitaire en cours...'
                    : analysis
                    ? `Score ${analysis.risk.score}/100 · ${analysis.risk.label}`
                    : 'Toucher pour ouvrir le Studio'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onReset}
              aria-label="Réinitialiser la zone"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 active:text-white active:bg-white/10 shrink-0"
            >
              <MorphIcon icon={RotateCcw} size={15} reducedMotion="user" />
            </button>
          </div>
        )}

        {/* 4. INDEPENDENT NATIVE MOBILE FULL-SCREEN / GOLDEN-SPLIT STUDIO VIEW */}
        <section
          aria-label={`Écran mobile ${TAB_TITLES[activeTab]}`}
          aria-hidden={isMapView}
          data-phone-view={isMapView ? 'map' : activeTab}
          data-phone-layout={fullScreenMode ? 'fullscreen' : 'golden-61'}
          style={{
            height: `${panelHeightPx}px`,
            bottom: 'calc(60px + env(safe-area-inset-bottom))',
          }}
          className={`fixed inset-x-0 z-30 flex flex-col overflow-hidden bg-[#050811] border-t border-white/[0.1] phi-sheet-transition ${
            fullScreenMode ? 'rounded-none' : 'rounded-t-[22px] shadow-[0_-16px_48px_rgba(0,0,0,0.82)]'
          } ${
            isMapView
              ? 'translate-y-full opacity-0 pointer-events-none invisible'
              : 'translate-y-0 opacity-100 pointer-events-auto visible'
          }`}
        >
          {/* Native Mobile App Bar (52px) */}
          <div className="h-[52px] px-phi-2 border-b border-white/[0.08] bg-[#070b15] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={onSelectMap}
                aria-label="Retour à la carte"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-300 active:bg-white/10 shrink-0"
              >
                <MorphIcon icon={ChevronLeft} size={19} reducedMotion="user" />
              </button>
              <div className="min-w-0">
                <h2 className="text-[13.5px] font-bold text-white truncate leading-tight">
                  {TAB_TITLES[activeTab]}
                </h2>
                <p className="text-[10.5px] text-slate-400 truncate leading-tight mt-0.5">
                  {selectedCoords ? locationTitle : 'Aucune zone sélectionnée'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {/* Toggle between Full-Screen (100%) and Golden Ratio Split (61.8% with live Map) */}
              <button
                type="button"
                onClick={() => setFullScreenMode((f) => !f)}
                aria-label={
                  fullScreenMode
                    ? 'Afficher la carte en partage 61.8%'
                    : 'Passer en mode plein écran mobile'
                }
                title={fullScreenMode ? 'Aperçu Carte (61.8%)' : 'Plein écran'}
                className="h-8 px-2.5 rounded-xl bg-white/[0.06] active:bg-white/[0.12] text-[11px] font-semibold text-sky-300 inline-flex items-center gap-1.5 phi-transition"
              >
                <MorphIcon
                  icon={fullScreenMode ? Minimize2 : Maximize2}
                  size={12}
                  reducedMotion="user"
                />
                <span className="font-mono tabular-nums">
                  {fullScreenMode ? '61.8%' : '100%'}
                </span>
              </button>

              {selectedCoords && (
                <button
                  type="button"
                  onClick={onReset}
                  aria-label="Réinitialiser la zone"
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 active:text-white active:bg-white/10"
                >
                  <MorphIcon icon={RotateCcw} size={14} reducedMotion="user" />
                </button>
              )}
            </div>
          </div>

          {/* Non-blocking Satellite Analysis Loading Bar */}
          {isLoading && (
            <div
              role="status"
              aria-live="polite"
              className="mx-phi-3 mt-phi-2 px-phi-3 py-2 rounded-xl bg-sky-500/12 border border-sky-400/30 flex items-center gap-2 text-xs shrink-0"
            >
              <MorphIcon
                icon={Loader2}
                size={14}
                className="text-sky-400 animate-spin shrink-0"
                reducedMotion="user"
              />
              <span className="font-semibold text-sky-200 truncate">
                Analyse satellitaire en cours...
              </span>
            </div>
          )}

          {isMapView ? null : activeTab === 'assistant' ? (
            <div className="flex-1 min-h-0 overflow-hidden">{assistantScreen}</div>
          ) : (
            <main
              role="main"
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden mobile-scroller p-phi-3 pb-6 space-y-phi-3"
            >
              {studioContent}
            </main>
          )}
        </section>

        {/* 5. NATIVE 5-TAB PHONE BOTTOM NAVIGATION BAR (60px + safe-area) */}
        <nav
          aria-label="Navigation principale téléphone"
          className="fixed inset-x-0 bottom-0 z-40 bg-[#070b15]/96 backdrop-blur-xl border-t border-white/[0.08] safe-bottom-nav"
        >
          <div className="grid grid-cols-5 h-phi-nav items-center px-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                aria-current={item.active ? 'page' : undefined}
                className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl phi-transition px-1 ${
                  item.active ? 'text-sky-300' : 'text-slate-400 active:text-slate-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-0.5 w-6 h-[2px] rounded-full bg-sky-400 phi-transition ${
                    item.active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'
                  }`}
                />
                <span className="relative inline-flex items-center justify-center">
                  <MorphIcon
                    icon={item.icon}
                    size={19}
                    strokeWidth={item.active ? 2.3 : 1.8}
                    reducedMotion="user"
                  />
                  {item.badge && (
                    <span className="absolute -top-1.5 -right-3.5 text-[9px] font-mono font-bold tabular-nums text-emerald-300">
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-semibold tracking-tight leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </nav>

        {/* 6. NATIVE MOBILE BASEMAP ACTION SHEET MODAL (Zero overlap with Legend or Welcome card) */}
        <PhoneBasemapSheet
          open={basemapPickerOpen}
          basemap={basemap}
          onSelect={onChangeBasemap}
          onClose={onCloseBasemapPicker}
        />
      </>
    );
  }
);
