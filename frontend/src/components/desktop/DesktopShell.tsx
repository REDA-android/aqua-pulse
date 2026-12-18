import React, { useEffect, useMemo, useRef } from 'react';
import { Button, Spinner, TabBar } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  Activity,
  BellRing,
  Crosshair,
  Database,
  FlaskConical,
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
import { APP_BRAND } from '../../config/brand';
import { useLanguage } from '../../contexts/LanguageContext';
import type { I18nKey } from '../../utils/i18n';
import { resolvePlatformShortcut } from '../../utils/appUiMotion';
import { LiquidGlassSurface } from '../LiquidGlassSurface';
import { AnimatedNumber } from '../ui/AnimatedNumber';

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
  activeAlertCount?: number;
  ecoButton?: React.ReactNode;
}

const STUDIO_TABS: Array<{ id: StudioTab; labelKey: I18nKey; icon: any }> = [
  { id: 'telemetry', labelKey: 'nav.telemetry', icon: Activity },
  { id: 'satellite', labelKey: 'nav.satellite', icon: Satellite },
  { id: 'monitoring', labelKey: 'nav.monitoring', icon: BellRing },
  { id: 'catalog', labelKey: 'nav.catalog', icon: Database },
  { id: 'lab', labelKey: 'nav.lab', icon: FlaskConical },
  { id: 'assistant', labelKey: 'nav.assistant', icon: MessageSquare },
];

/**
 * Independent Desktop PC UI Shell (>= 1180px workstation).
 * Powered by Glisse Liquid Glass: floating spatial command bar, omni-search, and right Studio dock.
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
    activeAlertCount = 0,
    ecoButton,
  }) => {
    const searchInputRef = useRef<HTMLInputElement>(null);
    const { t } = useLanguage();
    const shortcutLabel = useMemo(
      () =>
        resolvePlatformShortcut(
          typeof navigator !== 'undefined' ? navigator.platform || navigator.userAgent : undefined
        ),
      []
    );

    useEffect(() => {
      const handleGlobalKeyDown = (ev: KeyboardEvent) => {
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
          ev.preventDefault();
          const input = searchInputRef.current;
          if (input) {
            input.focus();
            input.select();
          }
        } else if (ev.key === 'Escape' && document.activeElement === searchInputRef.current) {
          if (query) {
            onChangeQuery('');
          } else {
            searchInputRef.current?.blur();
          }
        }
      };
      window.addEventListener('keydown', handleGlobalKeyDown);
      return () => window.removeEventListener('keydown', handleGlobalKeyDown);
    }, [query, onChangeQuery]);

    const tabBarItems = useMemo(
      () =>
        STUDIO_TABS.map((tab) => ({
          value: tab.id,
          label:
            tab.id === 'monitoring' && activeAlertCount > 0
              ? `${t(tab.labelKey)} (${activeAlertCount})`
              : t(tab.labelKey),
          icon: <MorphIcon icon={tab.icon} size={14} strokeWidth={2.1} spring="snappy" reducedMotion="user" />,
        })),
      [activeAlertCount, t]
    );

    return (
      <>
        {/* 1. DESKTOP WORKSTATION TOP COMMAND BAR (Glisse Liquid Glass) */}
        <header
          role="banner"
          className={`fixed inset-x-3 z-30 pointer-events-none flex items-start justify-between gap-2.5 ${
            gmpQuotaExceeded ? 'top-12' : 'top-3'
          }`}
        >
          {/* Brand Badge (Refractive Liquid Glass) */}
          <LiquidGlassSurface
            cornerRadius={22}
            bezelWidth={18}
            tone="clear"
            interactive
            className="h-11 shrink-0 pointer-events-auto"
            contentClassName="px-3.5 flex items-center gap-2.5"
          >
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-sky-400 to-emerald-400 flex items-center justify-center text-slate-950 shadow-md shadow-sky-500/20 shrink-0">
              <MorphIcon icon={headerMorphIcon} size={15} strokeWidth={2.5} spring="smooth" reducedMotion="user" />
            </div>
            <div className="leading-tight">
              <h1 className="text-xs font-extrabold tracking-tight text-white whitespace-nowrap">
                {APP_BRAND.name}
              </h1>
              <p className="text-[9.5px] font-mono text-slate-200/85 whitespace-nowrap">
                Sentinel-2 · NASA · GEE
              </p>
            </div>
          </LiquidGlassSurface>

          {/* Omni-Search (Refractive Liquid Glass + Keyboard Command Shortcut) */}
          <div className="relative flex-1 max-w-md xl:max-w-lg mr-auto min-w-0 pointer-events-auto">
            <LiquidGlassSurface
              cornerRadius={22}
              bezelWidth={18}
              tone="clear"
              className="h-11"
              contentClassName="flex items-center"
            >
              <form
                onSubmit={onSubmitSearch}
                role="search"
                aria-label="Rechercher un lieu sur Terre"
                className="w-full h-full flex items-center pl-3 pr-1.5 gap-1.5"
              >
                <MorphIcon
                  icon={searching || isLoading ? Loader2 : Search}
                  size={15}
                  spring="snappy"
                  className={
                    searching || isLoading
                      ? 'text-sky-400 animate-spin shrink-0'
                      : 'text-slate-300 shrink-0'
                  }
                  reducedMotion="user"
                />
                <input
                  ref={searchInputRef}
                  id="place-search-input"
                  name="place_query"
                  type="search"
                  value={query}
                  onChange={(e) => onChangeQuery(e.target.value)}
                  placeholder={t('search.desktopPlaceholder')}
                  aria-label="Nom du lieu à analyser"
                  className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none min-w-0"
                />
                {query.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeQuery('');
                      searchInputRef.current?.focus();
                    }}
                    title="Effacer la recherche"
                    aria-label="Effacer la recherche"
                    className="w-6 h-6 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/12 phi-transition shrink-0"
                  >
                    <MorphIcon icon={X} size={13} spring="snappy" reducedMotion="user" />
                  </button>
                ) : (
                  <kbd
                    aria-hidden="true"
                    className="aq-kbd hidden sm:inline-flex shrink-0"
                    title={`Raccourci recherche (${shortcutLabel})`}
                  >
                    {shortcutLabel}
                  </kbd>
                )}
                <button
                  type="button"
                  onClick={onGps}
                  disabled={gpsBusy || isLoading}
                  title="Ma Position GPS"
                  aria-label="Utiliser ma position GPS actuelle"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-emerald-400 hover:bg-emerald-400/15 phi-transition shrink-0 disabled:opacity-40"
                >
                  <MorphIcon
                    icon={gpsBusy ? Loader2 : Crosshair}
                    size={15}
                    spring="snappy"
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
                  className="w-8 h-8 rounded-full flex items-center justify-center text-sky-400 hover:bg-sky-400/15 phi-transition shrink-0 disabled:opacity-40"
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
                    className="flex w-8 h-8 rounded-full items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 phi-transition shrink-0"
                  >
                    <MorphIcon icon={UploadCloud} size={14} reducedMotion="user" />
                  </button>
                )}
              </form>
            </LiquidGlassSurface>
            {searchDropdowns}
          </div>

          {/* Right Controls (Glisse Buttons) */}
          <div className="flex items-center gap-2 pointer-events-auto shrink-0">
            {ecoButton}
            {authButton}

            {selectedCoords && (
              <Button
                type="button"
                variant="glass"
                size="lg"
                onClick={onReset}
                aria-label="Réinitialiser et revenir à l'état vide"
                icon={<MorphIcon icon={RotateCcw} size={14} reducedMotion="user" />}
                className="aq-glisse-btn !h-11"
              >
                {t('action.reset')}
              </Button>
            )}

            <Button
              type="button"
              variant={dockOpen ? 'filled' : 'glass'}
              tint={dockOpen ? '#0284c7' : undefined}
              size="lg"
              onClick={onToggleDock}
              aria-expanded={dockOpen}
              aria-label={dockOpen ? 'Masquer le panneau Studio' : 'Ouvrir le panneau Studio'}
              icon={
                <MorphIcon
                  icon={dockOpen ? PanelRightClose : PanelRightOpen}
                  size={15}
                  spring="snappy"
                  reducedMotion="user"
                />
              }
              className="aq-glisse-btn !h-11"
            >
              <span className="inline-flex items-center gap-1.5">
                <span>{t('action.studio')}</span>
                {activeAlertCount > 0 && (
                  <span
                    className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold tabular-nums"
                    title={`${activeAlertCount} active alert(s)`}
                  >
                    <AnimatedNumber value={activeAlertCount} durationMs={320} />
                  </span>
                )}
                {analysis && (
                  <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-white font-mono text-[10px] tabular-nums">
                    <AnimatedNumber value={analysis.risk.score} durationMs={480} />
                  </span>
                )}
              </span>
            </Button>
          </div>
        </header>

        {/* 2. DISMISSIBLE EMPTY-STATE CARD (Refractive Liquid Glass) */}
        {showWelcomeCard && !dockOpen && (
          <LiquidGlassSurface
            cornerRadius={22}
            bezelWidth={22}
            tone="regular"
            className={`fixed left-3 z-20 phi-panel-transition phi-enter-up max-w-[336px] ${
              basemap === 'google' ? 'bottom-[84px]' : 'bottom-16'
            }`}
            contentClassName="p-4 space-y-phi-3"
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
                  <p className="text-[11px] text-slate-300/80">État vide · Zéro donnée fictive</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onDismissWelcomeCard}
                aria-label="Fermer le message d'accueil"
                title="Fermer"
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 phi-transition shrink-0 -mr-1 -mt-1"
              >
                <MorphIcon icon={X} size={14} reducedMotion="user" />
              </button>
            </div>
            <p className="text-[12px] text-slate-200/90 leading-relaxed">
              Cliquez n'importe quel point du globe pour lancer NASA POWER, WeatherNext et les indices Sentinel-2 en direct.
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="filled"
                tint="#0284c7"
                size="md"
                loading={gpsBusy}
                onClick={onGps}
                icon={<MorphIcon icon={Crosshair} size={14} reducedMotion="user" />}
                className="aq-glisse-btn flex-1 !h-9"
              >
                Ma Position
              </Button>
              <Button
                type="button"
                variant="glass"
                size="md"
                onClick={onOpenCatalogDock}
                icon={<MorphIcon icon={Database} size={14} className="text-sky-400" spring="snappy" reducedMotion="user" />}
                className="aq-glisse-btn flex-1 !h-9"
              >
                <AnimatedNumber value={273} durationMs={520} /> Indices
              </Button>
            </div>
          </LiquidGlassSurface>
        )}

        {/* 3. FLOATING RIGHT STUDIO DOCK (Glisse Liquid Glass + iOS 26 TabBar) */}
        <aside
          aria-label={`Panneau Studio ${APP_BRAND.name}`}
          aria-hidden={!dockOpen}
          data-dock-open={dockOpen ? 'true' : 'false'}
          className={`fixed z-30 phi-panel-transition top-[68px] right-3 w-phi-dock xl:w-[432px] ${
            basemap === 'google' ? 'bottom-7' : 'bottom-3'
          } ${
            dockOpen
              ? 'translate-x-0 opacity-100 pointer-events-auto visible'
              : 'translate-x-[calc(100%+20px)] opacity-0 pointer-events-none invisible'
          }`}
        >
          <LiquidGlassSurface
            cornerRadius={24}
            bezelWidth={24}
            tone="elevated"
            overflowVisible
            className="w-full h-full"
            contentClassName="flex flex-col overflow-visible"
          >
            <nav
              aria-label="Sections du Studio"
              className="px-3 py-2.5 border-b border-white/[0.08] shrink-0 overflow-visible"
            >
              <div
                className="aq-cqi-host overflow-visible"
                style={{ '--aq-dock-tabs': STUDIO_TABS.length } as React.CSSProperties}
              >
                <TabBar
                  className="aq-dock-tabbar"
                  items={tabBarItems}
                  value={activeTab}
                  onValueChange={(val) => onChangeTab(val as StudioTab)}
                  aria-label="Sections du Studio"
                />
              </div>
            </nav>

            {isLoading && (
              <div
                role="status"
                aria-live="polite"
                className="mx-phi-3 mt-phi-3 px-phi-3 py-phi-2 rounded-xl bg-sky-500/12 border border-sky-400/30 flex items-center gap-phi-2 text-phi-caption shrink-0"
              >
                <Spinner size="sm" className="text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-sky-100 truncate">
                    {t('status.analyzingSatellite')}
                  </p>
                  <p className="text-phi-micro text-sky-300/80 truncate">
                    NASA POWER (30j) · WeatherNext (7j) · GIBS
                  </p>
                </div>
              </div>
            )}

            <main
              role="main"
              className={
                activeTab === 'assistant'
                  ? 'flex-1 min-h-0 flex flex-col overflow-hidden rounded-b-[22px] p-phi-3 safe-pb'
                  : 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden rounded-b-[22px] scroller p-phi-3 space-y-phi-3 safe-pb'
              }
            >
              {dockOpen ? studioContent : null}
            </main>
          </LiquidGlassSurface>
        </aside>
      </>
    );
  }
);

