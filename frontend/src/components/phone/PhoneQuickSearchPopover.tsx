import React, { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MorphIcon } from 'morphicons/react';
import {
  Activity,
  BarChart3,
  Compass,
  Crosshair,
  Database,
  FlaskConical,
  FolderOpen,
  Loader2,
  MapPin,
  Mountain,
  Pentagon,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from 'lucide';
import { AnalysisResponse, AoiDrawMode, AoiPolygon, GeocodeResult, StudioTab } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { PHONE_BAR_SPRING } from '../../utils/mobileNavBehavior';
import {
  filterGeologicalFormations,
  parseCoordinatesInput,
} from '../../utils/quickSearch';
import { LiquidGlassSurface } from '../LiquidGlassSurface';

interface Props {
  open: boolean;
  gmpQuotaExceeded?: boolean;
  query: string;
  onChangeQuery: (q: string) => void;
  searching: boolean;
  isLoading: boolean;
  searchResults: GeocodeResult[];
  gpsBusy: boolean;
  onGps: () => void;
  onSelectCoordinates: (lat: number, lon: number, label: string) => void;
  onSubmitFallbackSearch: (e: React.FormEvent) => void;
  onClose: () => void;
  isNativeFsSupported?: boolean;
  onPickFolder?: () => void;
  viewMode?: '2d' | '3d';
  onChangeViewMode?: (mode: '2d' | '3d') => void;
  activeAoi?: AoiPolygon | null;
  onChangeAoiDrawMode?: (mode: AoiDrawMode) => void;
  onTriggerAoiImport?: () => void;
  onOpenAoiPanel?: () => void;
  onClearAoi?: () => void;
  analysis?: AnalysisResponse | null;
  onSelectStudioTab?: (tab: StudioTab) => void;
  onReset?: () => void;
}

export const PhoneQuickSearchPopover: React.FC<Props> = React.memo(
  ({
    open,
    gmpQuotaExceeded = false,
    query,
    onChangeQuery,
    searching,
    isLoading,
    searchResults,
    gpsBusy,
    onGps,
    onSelectCoordinates,
    onSubmitFallbackSearch,
    onClose,
    isNativeFsSupported = false,
    onPickFolder,
    viewMode = '2d',
    onChangeViewMode,
    activeAoi = null,
    onChangeAoiDrawMode,
    onTriggerAoiImport,
    onOpenAoiPanel,
    onClearAoi,
    analysis = null,
    onSelectStudioTab,
    onReset,
  }) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const { t } = useLanguage();

    const parsedCoords = useMemo(() => parseCoordinatesInput(query), [query]);
    const formations = useMemo(
      () => filterGeologicalFormations(query, query.trim() ? 4 : 3),
      [query]
    );

    useEffect(() => {
      if (!open) return;
      const focusTimer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          onClose();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => {
        window.clearTimeout(focusTimer);
        window.removeEventListener('keydown', onKeyDown);
      };
    }, [open, onClose]);

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      if (parsedCoords) {
        onSelectCoordinates(
          parsedCoords.latitude,
          parsedCoords.longitude,
          parsedCoords.label
        );
        onClose();
        return;
      }
      const trimmed = query.trim();
      if (trimmed && formations.length === 1 && searchResults.length === 0) {
        const match = formations[0];
        onChangeQuery(match.name);
        onSelectCoordinates(match.latitude, match.longitude, match.name);
        onClose();
        return;
      }
      onSubmitFallbackSearch(e);
      if (searchResults.length > 0) {
        onClose();
      }
    };

    return (
      <AnimatePresence>
        {open && (
          <>
            <button
              type="button"
              aria-label="Fermer la recherche rapide"
              onClick={onClose}
              className="fixed inset-0 z-20 bg-black/25 backdrop-blur-[1.5px]"
            />

            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{
                y: PHONE_BAR_SPRING,
                scale: PHONE_BAR_SPRING,
                opacity: { duration: 0.16, ease: [0.22, 1, 0.36, 1] },
              }}
              style={{
                transformOrigin: '16% 0%',
                top: gmpQuotaExceeded
                  ? 'calc(env(safe-area-inset-top, 0px) + 102px)'
                  : 'calc(env(safe-area-inset-top, 0px) + 64px)',
                left: 'max(12px, env(safe-area-inset-left, 0px))',
                right: 'max(12px, env(safe-area-inset-right, 0px))',
              }}
              className="fixed z-40 pointer-events-auto will-change-transform"
            >
              <LiquidGlassSurface
                cornerRadius={22}
                bezelWidth={18}
                tone="elevated"
                overflowVisible
                role="dialog"
                aria-modal="false"
                aria-label="Recherche, outils AOI et résumé de la zone"
                data-testid="phone-quick-search-popover"
                className="shadow-[0_18px_46px_rgba(2,6,18,0.78)]"
              >
                <div className="p-2.5 space-y-2.5">
                  <form
                    onSubmit={handleSubmit}
                    role="search"
                    aria-label="Rechercher des coordonnées ou une formation géologique"
                    className="h-11 rounded-xl bg-[#050811]/90 border border-white/15 focus-within:border-sky-400/60 focus-within:ring-1 focus-within:ring-sky-400/25 flex items-center pl-3 pr-1 gap-1 phi-transition"
                  >
                    <MorphIcon
                      icon={searching || isLoading ? Loader2 : Search}
                      size={15}
                      className={`text-sky-400 shrink-0 ${
                        searching || isLoading ? 'animate-spin' : ''
                      }`}
                      reducedMotion="user"
                    />
                    <input
                      ref={inputRef}
                      id="quick-search-input"
                      name="quick_search_query"
                      type="text"
                      inputMode="search"
                      enterKeyHint="search"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={query}
                      onChange={(e) => onChangeQuery(e.target.value)}
                      placeholder={t('search.placeholder')}
                      aria-label="Saisir des coordonnées, un lieu ou une formation géologique"
                      className="w-full bg-transparent text-[13px] text-white placeholder-slate-400 focus:outline-none min-w-0"
                    />
                    {query.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeQuery('');
                          inputRef.current?.focus();
                        }}
                        aria-label="Effacer la saisie"
                        className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-slate-400 active:bg-white/10 shrink-0"
                      >
                        <MorphIcon icon={X} size={14} reducedMotion="user" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onGps();
                        onClose();
                      }}
                      disabled={gpsBusy || isLoading}
                      aria-label="Aller à ma position GPS"
                      className="min-w-[38px] min-h-[38px] rounded-lg flex items-center justify-center text-emerald-400 active:bg-emerald-400/15 shrink-0 disabled:opacity-40"
                    >
                      <MorphIcon
                        icon={gpsBusy ? Loader2 : Crosshair}
                        size={16}
                        className={gpsBusy ? 'animate-spin' : ''}
                        reducedMotion="user"
                      />
                    </button>
                    {onPickFolder && (
                      <button
                        type="button"
                        onClick={() => {
                          onPickFolder();
                          onClose();
                        }}
                        disabled={isLoading}
                        aria-label="Charger un dossier local GeoJSON"
                        className="min-w-[38px] min-h-[38px] rounded-lg flex items-center justify-center text-sky-400 active:bg-sky-400/15 shrink-0 disabled:opacity-40"
                      >
                        <MorphIcon
                          icon={isNativeFsSupported ? FolderOpen : UploadCloud}
                          size={16}
                          reducedMotion="user"
                        />
                      </button>
                    )}
                  </form>

                  <div
                    style={{
                      maxHeight: gmpQuotaExceeded
                        ? 'min(58dvh, calc(100dvh - 252px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)), 440px)'
                        : 'min(58dvh, calc(100dvh - 214px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)), 440px)',
                    }}
                    className="overflow-y-auto overflow-x-hidden mobile-scroller space-y-2.5"
                  >
                    {/* Instant WGS84 Coordinate Jump */}
                    {parsedCoords && (
                      <button
                        type="button"
                        data-testid="quick-search-coord-jump"
                        onClick={() => {
                          onSelectCoordinates(
                            parsedCoords.latitude,
                            parsedCoords.longitude,
                            parsedCoords.label
                          );
                          onClose();
                        }}
                        className="w-full min-h-[48px] px-3 py-2 rounded-xl bg-sky-500/20 border border-sky-400/45 active:bg-sky-500/30 flex items-center justify-between gap-2 text-left phi-transition"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-sky-400/20 border border-sky-300/35 flex items-center justify-center text-sky-300 shrink-0">
                            <MorphIcon icon={Compass} size={15} reducedMotion="user" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {t('search.jumpCoords')}
                            </p>
                            <p className="text-[11px] font-mono text-sky-200 tabular-nums truncate">
                              {parsedCoords.formatted}
                            </p>
                          </div>
                        </div>
                        <span className="aq-kbd shrink-0">Entrée</span>
                      </button>
                    )}

                    {/* Live Geocoding Suggestions */}
                    {searchResults.length > 0 && (
                      <div className="space-y-1">
                        <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          {t('search.detectedPlaces')}
                        </p>
                        <ul
                          aria-label="Lieux détectés par géocodage"
                          className="divide-y divide-white/[0.06] rounded-xl bg-white/[0.03] border border-white/[0.08] overflow-hidden"
                        >
                          {searchResults.map((r, i) => (
                            <li key={`${r.latitude}-${r.longitude}-${i}`}>
                              <button
                                type="button"
                                onClick={() => {
                                  const label = r.name
                                    .split(',')
                                    .slice(0, 2)
                                    .join(',');
                                  onChangeQuery(r.name.split(',')[0]);
                                  onSelectCoordinates(
                                    r.latitude,
                                    r.longitude,
                                    label
                                  );
                                  onClose();
                                }}
                                className="w-full min-h-[44px] px-2.5 py-2 active:bg-white/[0.1] flex items-center gap-2 text-left text-[11.5px] text-slate-200 phi-transition"
                              >
                                <MorphIcon
                                  icon={MapPin}
                                  size={14}
                                  className="text-sky-400 shrink-0"
                                  reducedMotion="user"
                                />
                                <span className="line-clamp-1 flex-1 min-w-0">
                                  {r.name}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Curated Geological & Planetary Formations */}
                    {formations.length > 0 && (
                      <div className="space-y-1">
                        <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          {t('search.formations')}
                        </p>
                        <ul
                          aria-label="Formations géologiques suggérées"
                          className="space-y-1"
                        >
                          {formations.map((f) => (
                            <li key={f.id}>
                              <button
                                type="button"
                                data-testid={`quick-formation-${f.id}`}
                                onClick={() => {
                                  onChangeQuery(f.name);
                                  onSelectCoordinates(
                                    f.latitude,
                                    f.longitude,
                                    `${f.name}, ${f.region}`
                                  );
                                  onClose();
                                }}
                                className="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] active:bg-white/[0.12] flex items-center justify-between gap-2 text-left phi-transition"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <span className="w-7 h-7 rounded-lg bg-emerald-400/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
                                    <MorphIcon
                                      icon={Mountain}
                                      size={14}
                                      reducedMotion="user"
                                    />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[12px] font-semibold text-white truncate leading-tight">
                                      {f.name}
                                    </p>
                                    <p className="text-[10.5px] text-slate-400 truncate mt-0.5">
                                      {f.category} · {f.region}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[10px] font-mono text-slate-300 tabular-nums shrink-0">
                                  {f.latitude.toFixed(2)}°, {f.longitude.toFixed(2)}°
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {!parsedCoords &&
                      formations.length === 0 &&
                      searchResults.length === 0 &&
                      query.trim().length > 0 && (
                        <div className="px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[11.5px] text-slate-300">
                          {searching
                            ? 'Recherche géospatiale en cours...'
                            : 'Appuyez sur Entrée pour rechercher ce lieu ou saisissez des coordonnées (ex : 31.63, -7.99).'}
                        </div>
                      )}

                    {/* AOI / Zone Tools merged from old FAB sheet */}
                    {onChangeAoiDrawMode && (
                      <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
                        <div className="flex items-center justify-between px-0.5 text-[10.5px]">
                          <span className="font-semibold uppercase tracking-wider text-slate-400">
                            {t('search.studyArea')}
                          </span>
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
                              if (viewMode === '3d') onChangeViewMode?.('2d');
                              onChangeAoiDrawMode('polygon');
                              onClose();
                            }}
                            className="min-h-[42px] px-2 rounded-xl bg-white/[0.04] border border-white/[0.09] active:bg-sky-500/20 text-[11.5px] font-medium text-slate-200 flex items-center justify-center gap-1.5"
                          >
                            <MorphIcon icon={Pentagon} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
                            <span className="truncate">Polygone</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (viewMode === '3d') onChangeViewMode?.('2d');
                              onChangeAoiDrawMode('rectangle');
                              onClose();
                            }}
                            className="min-h-[42px] px-2 rounded-xl bg-white/[0.04] border border-white/[0.09] active:bg-sky-500/20 text-[11.5px] font-medium text-slate-200 flex items-center justify-center gap-1.5"
                          >
                            <MorphIcon icon={Square} size={14} className="text-sky-400 shrink-0" reducedMotion="user" />
                            <span className="truncate">Rectangle</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onTriggerAoiImport?.();
                              onClose();
                            }}
                            className="min-h-[42px] px-2 rounded-xl bg-white/[0.04] border border-white/[0.09] active:bg-sky-500/20 text-[11.5px] font-medium text-slate-200 flex items-center justify-center gap-1.5"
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
                                onClose();
                                onOpenAoiPanel?.();
                              }}
                              className="flex-1 min-h-[42px] px-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 text-xs font-semibold flex items-center justify-center gap-1.5"
                            >
                              <MorphIcon icon={BarChart3} size={14} reducedMotion="user" />
                              <span>Statistiques zonales AOI</span>
                            </button>
                            <button
                              type="button"
                              onClick={onClearAoi}
                              aria-label="Effacer le polygone AOI actif"
                              className="min-w-[42px] min-h-[42px] rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 flex items-center justify-center shrink-0"
                            >
                              <MorphIcon icon={Trash2} size={15} reducedMotion="user" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Active Zone Summary or Quick Launch */}
                    {analysis && onSelectStudioTab ? (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectStudioTab('telemetry');
                          }}
                          className="flex-1 min-h-[42px] px-3 rounded-xl bg-sky-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5"
                        >
                          <MorphIcon icon={Activity} size={15} strokeWidth={2.2} reducedMotion="user" />
                          <span className="truncate">
                            Analyse {Math.round(analysis.risk.score)}/100 · {analysis.location.name}
                          </span>
                        </button>
                        {onReset && (
                          <button
                            type="button"
                            onClick={() => {
                              onReset();
                              onClose();
                            }}
                            aria-label="Réinitialiser la zone"
                            className="min-w-[42px] min-h-[42px] rounded-xl bg-white/[0.06] border border-white/10 text-slate-300 flex items-center justify-center shrink-0"
                          >
                            <MorphIcon icon={RotateCcw} size={15} reducedMotion="user" />
                          </button>
                        )}
                      </div>
                    ) : onSelectStudioTab ? (
                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            onGps();
                            onClose();
                          }}
                          disabled={gpsBusy || isLoading}
                          className="min-h-[42px] px-3 rounded-xl bg-sky-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
                        >
                          <MorphIcon icon={Crosshair} size={14} strokeWidth={2.3} reducedMotion="user" />
                          <span>Ma position</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectStudioTab('catalog');
                          }}
                          className="min-h-[42px] px-3 rounded-xl bg-white/[0.06] border border-white/10 text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5"
                        >
                          <MorphIcon icon={Database} size={14} className="text-sky-400" reducedMotion="user" />
                          <span>Catalogue</span>
                        </button>
                      </div>
                    ) : null}

                    {/* Quick Studio Géo */}
                    {onSelectStudioTab && (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectStudioTab('lab');
                          }}
                          className="flex-1 min-h-[40px] px-3 rounded-xl bg-indigo-500/15 border border-indigo-400/35 text-indigo-100 text-[11.5px] font-semibold flex items-center justify-center gap-1.5"
                        >
                          <MorphIcon icon={FlaskConical} size={14} className="text-indigo-300 shrink-0" reducedMotion="user" />
                          <span className="truncate">{t('tab.lab')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </LiquidGlassSurface>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    );
  }
);
