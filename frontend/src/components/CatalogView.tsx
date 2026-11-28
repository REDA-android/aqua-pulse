import React, { useEffect, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import { Database, Search, X, ExternalLink, Layers, Sparkles, Loader2, ArrowRight } from 'lucide';
import { fetchCatalogStats, fetchGeeDatasets, fetchSpectralIndices } from '../services/api';
import { CatalogStats, GeeDatasetItem, SpectralIndexItem } from '../types';

interface Props {
  activeSpectralIndex: string;
  onSelectSpectralIndex: (idx: SpectralIndexItem) => void;
}

export const CatalogView: React.FC<Props> = ({
  activeSpectralIndex,
  onSelectSpectralIndex,
}) => {
  const [subTab, setSubTab] = useState<'indices' | 'datasets'>('indices');
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState('water');

  const [indices, setIndices] = useState<SpectralIndexItem[]>([]);
  const [indicesTotal, setIndicesTotal] = useState(0);
  const [domains, setDomains] = useState<string[]>(['water', 'vegetation', 'soil', 'burn', 'urban']);

  const [datasets, setDatasets] = useState<GeeDatasetItem[]>([]);
  const [datasetsTotal, setDatasetsTotal] = useState(0);

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchCatalogStats().then(setStats).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    if (subTab === 'indices') {
      fetchSpectralIndices({ q: query, domain, limit: 24, offset: 0 })
        .then((res) => {
          if (cancelled) return;
          setIndices(res.items);
          setIndicesTotal(res.total_matched);
          if (res.domains.length > 0) setDomains(res.domains);
        })
        .finally(() => !cancelled && setLoading(false));
    } else {
      fetchGeeDatasets({ q: query, limit: 20, offset: 0 })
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
  }, [subTab, query, domain]);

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
    <section aria-labelledby="catalog-heading" className="space-y-4">
      {/* Real Catalog Hero Banner */}
      <div className="glass-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <MorphIcon icon={subTab === 'indices' ? Layers : Database} size={18} strokeWidth={2} reducedMotion="user" />
            </div>
            <div>
              <h2 id="catalog-heading" className="text-sm font-extrabold text-white">
                Catalogue Géospatial Open-Source
              </h2>
              <p className="text-[11px] text-slate-400">
                Awesome Spectral Indices & GEE Community Catalog
              </p>
            </div>
          </div>
        </div>

        {/* Live Counts */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-2">
            <span className="text-base font-black text-cyan-400 font-mono">
              {stats ? stats.spectral_indices_total : '—'}
            </span>
            <span className="block text-[10px] text-slate-400">Indices Spectraux</span>
          </div>
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-2">
            <span className="text-base font-black text-emerald-400 font-mono">
              {stats ? stats.water_indices_total : '—'}
            </span>
            <span className="block text-[10px] text-slate-400">Indices Eau</span>
          </div>
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-2">
            <span className="text-base font-black text-sky-400 font-mono">
              {stats ? stats.gee_datasets_total.toLocaleString('fr-FR') : '—'}
            </span>
            <span className="block text-[10px] text-slate-400">Datasets GEE</span>
          </div>
        </div>

        {/* Sub-Tab Switcher */}
        <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Sections du catalogue">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'indices'}
            onClick={() => setSubTab('indices')}
            className={`min-h-[44px] rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
              subTab === 'indices'
                ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-lg shadow-cyan-500/20'
                : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
            }`}
          >
            <MorphIcon icon={Layers} size={15} strokeWidth={2.2} reducedMotion="user" />
            <span>Indices ({stats?.spectral_indices_total ?? 280})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'datasets'}
            onClick={() => setSubTab('datasets')}
            className={`min-h-[44px] rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
              subTab === 'datasets'
                ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-lg shadow-emerald-500/20'
                : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
            }`}
          >
            <MorphIcon icon={Database} size={15} strokeWidth={2.2} reducedMotion="user" />
            <span>GEE ({stats?.gee_datasets_total ?? 4401})</span>
          </button>
        </div>

        {/* Search Input with MorphIcon Search <-> X */}
        <div className="relative">
          <input
            id="catalog-search-input"
            name="catalog_query"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              subTab === 'indices'
                ? 'Filtrer indices (ex: NDWI, MNDWI, NDVI, sécheresse)...'
                : 'Filtrer 4 401 datasets GEE (ex: water, drought, flood, soil)...'
            }
            aria-label="Rechercher dans le catalogue géospatial"
            className="w-full min-h-[46px] pl-4 pr-11 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-400 focus:border-cyan-400"
          />
          <button
            type="button"
            onClick={() => query && setQuery('')}
            aria-label={query ? 'Effacer la recherche' : 'Icône recherche'}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <MorphIcon icon={query ? X : Search} size={16} strokeWidth={2} reducedMotion="user" />
          </button>
        </div>

        {/* Domain Filter Pills for Spectral Indices */}
        {subTab === 'indices' && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par domaine spectral">
            {['all', ...domains.slice(0, 6)].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDomain(d)}
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold capitalize border transition-colors ${
                  domain === d
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {d === 'all' ? 'Tous' : d}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
        <span>
          {subTab === 'indices'
            ? `${indices.length} affichés sur ${indicesTotal} indices correspondants`
            : `${datasets.length} affichés sur ${datasetsTotal} datasets GEE`}
        </span>
        {loading && <MorphIcon icon={Loader2} size={14} className="animate-spin text-cyan-400" />}
      </div>

      {/* Spectral Indices Cards */}
      {subTab === 'indices' && (
        <div className="space-y-2.5">
          {indices.map((idx) => {
            const isSelected = activeSpectralIndex === idx.short_name;
            return (
              <article
                key={idx.short_name}
                className={`glass-card rounded-2xl p-3.5 space-y-2 transition-all ${
                  isSelected ? 'border-cyan-400/70 ring-1 ring-cyan-400/30' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-black text-cyan-300">{idx.short_name}</span>
                      <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                        {idx.application_domain}
                      </span>
                    </div>
                    <h3 className="text-xs font-semibold text-white mt-0.5">{idx.long_name}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectSpectralIndex(idx)}
                    aria-label={`Utiliser l'indice ${idx.short_name} sur la carte`}
                    className="min-h-[38px] px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500 text-cyan-300 hover:text-slate-950 border border-cyan-500/40 text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <span>Appliquer</span>
                    <MorphIcon icon={ArrowRight} size={13} strokeWidth={2.5} reducedMotion="user" />
                  </button>
                </div>

                <div className="p-2 rounded-lg bg-slate-950/90 border border-slate-800/90 text-[11px] font-mono text-emerald-300 overflow-x-auto">
                  {idx.formula}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                  <div className="flex flex-wrap gap-1">
                    {idx.platforms.slice(0, 4).map((p) => (
                      <span key={p} className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800">
                        {p}
                      </span>
                    ))}
                  </div>
                  {idx.reference && (
                    <a
                      href={idx.reference}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-400 hover:underline inline-flex items-center gap-1"
                    >
                      <span>DOI</span>
                      <MorphIcon icon={ExternalLink} size={11} reducedMotion="user" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* GEE Community Datasets Cards */}
      {subTab === 'datasets' && (
        <div className="space-y-2.5">
          {datasets.map((ds, i) => (
            <article key={`${ds.id}-${i}`} className="glass-card rounded-2xl p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {ds.type}
                  </span>
                  <h3 className="text-xs font-bold text-white mt-1 leading-snug">{ds.title}</h3>
                  <p className="text-[10px] font-mono text-cyan-300/90 break-all mt-0.5">{ds.id}</p>
                </div>
              </div>

              {ds.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {ds.tags.map((t) => (
                    <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800">
                      #{t}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between pt-1 border-t border-slate-800/70 text-[11px]">
                <span className="text-slate-400 truncate max-w-[180px]">{ds.provider || 'GEE Community'}</span>
                <div className="flex items-center gap-2">
                  {ds.docs && (
                    <a
                      href={ds.docs}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-400 hover:underline inline-flex items-center gap-1 font-semibold"
                    >
                      <span>Docs</span>
                      <MorphIcon icon={ExternalLink} size={12} reducedMotion="user" />
                    </a>
                  )}
                  <a
                    href={`https://code.earthengine.google.com/?asset=${encodeURIComponent(ds.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-400 hover:underline inline-flex items-center gap-1 font-semibold"
                  >
                    <MorphIcon icon={Sparkles} size={12} reducedMotion="user" />
                    <span>GEE</span>
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Load More Button */}
      {((subTab === 'indices' && indices.length < indicesTotal) ||
        (subTab === 'datasets' && datasets.length < datasetsTotal)) && (
        <button
          type="button"
          onClick={handleLoadMore}
          disabled={loading}
          className="w-full min-h-[48px] rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-bold text-slate-200 flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {loading ? <MorphIcon icon={Loader2} size={16} className="animate-spin" /> : null}
          <span>Charger plus d'éléments</span>
        </button>
      )}
    </section>
  );
};
