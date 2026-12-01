import React, { useEffect, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import { Database, Search, X, ExternalLink, Layers, Sparkles, Loader2, Check, Play } from 'lucide';
import { fetchCatalogStats, fetchGeeDatasets, fetchSpectralIndices } from '../services/api';
import { CatalogStats, GeeDatasetItem, SpectralIndexItem } from '../types';

interface Props {
  activeSpectralIndex: string;
  isSpectralActive: boolean;
  applyingIndex: string | null;
  onApplySpectralIndex: (idx: SpectralIndexItem) => void;
  executingGeeId?: string | null;
  onExecuteGeeDataset?: (ds: GeeDatasetItem) => void;
}

export const CatalogView: React.FC<Props> = React.memo(({
  activeSpectralIndex,
  isSpectralActive,
  applyingIndex,
  onApplySpectralIndex,
  executingGeeId = null,
  onExecuteGeeDataset,
}) => {
  const [subTab, setSubTab] = useState<'indices' | 'datasets'>('indices');
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [domain, setDomain] = useState('water');

  const [indices, setIndices] = useState<SpectralIndexItem[]>([]);
  const [indicesTotal, setIndicesTotal] = useState(0);
  const [domains, setDomains] = useState<string[]>(['water', 'vegetation', 'soil', 'burn', 'urban']);

  const [datasets, setDatasets] = useState<GeeDatasetItem[]>([]);
  const [datasetsTotal, setDatasetsTotal] = useState(0);

  const [loading, setLoading] = useState(false);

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
      fetchGeeDatasets({ q: debouncedQuery, limit: 20, offset: 0 })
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
  }, [subTab, debouncedQuery, domain]);

  const handleLoadMore = async () => {
    setLoading(true);
    try {
      if (subTab === 'indices') {
        const res = await fetchSpectralIndices({ q: query, domain, limit: 24, offset: indices.length });
        setIndices((prev) => [...prev, ...res.items]);
      } else {
        const res = await fetchGeeDatasets({ q: query, limit: 20, offset: datasets.length });
        setDatasets((prev) => [...prev, ...res.items]);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <section aria-labelledby="catalog-heading" className="space-y-phi-3">
      {/* Compact Catalog Switcher & Search */}
      <div className="spatial-card rounded-2xl p-phi-3 space-y-phi-2">
        <h2 id="catalog-heading" className="sr-only">
          Catalogue Géospatial Open-Source
        </h2>

        {/* Segmented Sub-Tab */}
        <div className="grid grid-cols-2 gap-phi-1 p-1 rounded-xl bg-[#060a14] border border-white/[0.06]" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'indices'}
            onClick={() => setSubTab('indices')}
            className={`h-phi-control rounded-lg text-[11px] font-semibold phi-transition flex items-center justify-center gap-1.5 ${
              subTab === 'indices'
                ? 'bg-white/12 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MorphIcon icon={Layers} size={13} reducedMotion="user" />
            <span>Indices ({stats?.spectral_indices_total ?? '—'})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'datasets'}
            onClick={() => setSubTab('datasets')}
            className={`h-phi-control rounded-lg text-[11px] font-semibold phi-transition flex items-center justify-center gap-1.5 ${
              subTab === 'datasets'
                ? 'bg-white/12 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MorphIcon icon={Database} size={13} reducedMotion="user" />
            <span>GEE ({stats ? stats.gee_datasets_total.toLocaleString('fr-FR') : '—'})</span>
          </button>
        </div>

        {/* Search Input */}
        <div className="relative">
          <input
            id="catalog-search-input"
            name="catalog_query"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              subTab === 'indices'
                ? 'Filtrer NDWI, MNDWI, NDVI, sécheresse...'
                : 'Filtrer 4 401 datasets GEE (water, soil, flood)...'
            }
            aria-label="Rechercher dans le catalogue géospatial"
            className="w-full h-9 pl-3 pr-9 rounded-xl bg-[#060a14] border border-white/10 text-xs text-white placeholder-slate-500 focus:border-sky-400"
          />
          <button
            type="button"
            onClick={() => query && setQuery('')}
            aria-label={query ? 'Effacer la recherche' : 'Recherche'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <MorphIcon icon={query ? X : Search} size={14} reducedMotion="user" />
          </button>
        </div>

        {/* Domain Filter Pills */}
        {subTab === 'indices' && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrer par domaine spectral">
            {['all', ...domains.slice(0, 6)].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDomain(d)}
                className={`h-6 px-2.5 rounded-full text-[10px] font-semibold capitalize border transition-colors ${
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
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-400 px-1">
        <span>
          {subTab === 'indices'
            ? `${indices.length} / ${indicesTotal} indices`
            : `${datasets.length} / ${datasetsTotal} datasets GEE`}
        </span>
        {loading && <MorphIcon icon={Loader2} size={13} className="animate-spin text-sky-400" />}
      </div>

      {/* Spectral Indices Cards with Live Apply */}
      {subTab === 'indices' && (
        <div className="space-y-2">
          {indices.map((idx) => {
            const isApplied = isSpectralActive && activeSpectralIndex === idx.short_name;
            const isBusy = applyingIndex === idx.short_name;
            return (
              <article
                key={idx.short_name}
                className={`spatial-card spatial-card-hover rounded-xl p-3 space-y-2 ${
                  isApplied ? 'border-sky-400/50 bg-sky-500/[0.07]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-sky-300">{idx.short_name}</span>
                      <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">
                        {idx.application_domain}
                      </span>
                    </div>
                    <h3 className="text-xs font-medium text-white mt-0.5 leading-snug">{idx.long_name}</h3>
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(applyingIndex)}
                    onClick={() => onApplySpectralIndex(idx)}
                    aria-label={`Appliquer l'indice ${idx.short_name} en direct sur la carte Sentinel-2`}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all disabled:opacity-50 ${
                      isApplied
                        ? 'bg-emerald-400/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-sky-400 text-slate-950 hover:bg-sky-300 shadow-sm'
                    }`}
                  >
                    <MorphIcon
                      icon={isBusy ? Loader2 : isApplied ? Check : Play}
                      size={12}
                      strokeWidth={2.4}
                      className={isBusy ? 'animate-spin' : ''}
                      reducedMotion="user"
                    />
                    <span>{isBusy ? 'Calcul...' : isApplied ? 'Actif' : 'Appliquer'}</span>
                  </button>
                </div>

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
                      className="text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"
                    >
                      <span>DOI</span>
                      <MorphIcon icon={ExternalLink} size={10} reducedMotion="user" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* GEE Community Datasets */}
      {subTab === 'datasets' && (
        <div className="space-y-2">
          {datasets.map((ds, i) => {
            const isGeeBusy = executingGeeId === ds.id;
            return (
              <article key={`${ds.id}-${i}`} className="spatial-card spatial-card-hover rounded-xl p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                      {ds.type}
                    </span>
                    <h3 className="text-xs font-semibold text-white mt-1 leading-snug">{ds.title}</h3>
                    <p className="text-[10px] font-mono text-sky-300/80 break-all mt-0.5">{ds.id}</p>
                  </div>
                  {onExecuteGeeDataset && (
                    <button
                      type="button"
                      disabled={Boolean(executingGeeId)}
                      onClick={() => onExecuteGeeDataset(ds)}
                      aria-label={`Exécuter le dataset GEE ${ds.title} sur la carte`}
                      className="h-8 px-2.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all disabled:opacity-50"
                    >
                      <MorphIcon
                        icon={isGeeBusy ? Loader2 : Play}
                        size={12}
                        strokeWidth={2.4}
                        className={isGeeBusy ? 'animate-spin' : ''}
                        reducedMotion="user"
                      />
                      <span>{isGeeBusy ? 'Calcul...' : 'Exécuter'}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.06] text-[10.5px]">
                  <span className="text-slate-500 truncate max-w-[140px]">{ds.provider || 'GEE Community'}</span>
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

      {/* Load More */}
      {((subTab === 'indices' && indices.length < indicesTotal) ||
        (subTab === 'datasets' && datasets.length < datasetsTotal)) && (
        <button
          type="button"
          onClick={handleLoadMore}
          disabled={loading}
          className="w-full h-9 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
        >
          {loading && <MorphIcon icon={Loader2} size={14} className="animate-spin" />}
          <span>Charger plus</span>
        </button>
      )}
    </section>
  );
});
