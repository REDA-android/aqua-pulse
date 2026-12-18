import React from 'react';
import { Button } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  Crosshair,
  FolderOpen,
  Loader2,
  PanelRightOpen,
  UploadCloud,
} from 'lucide';
import { StudioTab } from '../../types';
import { APP_BRAND } from '../../config/brand';
import {
  computeLandscapeSplit,
  LandscapeSplitMode,
} from '../../utils/viewportLayout';
import { LiquidGlassSurface } from '../LiquidGlassSurface';
import { MobileLandscapePanel } from '../MobileLandscapePanel';

interface Props {
  gmpQuotaExceeded: boolean;
  splitMode: LandscapeSplitMode;
  onChangeSplitMode: (mode: LandscapeSplitMode) => void;
  activeTab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
  hasSelectedCoords: boolean;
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
  headerMorphIcon: any;
  studioContent: React.ReactNode;
  activeAlertCount?: number;
  ecoButton?: React.ReactNode;
}

/**
 * Independent Tablet UI Shell (768px..1179px portrait/landscape & large phablets in landscape).
 * Features a dedicated Golden Ratio 61.8% / 38.2% split workspace styled with Glisse Liquid Glass.
 */
export const TabletShell: React.FC<Props> = React.memo(
  ({
    gmpQuotaExceeded,
    splitMode,
    onChangeSplitMode,
    activeTab,
    onChangeTab,
    hasSelectedCoords,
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
    headerMorphIcon,
    studioContent,
    activeAlertCount = 0,
    ecoButton,
  }) => {
    const split = computeLandscapeSplit(splitMode);

    return (
      <>
        {/* Tablet Top Command Bar aligned over the Map pane */}
        <header
          role="banner"
          style={{ width: `calc(${split.mapPct}% - 24px)` }}
          className={`fixed left-3 z-30 pointer-events-none flex items-center gap-phi-2 phi-split-transition ${
            gmpQuotaExceeded ? 'top-12' : 'top-3'
          }`}
        >
          <div className="relative flex-1 min-w-0 pointer-events-auto">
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
                className="w-full h-full flex items-center pl-2.5 pr-1.5 gap-2"
              >
                <div
                  className="w-7 h-7 rounded-xl bg-gradient-to-br from-sky-400 to-emerald-400 flex items-center justify-center text-slate-950 shadow-sm shrink-0"
                  title={`${APP_BRAND.name} Tablette`}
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
                  placeholder="Rechercher lieu, formation géologique, coordonnées..."
                  aria-label="Nom du lieu à analyser"
                  className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none min-w-0"
                />
                <button
                  type="button"
                  onClick={onGps}
                  disabled={gpsBusy || isLoading}
                  title="Ma Position GPS"
                  aria-label="Utiliser ma position GPS actuelle"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-emerald-400 hover:bg-emerald-400/15 shrink-0 disabled:opacity-40"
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
                  className="w-9 h-9 rounded-full flex items-center justify-center text-sky-400 hover:bg-sky-400/15 shrink-0 disabled:opacity-40"
                >
                  <MorphIcon
                    icon={isNativeFsSupported ? FolderOpen : UploadCloud}
                    size={15}
                    reducedMotion="user"
                  />
                </button>
              </form>
            </LiquidGlassSurface>
            {searchDropdowns}
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
            {ecoButton}
            {authButton}

            {splitMode === 'map-only' && (
              <Button
                type="button"
                variant="glass"
                size="lg"
                onClick={() => onChangeSplitMode('map-major')}
                aria-label="Ouvrir le panneau Studio"
                icon={<MorphIcon icon={PanelRightOpen} size={15} reducedMotion="user" />}
                className="aq-glisse-btn !h-11"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>Studio</span>
                  {activeAlertCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold">
                      {activeAlertCount}
                    </span>
                  )}
                </span>
              </Button>
            )}
          </div>
        </header>

        {/* Golden Ratio 61.8% / 38.2% Tablet Split Studio Panel */}
        <MobileLandscapePanel
          splitMode={splitMode}
          onChangeSplitMode={onChangeSplitMode}
          activeTab={activeTab}
          onChangeTab={onChangeTab}
          hasSelectedCoords={hasSelectedCoords}
          isLoading={isLoading}
          onReset={onReset}
          activeAlertCount={activeAlertCount}
        >
          {studioContent}
        </MobileLandscapePanel>
      </>
    );
  }
);

