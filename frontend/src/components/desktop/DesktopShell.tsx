import React from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Activity,
  Crosshair,
  Database,
  FolderOpen,
  Loader2,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Satellite,
  Search,
  UploadCloud,
  X,
} from 'lucide';
import { AnalysisResponse, BasemapId, StudioTab } from '../../types';

interface Props {
  gmpQuotaExceeded: boolean;
  basemap: BasemapId;
  dockOpen: boolean;
  onToggleDock: () => void;
  onOpenCatalogDock: () => void;
  activeTab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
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
  onPickFallbackFolder: () => void;
  onReset: () => void;
  showWelcomeCard: boolean;
  onDismissWelcomeCard: () => void;
  headerMorphIcon: any;
  studioContent: React.ReactNode;
}

const STUDIO_TABS: Array<{ id: StudioTab; label: string; icon: any }> = [
  { id: 'telemetry', label: 'Hydrique', icon: Activity },
  { id: 'satellite', label: 'Satellite', icon: Satellite },
  { id: 'catalog', label: 'Catalogue', icon: Database },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare },
];

/**
 * Independent Desktop PC UI Shell (>= 1180px workstation).
 * Features top spatial command bar, wide omni-search, and floating right w-phi-dock Studio panel.
 */
export const DesktopShell: React.FC<Props> = React.memo(
  ({
    gmpQuotaExceeded,
    basemap,
    dockOpen,
    onToggleDock,
    onOpenCatalogDock,
    activeTab,
    onChangeTab,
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
    onPickFallbackFolder,
    onReset,
    showWelcomeCard,
    onDismissWelcomeCard,
    headerMorphIcon,
    studioContent,
  }) => {
    return (
      <>
        {/* 1. DESKTOP WORKSTATION TOP COMMAND BAR */}
        <header
          role="banner"
          className={`fixed inset-x-3 z-30 pointer-events-none flex items-start justify-between gap-2.5 ${
            gmpQuotaExceeded ? 'top-12' : 'top-3'
          }`}
        >
          {/* Brand Badge */}
          <div className="spatial-panel h-11 px-3 rounded-2xl flex items-center gap-2.5 shrink-0 pointer-events-auto">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-sky-400 to-emerald-400 flex items-center justify-center text-slate-950 shadow-md shadow-sky-500/20 shrink-0">
              <MorphIcon icon={headerMorphIcon} size={15} strokeWidth={2.5} reducedMotion="user" />
            </div>
            <div className="leading-tight">
              <h1 className="text-xs font-extrabold tracking-tight text-white whitespace-nowrap">
                AQUA-PULSE
              </h1>
              <p className="text-[9.5px] font-mono text-slate-400 whitespace-nowrap">
                Sentinel-2 · NASA · GEE
              </p>
            </div>
          </div>

          {/* Omni-Search */}
          <div className="relative flex-1 max-w-2xl mr-auto min-w-0 pointer-events-auto">
            <form
              onSubmit={onSubmitSearch}
              role="search"
              aria-label="Rechercher un lieu sur Terre"
              className="spatial-panel h-11 rounded-2xl flex items-center pl-3 pr-1.5 gap-1.5 focus-within:border-sky-400/50 phi-transition"
            >
              <MorphIcon
                icon={searching || isLoading ? Loader2 : Search}
                size={15}
                className={
                  searching || isLoading
                    ? 'animate-spin text-sky-400 shrink-0'
                    : 'text-slate-400 shrink-0'
                }
                reducedMotion="user"
              />
              <input
                id="place-search-input"
                name="place_query"
                type="search"
                value={query}
                onChange={(e) => onChangeQuery(e.target.value)}
                placeholder="Rechercher un barrage, lac, région..."
                aria-label="Nom du lieu à analyser"
                className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none min-w-0"
              />
              <button
                type="button"
                onClick={onGps}
                disabled={gpsBusy || isLoading}
                title="Ma Position GPS"
                aria-label="Utiliser ma position GPS actuelle"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-emerald-400 hover:bg-emerald-400/15 phi-transition shrink-0 disabled:opacity-40"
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
                className="w-8 h-8 rounded-xl flex items-center justify-center text-sky-400 hover:bg-sky-400/15 phi-transition shrink-0 disabled:opacity-40"
              >
                <MorphIcon
                  icon={isNativeFsSupported ? FolderOpen : UploadCloud}
                  size={15}
                  reducedMotion="user"
                />
              </button>
              {isNativeFsSupported && (
                <button
                  type="button"
                  onClick={onPickFallbackFolder}
                  disabled={isLoading}
                  title="Import dossier secours (webkitdirectory)"
                  aria-label="Importer un dossier local de secours"
                  className="flex w-8 h-8 rounded-xl items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 phi-transition shrink-0"
                >
                  <MorphIcon icon={UploadCloud} size={14} reducedMotion="user" />
                </button>
              )}
            </form>
            {searchDropdowns}
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-2 pointer-events-auto shrink-0">
            {authButton}

            {selectedCoords && (
              <button
                type="button"
                onClick={onReset}
                aria-label="Réinitialiser et revenir à l'état vide"
                className="spatial-panel h-11 px-3 rounded-2xl text-xs font-medium text-slate-300 hover:text-white hover:border-white/20 inline-flex items-center gap-1.5 phi-transition"
              >
                <MorphIcon icon={RotateCcw} size={14} reducedMotion="user" />
                <span>Reset</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleDock}
              aria-expanded={dockOpen}
              aria-label={dockOpen ? 'Masquer le panneau Studio' : 'Ouvrir le panneau Studio'}
              className={`spatial-panel h-11 px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-2 phi-transition ${
                dockOpen
                  ? 'border-sky-400/40 text-sky-200'
                  : 'text-white hover:border-sky-400/40'
              }`}
            >
              <MorphIcon
                icon={dockOpen ? PanelRightClose : PanelRightOpen}
                size={15}
                reducedMotion="user"
              />
              <span>Studio</span>
              {analysis && (
                <span className="px-1.5 py-0.5 rounded-md bg-emerald-400/20 text-emerald-300 font-mono text-[10px] tabular-nums">
                  {analysis.risk.score}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* 2. DISMISSIBLE EMPTY-STATE CARD */}
        {showWelcomeCard && !dockOpen && (
          <div
            className={`fixed left-3 z-20 spatial-panel phi-panel-transition phi-enter-up rounded-2xl p-4 max-w-[336px] space-y-phi-3 ${
              basemap === 'google' ? 'bottom-[84px]' : 'bottom-16'
            }`}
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
                title="Fermer"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 phi-transition shrink-0 -mr-1 -mt-1"
              >
                <MorphIcon icon={X} size={14} reducedMotion="user" />
              </button>
            </div>
            <p className="text-[12px] text-slate-300 leading-relaxed">
              Cliquez n'importe quel point du globe pour lancer NASA POWER, WeatherNext et les indices Sentinel-2 en direct.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onGps}
                disabled={gpsBusy}
                className="flex-1 h-10 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 phi-transition"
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
                onClick={onOpenCatalogDock}
                className="flex-1 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 font-medium text-xs inline-flex items-center justify-center gap-1.5 phi-transition"
              >
                <MorphIcon icon={Database} size={14} className="text-sky-400" reducedMotion="user" />
                <span>280+ Indices</span>
              </button>
            </div>
          </div>
        )}

        {/* 3. FLOATING RIGHT STUDIO DOCK (smooth --motion-phi-curve glide) */}
        <aside
          aria-label="Panneau Studio AQUA-PULSE"
          aria-hidden={!dockOpen}
          data-dock-open={dockOpen ? 'true' : 'false'}
          className={`fixed z-30 spatial-panel phi-panel-transition rounded-2xl flex flex-col overflow-hidden top-[68px] right-3 w-phi-dock xl:w-[412px] ${
            basemap === 'google' ? 'bottom-7' : 'bottom-3'
          } ${
            dockOpen
              ? 'translate-x-0 opacity-100 pointer-events-auto visible'
              : 'translate-x-[calc(100%+20px)] opacity-0 pointer-events-none invisible'
          }`}
        >
          <nav
            aria-label="Sections du Studio"
            className="p-phi-2 border-b border-white/[0.07] shrink-0"
          >
            <div className="grid grid-cols-4 gap-phi-1 p-1 rounded-xl bg-[#050811]/90 border border-white/[0.06]">
              {STUDIO_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    tabIndex={dockOpen ? 0 : -1}
                    onClick={() => onChangeTab(tab.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`h-9 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-semibold phi-transition min-w-0 px-0.5 ${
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

          {isLoading && (
            <div
              role="status"
              aria-live="polite"
              className="mx-phi-3 mt-phi-3 px-phi-3 py-phi-2 rounded-xl bg-sky-500/10 border border-sky-400/30 flex items-center gap-phi-2 text-phi-caption shrink-0"
            >
              <MorphIcon
                icon={Loader2}
                size={15}
                className="text-sky-400 animate-spin shrink-0"
                reducedMotion="user"
              />
              <div className="min-w-0">
                <p className="font-semibold text-sky-200 truncate">
                  Analyse satellitaire en cours...
                </p>
                <p className="text-phi-micro text-sky-300/75 truncate">
                  NASA POWER (30j) · WeatherNext (7j) · GIBS
                </p>
              </div>
            </div>
          )}

          <main
            role="main"
            className="flex-1 overflow-y-auto overflow-x-hidden scroller p-phi-3 space-y-phi-3 safe-pb"
          >
            {dockOpen ? studioContent : null}
          </main>
        </aside>
      </>
    );
  }
);
