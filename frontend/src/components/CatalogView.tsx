import React, { useEffect, useMemo, useState } from 'react';
import { Button, SearchField, SegmentedControl, Spinner } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import { ExternalLink, Sparkles, Check, Play, ChevronDown } from 'lucide';
import { fetchCatalogStats, fetchGeeDatasets, fetchSpectralIndices } from '../services/api';
import {
  CatalogStats,
  GeeCloudState,
  GeeDatasetItem,
  GeeExecutionResult,
  SpectralIndexItem,
} from '../types';

interface Props {
  activeSpectralIndex: string;
  isSpectralActive: boolean;
  applyingIndex: string | null;
  onApplySpectralIndex: (idx: SpectralIndexItem) => void;
  executingGeeId?: string | null;
  isGeeActive?: boolean;
  geeExecution?: GeeExecutionResult | null;
  geeError?: string | null;
  geeCloud?: GeeCloudState;
  onExecuteGeeDataset?: (ds: GeeDatasetItem) => void;
  onInspectGeeResult?: () => void;
  isPhone?: boolean;
}

const DOMAIN_ORDER = [
  'vegetation',
  'water',
  'soil',
  'burn',
  'urban',
  'radar',
  'snow',
  'clouds',
  'kernel',
];

const DOMAIN_LABELS: Record<string, string> = {
  all: 'Tous',
  vegetation: 'Végétation',
  water: 'Eau',
  soil: 'Sol',
  burn: 'Brûlis',
  urban: 'Urbain',
  radar: 'Radar',
  snow: 'Neige',
  clouds: 'Nuages',
  kernel: 'Kernel',
};

function formatDomainLabel(domain: string): string {
  const key = domain.toLowerCase();
  return DOMAIN_LABELS[key] ?? domain.charAt(0).toUpperCase() + domain.slice(1);
}

export const CatalogView: React.FC<Props> = React.memo(({
  activeSpectralIndex,
  isSpectralActive,
  applyingIndex,
  onApplySpectralIndex,
  executingGeeId = null,
  isGeeActive = false,
  geeExecution = null,
  geeError = null,
  geeCloud,
  onExecuteGeeDataset,
  onInspectGeeResult,
  isPhone = false,
}) => {
  const isGeeCloudConnected = Boolean(geeCloud?.connected);
  const [subTab, setSubTab] = useState<'indices' | 'datasets'>('indices');
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [indicesQuery, setIndicesQuery] = useState('');
  const [datasetsQuery, setDatasetsQuery] = useState('');
  const [debouncedDatasetsQuery, setDebouncedDatasetsQuery] = useState('');
  const [domain, setDomain] = useState('all');
  const [showUnsupportedIndices, setShowUnsupportedIndices] = useState(false);
  const [datasetCategory, setDatasetCategory] = useState<
    'executable' | 'optical-sar' | 'water-soil' | 'climate-relief' | 'landcover' | 'all'
  >('all');

  const [allIndices, setAllIndices] = useState<SpectralIndexItem[]>([]);
  const [indicesLoaded, setIndicesLoaded] = useState(false);
  const [indicesLimit, setIndicesLimit] = useState(24);
  const [domains, setDomains] = useState<string[]>([
    'vegetation',
    'water',
    'soil',
    'burn',
    'urban',
    'radar',
    'snow',
    'clouds',
    'kernel',
  ]);

  const [datasets, setDatasets] = useState<GeeDatasetItem[]>([]);
  const [datasetsTotal, setDatasetsTotal] = useState(0);

  const [indicesLoading, setIndicesLoading] = useState(false);
  const [datasetsLoading, setDatasetsLoading] = useState(false);
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});

  const toggleDetails = (key: string) => {
    setExpandedDetails((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (!datasetsQuery.trim()) {
      setDebouncedDatasetsQuery('');
      return;
    }
    const t = setTimeout(() => setDebouncedDatasetsQuery(datasetsQuery), 180);
    return () => clearTimeout(t);
  }, [datasetsQuery]);

  useEffect(() => {
    fetchCatalogStats().then(setStats).catch(() => {});
  }, []);

  // Load all ~280 spectral indices once so search & domain filter chips apply in 0ms without network races
  useEffect(() => {
    let cancelled = false;
    setIndicesLoading(true);
    fetchSpectralIndices({ domain: 'all', limit: 500, offset: 0, computable: false })
      .then((res) => {
        if (cancelled) return;
        setAllIndices(res.items);
        setIndicesLoaded(true);
        if (res.domains.length > 0) setDomains(res.domains);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIndicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Reset pagination slice when spectral search, domain filter, or compatibility toggle changes
  useEffect(() => {
    setIndicesLimit(24);
  }, [indicesQuery, domain, showUnsupportedIndices]);

  // Fetch paginated GEE datasets whenever GEE tab, debounced query, or category changes
  useEffect(() => {
    if (subTab !== 'datasets') return;
    let cancelled = false;
    setDatasetsLoading(true);
    fetchGeeDatasets({
      q: debouncedDatasetsQuery,
      category: datasetCategory,
      limit: 52,
      offset: 0,
    })
      .then((res) => {
        if (cancelled) return;
        setDatasets(res.items);
        setDatasetsTotal(res.total_matched);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setDatasetsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [subTab, debouncedDatasetsQuery, datasetCategory]);

  const orderedDomains = useMemo(() => {
    const pool = indicesLoaded
      ? showUnsupportedIndices
        ? allIndices
        : allIndices.filter((i) => i.s2_computable !== false)
      : [];
    const sourceDomains =
      pool.length > 0
        ? Array.from(new Set(pool.map((i) => i.application_domain.toLowerCase())))
        : domains.map((d) => d.toLowerCase());
    const unique = Array.from(new Set(sourceDomains));
    unique.sort((a, b) => {
      const ia = DOMAIN_ORDER.indexOf(a);
      const ib = DOMAIN_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
    return ['all', ...unique];
  }, [allIndices, indicesLoaded, showUnsupportedIndices, domains]);

  const filteredIndices = useMemo(() => {
    const ql = indicesQuery.trim().toLowerCase();
    const dom = domain.trim().toLowerCase();
    const matched = allIndices.filter((item) => {
      if (!showUnsupportedIndices && item.s2_computable === false) {
        return false;
      }
      if (dom && dom !== 'all' && item.application_domain.toLowerCase() !== dom) {
        return false;
      }
      if (ql) {
        const hay = `${item.short_name} ${item.long_name} ${item.formula} ${item.application_domain}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      return true;
    });

    if (!ql) return matched;
    // Rank exact / prefix code matches first when searching (e.g. "NDVI" -> NDVI before BNDVI/ENDVI)
    return [...matched].sort((a, b) => {
      const sa = a.short_name.toLowerCase();
      const sb = b.short_name.toLowerCase();
      const rank = (s: string) => (s === ql ? 0 : s.startsWith(ql) ? 1 : s.includes(ql) ? 2 : 3);
      const diff = rank(sa) - rank(sb);
      return diff !== 0 ? diff : sa.localeCompare(sb);
    });
  }, [allIndices, indicesQuery, domain, showUnsupportedIndices]);

  const indices = useMemo(
    () => filteredIndices.slice(0, indicesLimit),
    [filteredIndices, indicesLimit]
  );
  const indicesTotal = filteredIndices.length;

  const loading = subTab === 'indices' ? indicesLoading : datasetsLoading;
  const activeQuery = subTab === 'indices' ? indicesQuery : datasetsQuery;
  const handleActiveQueryChange = (val: string) => {
    if (subTab === 'indices') {
      setIndicesQuery(val);
    } else {
      setDatasetsQuery(val);
    }
  };

  const handleLoadMore = async () => {
    if (subTab === 'indices') {
      setIndicesLimit((prev) => prev + 24);
      return;
    }
    setDatasetsLoading(true);
    try {
      const res = await fetchGeeDatasets({
        q: debouncedDatasetsQuery,
        category: datasetCategory,
        limit: 30,
        offset: datasets.length,
      });
      setDatasets((prev) => [...prev, ...res.items]);
    } finally {
      setDatasetsLoading(false);
    }
  };

  const computableIndicesCount =
    stats?.spectral_indices_computable ?? stats?.spectral_indices_total;
  const openCloudGeeCount = stats?.gee_datasets_executable ?? 14;
  const totalGeeCount = stats?.gee_datasets_total ?? 4396;

  const subTabItems = useMemo(
    () => [
      { value: 'indices', label: `Indices (${computableIndicesCount ?? '—'})` },
      {
        value: 'datasets',
        label: `GEE (${stats ? totalGeeCount.toLocaleString('fr-FR') : '—'})`,
      },
    ],
    [stats, computableIndicesCount, totalGeeCount]
  );

  return (
    <section aria-labelledby="catalog-heading" className="space-y-3">
      {/* Compact Catalog Switcher & Search */}
      <div className="orbis-section p-3 space-y-2.5">
        <h2 id="catalog-heading" className="sr-only">
          Catalogue Géospatial Open-Source
        </h2>

        <div className="aq-cqi-host">
          <SegmentedControl
            size="sm"
            className="aq-seg-full"
            items={subTabItems}
            value={subTab}
            onValueChange={(val) => setSubTab(val as 'indices' | 'datasets')}
            aria-label="Type de catalogue géospatial"
          />
        </div>

        <SearchField
          id="catalog-search-input"
          name="catalog_query"
          size="md"
          className="aq-glisse-field"
          value={activeQuery}
          onValueChange={handleActiveQueryChange}
          placeholder={
            subTab === 'indices'
              ? 'Filtrer NDVI, NDWI, NBR, sol, urbain...'
              : 'Filtrer Sentinel-2, Landsat, MODIS, SMAP, DEM...'
          }
          aria-label="Rechercher dans le catalogue géospatial"
        />

        {/* Domain Filter Chips — all domains visible, prioritized order */}
        {subTab === 'indices' && (
          <div
            className={
              isPhone
                ? 'flex flex-nowrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5 pr-6 aq-scroll-fade-x'
                : 'flex flex-wrap gap-1.5'
            }
            role="group"
            aria-label="Filtrer par domaine spectral"
            data-testid={isPhone ? 'mobile-index-filters-row' : undefined}
          >
            {orderedDomains.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={domain === d}
                onClick={() => setDomain(d)}
                className={`${
                  isPhone ? 'min-h-[34px] px-3 shrink-0 whitespace-nowrap text-[11.5px]' : 'h-7 px-2.5 text-[11px]'
                } rounded-lg font-medium transition-colors ${
                  domain === d
                    ? 'bg-white/[0.11] text-sky-300'
                    : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
                }`}
              >
                {formatDomainLabel(d)}
              </button>
            ))}
          </div>
        )}

        {/* GEE Dataset Category Filter Chips — verified executable layers first, external archive separated */}
        {subTab === 'datasets' && (
          <div
            className={
              isPhone
                ? 'flex flex-nowrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5 pr-6 aq-scroll-fade-x'
                : 'flex flex-wrap gap-1.5'
            }
            role="group"
            aria-label="Filtrer les datasets GEE par catégorie"
          >
            {(
              [
                {
                  id: 'all',
                  label: stats
                    ? `Tous (${stats.gee_datasets_total.toLocaleString('fr-FR')})`
                    : 'Tous',
                },
                { id: 'executable', label: `Open-Cloud (${openCloudGeeCount})` },
                { id: 'optical-sar', label: 'Optique & SAR' },
                { id: 'water-soil', label: 'Eau & Sol' },
                { id: 'climate-relief', label: 'Climat & Relief' },
                { id: 'landcover', label: 'Occupation Sols' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={datasetCategory === cat.id}
                onClick={() => setDatasetCategory(cat.id)}
                className={`${
                  isPhone ? 'min-h-[34px] px-3 shrink-0 whitespace-nowrap text-[11.5px]' : 'h-7 px-2.5 text-[11px]'
                } rounded-lg font-medium transition-colors ${
                  datasetCategory === cat.id
                    ? 'bg-white/[0.11] text-sky-300'
                    : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Count + optional unsupported toggle (direct tabular count, zero 0/0 flash) */}
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400 tabular-nums px-1">
        <span>
          {subTab === 'indices' ? (
            indicesLoaded ? (
              <>
                {indices.length} / {indicesTotal} indices{' '}
                {showUnsupportedIndices ? '(tous)' : 'compatibles carte'}
              </>
            ) : (
              'Chargement du catalogue...'
            )
          ) : datasetsLoading && datasets.length === 0 ? (
            'Chargement des datasets GEE...'
          ) : datasetCategory === 'executable' ? (
            <>
              {datasets.length} / {datasetsTotal} couches Open-Cloud
            </>
          ) : (
            <>
              {datasets.length} / {datasetsTotal.toLocaleString('fr-FR')} datasets GEE
            </>
          )}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {subTab === 'indices' &&
            stats &&
            stats.spectral_indices_computable !== undefined &&
            stats.spectral_indices_total > stats.spectral_indices_computable && (
              <button
                type="button"
                onClick={() => setShowUnsupportedIndices((v) => !v)}
                className="text-[10.5px] font-sans font-medium text-slate-400 hover:text-sky-300 transition-colors"
              >
                {showUnsupportedIndices
                  ? 'Compatibles uniquement'
                  : `+${stats.spectral_indices_total - stats.spectral_indices_computable} externes`}
              </button>
            )}
          {loading && <Spinner size="sm" className="text-sky-400" />}
        </div>
      </div>

      {/* Spectral Indices Precision Directory */}
      {subTab === 'indices' && (
        <>
          {indices.length > 0 && (
            <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
              {indices.map((idx) => {
                const isApplied = isSpectralActive && activeSpectralIndex === idx.short_name;
                const isBusy = applyingIndex === idx.short_name;
                const isComputable = idx.s2_computable !== false;
                const detailsOpen = !isPhone || Boolean(expandedDetails[`idx_${idx.short_name}`]);
                const sensorLabel =
                  idx.sensor === 'sentinel-1-rtc'
                    ? isPhone ? 'S1 SAR' : 'Sentinel-1 SAR'
                    : idx.sensor === 'landsat-c2-l2'
                    ? isPhone ? 'Landsat' : 'Landsat TIR'
                    : isComputable
                    ? isPhone ? 'S2 10m' : 'Sentinel-2 10m'
                    : null;
                const sensorAccent =
                  idx.sensor === 'sentinel-1-rtc'
                    ? 'text-violet-300'
                    : idx.sensor === 'landsat-c2-l2'
                    ? 'text-amber-300'
                    : 'text-slate-400';

                return (
                  <article
                    key={idx.short_name}
                    className={`px-3.5 py-3 space-y-2 transition-colors hover:bg-white/[0.025] ${
                      isApplied ? 'bg-emerald-500/[0.07]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-x-1.5 gap-y-0.5 flex-wrap">
                          <span className="font-mono text-[13px] font-bold text-sky-300 tracking-tight whitespace-nowrap">
                            {idx.short_name}
                          </span>
                          <span className="text-[11px] font-medium text-slate-300 whitespace-nowrap">
                            <span className="text-slate-600 mr-1.5">·</span>
                            {formatDomainLabel(idx.application_domain)}
                          </span>
                          {sensorLabel && (
                            <span className={`text-[10.5px] font-mono whitespace-nowrap ${sensorAccent}`}>
                              <span className="text-slate-600 mr-1.5">·</span>
                              {sensorLabel}
                            </span>
                          )}
                        </div>
                        <h3 className="text-[12.5px] font-medium text-slate-100 mt-0.5 leading-snug line-clamp-2">
                          {idx.long_name}
                        </h3>
                      </div>

                      {isComputable ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="glass"
                          tint={isApplied ? '#34d399' : '#38bdf8'}
                          loading={isBusy}
                          onClick={() => onApplySpectralIndex(idx)}
                          aria-label={`Appliquer l'indice ${idx.short_name} en direct sur la carte`}
                          icon={
                            <MorphIcon
                              icon={isApplied ? Check : Play}
                              size={12}
                              strokeWidth={2.4}
                              reducedMotion="user"
                            />
                          }
                          className="aq-glisse-btn shrink-0"
                        >
                          {isBusy ? 'Calcul...' : isApplied ? 'Actif' : 'Appliquer'}
                        </Button>
                      ) : (
                        <span
                          title={idx.s2_reason || 'Capteur spécifique non disponible'}
                          className="text-[10.5px] font-mono text-amber-300/90 shrink-0 pt-0.5"
                        >
                          {idx.application_domain.toLowerCase() === 'radar'
                            ? 'HH/HV requis'
                            : 'Externe'}
                        </span>
                      )}
                    </div>

                    {isPhone && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[10.5px] text-slate-500 truncate">
                          {idx.platforms.slice(0, 2).join(' · ') || 'Multi-capteurs'}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleDetails(`idx_${idx.short_name}`)}
                          aria-expanded={detailsOpen}
                          className="min-h-[30px] px-1.5 -mr-1 rounded-lg text-[11px] font-medium text-sky-300/90 active:bg-white/[0.06] inline-flex items-center gap-1 shrink-0"
                        >
                          <span>Formule</span>
                          <MorphIcon
                            icon={ChevronDown}
                            size={12}
                            className={`phi-transition ${detailsOpen ? 'rotate-180' : ''}`}
                            reducedMotion="user"
                          />
                        </button>
                      </div>
                    )}

                    {detailsOpen && (
                      <div className="space-y-1.5 pt-0.5">
                        {!isComputable && idx.s2_reason && (
                          <p className="text-[11px] text-amber-300/90 leading-snug">
                            {idx.s2_reason}
                          </p>
                        )}

                        <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[10.5px] font-mono text-emerald-300/90 overflow-x-auto scroller">
                          {idx.formula}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-500">
                          <span className="truncate">
                            {idx.platforms.slice(0, 3).join(' · ') || 'Multi-capteurs'}
                          </span>
                          {idx.reference && (
                            <a
                              href={idx.reference}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 shrink-0"
                            >
                              <span>DOI</span>
                              <MorphIcon icon={ExternalLink} size={10} reducedMotion="user" />
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {indicesLoaded && indices.length === 0 && (
            <div className="orbis-section p-5 text-center space-y-2">
              <p className="text-xs text-slate-300">
                Aucun indice ne correspond à ce filtre.
              </p>
              <button
                type="button"
                onClick={() => {
                  setIndicesQuery('');
                  setDomain('all');
                }}
                className="text-[11px] font-medium text-sky-300 hover:text-sky-200"
              >
                Réinitialiser les filtres
              </button>
            </div>
          )}
        </>
      )}

      {/* GEE Community Datasets Directory */}
      {subTab === 'datasets' && (
        <div className="space-y-2.5">
          {geeError && (
            <p className="text-[11px] text-rose-200 rounded-xl bg-rose-500/12 border border-rose-500/25 px-3 py-2">
              {geeError}
            </p>
          )}

          {isGeeActive && geeExecution && (
            <div className="orbis-section border-emerald-400/35 p-3.5 space-y-2.5 text-[10.5px]">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-300 font-semibold">
                    Actif sur la carte
                  </span>
                  <div className="text-xs font-semibold text-white truncate">
                    {geeExecution.layer_name}
                  </div>
                </div>
                {onInspectGeeResult && (
                  <Button
                    type="button"
                    size="sm"
                    variant="glass"
                    onClick={onInspectGeeResult}
                    className="aq-glisse-btn shrink-0"
                  >
                    Script &amp; Logs
                  </Button>
                )}
              </div>
              {geeExecution.metrics.length > 0 && (
                <div className="orbis-hairline-grid grid-cols-2">
                  {geeExecution.metrics.slice(0, 2).map((m) => (
                    <div key={m.label} className="orbis-cell px-2.5 py-1.5">
                      <div className="text-[9.5px] text-slate-400 truncate">{m.label}</div>
                      <div className="font-mono text-[11px] font-bold text-white truncate tabular-nums">
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {geeExecution.dataset_note && (
                <p className="text-[10.5px] text-slate-300 leading-snug">{geeExecution.dataset_note}</p>
              )}
            </div>
          )}

          {datasets.length > 0 && (
            <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
              {datasets.map((ds, i) => {
                const isOpenCloud = ds.executable !== false;
                const isGeeBusy = executingGeeId === ds.id;
                const isGeeApplied = isGeeActive && geeExecution?.dataset_id === ds.id;
                const engineLabel =
                  isGeeCloudConnected || !isOpenCloud
                    ? 'GEE Cloud v1'
                    : ds.execution_engine;
                return (
                  <article
                    key={`${ds.id}-${i}`}
                    className={`px-3.5 py-3 space-y-2 transition-colors hover:bg-white/[0.025] ${
                      isGeeApplied ? 'bg-emerald-500/[0.07]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] font-mono">
                          <span className="text-emerald-300 font-semibold">
                            {ds.type}
                          </span>
                          {engineLabel && (
                            <>
                              <span className="text-slate-600">·</span>
                              <span className={isGeeCloudConnected || !isOpenCloud ? 'text-emerald-300' : 'text-sky-300'}>
                                {engineLabel}
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-[12.5px] font-semibold text-white mt-0.5 leading-snug">{ds.title}</h3>
                        <p className="text-[10.5px] font-mono text-slate-400 break-all mt-0.5">{ds.id}</p>
                      </div>
                      {onExecuteGeeDataset && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isGeeApplied && onInspectGeeResult && (
                            <Button
                              type="button"
                              size="sm"
                              variant="glass"
                              onClick={onInspectGeeResult}
                              aria-label={`Voir le script et les logs pour ${ds.title}`}
                              className="aq-glisse-btn"
                            >
                              Script
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="glass"
                            tint={isGeeApplied ? '#34d399' : '#10b981'}
                            loading={isGeeBusy}
                            onClick={() => onExecuteGeeDataset(ds)}
                            aria-label={`Exécuter le dataset GEE ${ds.title} sur la carte`}
                            icon={
                              <MorphIcon
                                icon={isGeeApplied ? Check : Play}
                                size={12}
                                strokeWidth={2.4}
                                reducedMotion="user"
                              />
                            }
                            className="aq-glisse-btn shrink-0"
                          >
                            {isGeeBusy ? 'Calcul...' : isGeeApplied ? 'Actif' : 'Exécuter'}
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-1 text-[10.5px]">
                      <span className="text-slate-500 truncate max-w-[170px]">{ds.provider || 'GEE Community'}</span>
                      <div className="flex items-center gap-2.5">
                        {ds.docs && (
                          <a
                            href={ds.docs}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 font-medium"
                          >
                            <span>Docs</span>
                            <MorphIcon icon={ExternalLink} size={11} reducedMotion="user" />
                          </a>
                        )}
                        <a
                          href={`https://code.earthengine.google.com/?asset=${encodeURIComponent(ds.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 font-medium"
                        >
                          <MorphIcon icon={Sparkles} size={11} reducedMotion="user" />
                          <span>GEE</span>
                        </a>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {!datasetsLoading && datasets.length === 0 && (
            <div className="orbis-section p-5 text-center space-y-2">
              <p className="text-xs text-slate-300">
                Aucun dataset GEE ne correspond à ce filtre.
              </p>
              <button
                type="button"
                onClick={() => {
                  setDatasetsQuery('');
                  setDatasetCategory('all');
                }}
                className="text-[11px] font-medium text-emerald-300 hover:text-emerald-200"
              >
                Réinitialiser les filtres GEE
              </button>
            </div>
          )}
        </div>
      )}

      {/* Load More */}
      {((subTab === 'indices' && indices.length < indicesTotal) ||
        (subTab === 'datasets' && datasets.length < datasetsTotal)) && (
        <Button
          type="button"
          variant="glass"
          size="md"
          loading={loading}
          onClick={handleLoadMore}
          className="aq-glisse-btn w-full"
        >
          Charger plus
        </Button>
      )}
    </section>
  );
});
