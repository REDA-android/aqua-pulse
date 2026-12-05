import React, { useEffect, useMemo, useState } from 'react';
import { Button, SearchField, SegmentedControl, Spinner } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import { ExternalLink, Sparkles, Check, Play, ChevronDown } from 'lucide';
import { fetchCatalogStats, fetchGeeDatasets, fetchSpectralIndices } from '../services/api';
import { CatalogStats, GeeDatasetItem, GeeExecutionResult, SpectralIndexItem } from '../types';

interface Props {
  activeSpectralIndex: string;
  isSpectralActive: boolean;
  applyingIndex: string | null;
  onApplySpectralIndex: (idx: SpectralIndexItem) => void;
  executingGeeId?: string | null;
  isGeeActive?: boolean;
  geeExecution?: GeeExecutionResult | null;
  geeError?: string | null;
  onExecuteGeeDataset?: (ds: GeeDatasetItem) => void;
  onInspectGeeResult?: () => void;
  isPhone?: boolean;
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
  onExecuteGeeDataset,
  onInspectGeeResult,
  isPhone = false,
}) => {
  const [subTab, setSubTab] = useState<'indices' | 'datasets'>('indices');
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [domain, setDomain] = useState('water');
  const [datasetCategory, setDatasetCategory] = useState<
    'all' | 'executable' | 'optical-sar' | 'water-soil' | 'climate-relief' | 'landcover'
  >('all');

  const [indices, setIndices] = useState<SpectralIndexItem[]>([]);
  const [indicesTotal, setIndicesTotal] = useState(0);
  const [domains, setDomains] = useState<string[]>(['water', 'vegetation', 'soil', 'burn', 'urban']);

  const [datasets, setDatasets] = useState<GeeDatasetItem[]>([]);
  const [datasetsTotal, setDatasetsTotal] = useState(0);

  const [loading, setLoading] = useState(false);
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});

  const toggleDetails = (key: string) => {
    setExpandedDetails((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 220);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    fetchCatalogStats().then(setStats).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    if (subTab === 'indices') {
      fetchSpectralIndices({ q: debouncedQuery, domain, limit: 24, offset: 0 })
        .then((res) => {
          if (cancelled) return;
          setIndices(res.items);
          setIndicesTotal(res.total_matched);
          if (res.domains.length > 0) setDomains(res.domains);
        })
        .finally(() => !cancelled && setLoading(false));
    } else {
      fetchGeeDatasets({ q: debouncedQuery, category: datasetCategory, limit: 52, offset: 0 })
        .then((res) => {
          if (cancelled) return;
          setDatasets(res.items);
          setDatasetsTotal(res.total_matched);
        })
        .finally(() => !cancelled && setLoading(false));
    }

    return () => {
      cancelled = true;
    };
  }, [subTab, debouncedQuery, domain, datasetCategory]);

  const handleLoadMore = async () => {
    setLoading(true);
    try {
      if (subTab === 'indices') {
        const res = await fetchSpectralIndices({ q: query, domain, limit: 24, offset: indices.length });
        setIndices((prev) => [...prev, ...res.items]);
      } else {
        const res = await fetchGeeDatasets({
          q: query,
          category: datasetCategory,
          limit: 30,
          offset: datasets.length,
        });
        setDatasets((prev) => [...prev, ...res.items]);
      }
    } finally {
      setLoading(false);
    }
  };

  const subTabItems = useMemo(
    () => [
      { value: 'indices', label: `Indices (${stats?.spectral_indices_total ?? '—'})` },
      {
        value: 'datasets',
        label: `GEE (${stats ? stats.gee_datasets_total.toLocaleString('fr-FR') : '—'})`,
      },
    ],
    [stats]
  );

  return (
    <section aria-labelledby="catalog-heading" className="space-y-phi-3">
      {/* Compact Catalog Switcher & Search (Glisse Liquid Glass) */}
      <div className="spatial-card rounded-2xl p-phi-3 space-y-phi-2">
        <h2 id="catalog-heading" className="sr-only">
          Catalogue Géospatial Open-Source
        </h2>

        {/* Glisse Segmented Sub-Tab */}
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

        {/* Glisse SearchField */}
        <SearchField
          id="catalog-search-input"
          name="catalog_query"
          size="md"
          className="aq-glisse-field"
          value={query}
          onValueChange={setQuery}
          placeholder={
            subTab === 'indices'
              ? 'Filtrer NDWI, MNDWI, NDVI, sécheresse...'
              : 'Filtrer Sentinel-2, Landsat, MODIS, SMAP, DEM...'
          }
          aria-label="Rechercher dans le catalogue géospatial"
        />

        {/* Domain Filter Pills — single horizontal scrollable row on mobile (zero orphan pills) */}
        {subTab === 'indices' && (
          <div
            className={
              isPhone
                ? 'flex flex-nowrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5'
                : 'flex flex-wrap gap-1'
            }
            role="group"
            aria-label="Filtrer par domaine spectral"
            data-testid={isPhone ? 'mobile-index-filters-row' : undefined}
          >
            {['all', ...domains.slice(0, 6)].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDomain(d)}
                className={`${
                  isPhone ? 'min-h-[34px] px-3 shrink-0 whitespace-nowrap text-[11px]' : 'h-6 px-2.5 text-[10px]'
                } rounded-full font-semibold capitalize border transition-colors ${
                  domain === d
                    ? 'bg-sky-400/20 text-sky-200 border-sky-400/40'
                    : 'bg-transparent text-slate-400 border-white/[0.08] hover:text-slate-200 hover:border-white/20'
                }`}
              >
                {d === 'all' ? 'Tous' : d}
              </button>
            ))}
          </div>
        )}

        {/* Authentic GEE Dataset Category Filter Pills — single horizontal scrollable row on mobile */}
        {subTab === 'datasets' && (
          <div
            className={
              isPhone
                ? 'flex flex-nowrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5'
                : 'flex flex-wrap gap-1'
            }
            role="group"
            aria-label="Filtrer les datasets GEE par catégorie"
          >
            {(
              [
                { id: 'all', label: 'Tous' },
                { id: 'executable', label: 'Exécutables' },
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
                  isPhone ? 'min-h-[34px] px-3 shrink-0 whitespace-nowrap text-[11px]' : 'h-6 px-2.5 text-[10px]'
                } rounded-full font-semibold border transition-colors ${
                  datasetCategory === cat.id
                    ? 'bg-emerald-400/20 text-emerald-200 border-emerald-400/40'
                    : 'bg-transparent text-slate-400 border-white/[0.08] hover:text-slate-200 hover:border-white/20'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-400 px-1">
        <span>
          {subTab === 'indices'
            ? `${indices.length} / ${indicesTotal} indices`
            : `${datasets.length} / ${datasetsTotal} datasets GEE`}
        </span>
        {loading && <Spinner size="sm" className="text-sky-400" />}
      </div>

      {/* Spectral Indices Cards with Live Apply */}
      {subTab === 'indices' && (
        <div className="space-y-2">
          {indices.map((idx) => {
            const isApplied = isSpectralActive && activeSpectralIndex === idx.short_name;
            const isBusy = applyingIndex === idx.short_name;
            const isComputable = idx.s2_computable !== false;
            const detailsOpen = !isPhone || Boolean(expandedDetails[`idx_${idx.short_name}`]);
            const sensorLabel =
              idx.sensor === 'sentinel-1-rtc'
                ? 'S1 SAR'
                : idx.sensor === 'landsat-c2-l2'
                ? 'Landsat TIR'
                : isComputable
                ? 'S2 10m'
                : null;

            return (
              <article
                key={idx.short_name}
                className={`spatial-card spatial-card-hover rounded-xl ${
                  isPhone ? 'p-2.5 space-y-1.5' : 'p-3 space-y-2'
                } ${isApplied ? 'border-sky-400/50 bg-sky-500/[0.07]' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-sky-300">{idx.short_name}</span>
                      <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">
                        {idx.application_domain}
                      </span>
                      {isComputable && idx.sensor === 'sentinel-1-rtc' && (
                        <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-400/25">
                          S1 SAR
                        </span>
                      )}
                      {isComputable && idx.sensor === 'landsat-c2-l2' && (
                        <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-300 border border-orange-400/25">
                          Landsat TIR
                        </span>
                      )}
                      {isPhone && sensorLabel === 'S2 10m' && (
                        <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-400/20">
                          {idx.platforms[0] || 'Sentinel-2'}
                        </span>
                      )}
                    </div>
                    <h3 className="text-xs font-medium text-white mt-0.5 leading-snug line-clamp-2">
                      {idx.long_name}
                    </h3>
                  </div>

                  {isComputable ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={isApplied ? 'glass' : 'filled'}
                      tint={isApplied ? '#34d399' : '#0284c7'}
                      loading={isBusy}
                      disabled={Boolean(applyingIndex) && !isBusy}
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
                      className="h-7 px-2 rounded-lg text-[10px] font-mono font-semibold bg-amber-500/12 text-amber-300 border border-amber-400/25 inline-flex items-center shrink-0"
                    >
                      {idx.application_domain.toLowerCase() === 'radar'
                        ? 'HH/HV requis'
                        : 'Capteur externe'}
                    </span>
                  )}
                </div>

                {isPhone && (
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[10px] text-slate-400 truncate">
                      {idx.platforms.slice(0, 2).join(' · ') || 'Multi-capteurs'}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleDetails(`idx_${idx.short_name}`)}
                      aria-expanded={detailsOpen}
                      className="min-h-[30px] px-2 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[10.5px] font-medium text-sky-300 inline-flex items-center gap-1 shrink-0"
                    >
                      <span>Détails / Formule</span>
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
                  <div className="space-y-1.5 pt-1">
                    {!isComputable && idx.s2_reason && (
                      <p className="text-[10.5px] text-amber-300/90 leading-snug">
                        {idx.s2_reason}
                      </p>
                    )}

                    <div className="px-2.5 py-1.5 rounded-lg bg-[#050811] border border-white/[0.06] text-[10.5px] font-mono text-emerald-300/90 overflow-x-auto scroller">
                      {idx.formula}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                      <div className="flex flex-wrap gap-1">
                        {idx.platforms.slice(0, 3).map((p) => (
                          <span key={p} className="px-1.5 py-0.5 rounded bg-white/[0.04] text-slate-400">
                            {p}
                          </span>
                        ))}
                      </div>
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

      {/* GEE Community Datasets */}
      {subTab === 'datasets' && (
        <div className="space-y-2">
          {geeError && (
            <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
              {geeError}
            </p>
          )}

          {isGeeActive && geeExecution && (
            <div className="rounded-xl bg-emerald-500/[0.08] border border-emerald-400/35 p-2.5 space-y-2 text-[10.5px]">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[9.5px] font-mono uppercase tracking-wider text-emerald-300 font-semibold">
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
                <div className="grid grid-cols-2 gap-1.5">
                  {geeExecution.metrics.slice(0, 2).map((m) => (
                    <div
                      key={m.label}
                      className="rounded-lg bg-[#050811]/70 border border-white/[0.06] px-2 py-1"
                    >
                      <div className="text-[9px] text-slate-400 truncate">{m.label}</div>
                      <div className="font-mono text-[11px] font-bold text-white truncate">{m.value}</div>
                    </div>
                  ))}
                </div>
              )}
              {geeExecution.dataset_note && (
                <p className="text-[10px] text-slate-300 leading-snug">{geeExecution.dataset_note}</p>
              )}
            </div>
          )}

          {datasets.map((ds, i) => {
            const isExecutable = ds.executable !== false;
            const isGeeBusy = executingGeeId === ds.id;
            const isGeeApplied = isExecutable && isGeeActive && geeExecution?.dataset_id === ds.id;
            return (
              <article
                key={`${ds.id}-${i}`}
                className={`spatial-card spatial-card-hover rounded-xl p-3 space-y-2 ${
                  isGeeApplied ? 'border-emerald-400/50 bg-emerald-500/[0.07]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                          isExecutable
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                            : 'bg-white/[0.05] text-slate-400 border-white/[0.1]'
                        }`}
                      >
                        {ds.type}
                      </span>
                      {isExecutable && ds.execution_engine && (
                        <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-400/25">
                          {ds.execution_engine}
                        </span>
                      )}
                    </div>
                    <h3 className="text-xs font-semibold text-white mt-1 leading-snug">{ds.title}</h3>
                    <p className="text-[10px] font-mono text-sky-300/80 break-all mt-0.5">{ds.id}</p>
                  </div>
                  {isExecutable && onExecuteGeeDataset ? (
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
                        variant={isGeeApplied ? 'glass' : 'filled'}
                        tint={isGeeApplied ? '#34d399' : '#059669'}
                        loading={isGeeBusy}
                        disabled={Boolean(executingGeeId) && !isGeeBusy}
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
                  ) : (
                    <span
                      title={
                        ds.unavailable_reason ||
                        'Dataset GEE externe (requiert Google Earth Engine Cloud)'
                      }
                      className="h-7 px-2 rounded-lg text-[10px] font-mono font-semibold bg-amber-500/12 text-amber-300 border border-amber-400/25 inline-flex items-center shrink-0"
                    >
                      GEE Cloud
                    </span>
                  )}
                </div>

                {!isExecutable && ds.unavailable_reason && (
                  <p className="text-[10.5px] text-amber-300/90 leading-snug">
                    {ds.unavailable_reason}
                  </p>
                )}

                <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.06] text-[10.5px]">
                  <span className="text-slate-500 truncate max-w-[160px]">{ds.provider || 'GEE Community'}</span>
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
                      <span>{isExecutable ? 'GEE' : 'Ouvrir GEE'}</span>
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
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
