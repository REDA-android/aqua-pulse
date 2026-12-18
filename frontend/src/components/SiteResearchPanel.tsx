import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { researchSite } from '../services/api';
import { useLanguage } from '../contexts/LanguageContext';
import { AnalysisResponse, SiteResearchResponse } from '../types';

interface Props {
  analysis: AnalysisResponse | null;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
}

const TOPIC_CHIPS_FR = [
  'Lithologie & failles',
  'Aléas sismiques & glissements',
  'Hydrogéologie & aquifères',
];

const TOPIC_CHIPS_EN = [
  'Lithology & faults',
  'Seismic & landslide hazards',
  'Hydrogeology & aquifers',
];

export const SiteResearchPanel: React.FC<Props> = React.memo(({ analysis, selectedCoords }) => {
  const { lang, t } = useLanguage();
  const [focusTopic, setFocusTopic] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<SiteResearchResponse | null>(null);

  const activeCoords = useMemo(() => {
    if (analysis) {
      return {
        lat: analysis.location.latitude,
        lon: analysis.location.longitude,
        name: analysis.location.name,
      };
    }
    return selectedCoords;
  }, [analysis, selectedCoords]);

  const telemetrySummary = useMemo(() => {
    if (!analysis) return undefined;
    const soil = analysis.earth_science?.soilgrids;
    const seismic = analysis.earth_science?.usgs_seismic;
    return [
      `Location: ${analysis.location.name} (${analysis.location.latitude.toFixed(3)}, ${analysis.location.longitude.toFixed(3)})`,
      `Terrain & hazard index: ${analysis.risk.score}/100 (${analysis.risk.label})`,
      analysis.weathernext.elevation_m !== null
        ? `Elevation: ${Math.round(analysis.weathernext.elevation_m)} m`
        : null,
      soil?.status === 'live'
        ? `SoilGrids: ${soil.texture_class || 'N/A'}, pH ${soil.ph_h2o ?? 'N/A'}, clay ${soil.clay_pct ?? 'N/A'}%`
        : null,
      seismic?.status === 'live'
        ? `USGS seismicity (250km/1yr): ${seismic.event_count} events, max M${seismic.max_magnitude ?? 'N/A'}`
        : null,
    ]
      .filter(Boolean)
      .join('\n');
  }, [analysis]);

  const handleRunResearch = async (overrideTopic?: string) => {
    if (!activeCoords || loading) return;
    const topic = (overrideTopic ?? focusTopic).trim();
    if (overrideTopic) setFocusTopic(overrideTopic);
    setLoading(true);
    setError(null);
    try {
      const res = await researchSite({
        latitude: activeCoords.lat,
        longitude: activeCoords.lon,
        placeName: activeCoords.name,
        focusTopic: topic || undefined,
        language: lang,
        telemetrySummary,
      });
      setReport(res);
    } catch (err: any) {
      setError(err?.message || 'Recherche web indisponible.');
    } finally {
      setLoading(false);
    }
  };

  const chips = lang === 'en' ? TOPIC_CHIPS_EN : TOPIC_CHIPS_FR;

  return (
    <div className="space-y-3" data-testid="site-research-panel">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleRunResearch();
        }}
        className="spatial-card rounded-2xl p-3.5 space-y-2.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Globe size={14} className="text-indigo-300 shrink-0" />
              <span className="truncate">{t('research.title')}</span>
            </h2>
            <p className="text-[10.5px] text-slate-400 mt-0.5">{t('research.subtitle')}</p>
          </div>
          <span className="text-[10px] font-mono text-indigo-300 shrink-0">gemini-helium</span>
        </div>

        {activeCoords ? (
          <div className="px-2.5 py-1.5 rounded-xl bg-[#050811] border border-white/[0.08] flex items-center gap-1.5 text-[11px] text-slate-200">
            <MapPin size={12} className="text-sky-400 shrink-0" />
            <span className="truncate font-medium">
              {activeCoords.name || `${activeCoords.lat.toFixed(3)}°, ${activeCoords.lon.toFixed(3)}°`}
            </span>
          </div>
        ) : (
          <div className="px-2.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-100">
            {t('telemetry.waitingZoneDesc')}
          </div>
        )}

        <div className="flex gap-2">
          <input
            type="text"
            value={focusTopic}
            onChange={(e) => setFocusTopic(e.target.value)}
            placeholder={t('research.topicPlaceholder')}
            aria-label={t('research.title')}
            className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#050811] border border-white/10 focus:border-indigo-400/60 focus:outline-none text-xs text-white placeholder-slate-500"
          />
          <button
            type="submit"
            disabled={!activeCoords || loading}
            data-testid="run-site-research-btn"
            className="min-h-[40px] px-3.5 rounded-xl bg-indigo-400 hover:bg-indigo-300 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0 whitespace-nowrap"
          >
            {loading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
            <span>{loading ? t('research.running') : t('research.run')}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={!activeCoords || loading}
              onClick={() => void handleRunResearch(chip)}
              className="min-h-[32px] px-2.5 rounded-lg bg-white/[0.04] hover:bg-indigo-400/15 border border-white/[0.08] text-[10.5px] text-slate-200 transition-colors disabled:opacity-40"
            >
              {chip}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2.5 text-xs text-rose-100 flex items-start gap-2"
        >
          <AlertTriangle size={14} className="text-rose-300 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!report && !loading && !error && (
        <div className="spatial-card rounded-2xl p-5 text-center space-y-2">
          <div className="w-10 h-10 rounded-xl bg-indigo-400/15 border border-indigo-400/30 flex items-center justify-center mx-auto text-indigo-300">
            <Sparkles size={18} />
          </div>
          <h3 className="text-xs font-bold text-white">{t('research.emptyTitle')}</h3>
          <p className="text-[11px] text-slate-400 leading-relaxed max-w-[300px] mx-auto">
            {t('research.emptyDesc')}
          </p>
        </div>
      )}

      {report && (
        <div className="space-y-2.5" data-testid="site-research-report">
          <div className="spatial-card rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono text-indigo-300">
              <span className="truncate">{report.placeName}</span>
              <span className="shrink-0">{report.citations.length} citations</span>
            </div>

            <div className="space-y-1">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                {t('research.summary')}
              </h3>
              <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                {report.summary}
              </p>
            </div>

            {report.geologicalSetting && (
              <div className="space-y-1 pt-2 border-t border-white/[0.06]">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                  {t('research.geology')}
                </h3>
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                  {report.geologicalSetting}
                </p>
              </div>
            )}

            {report.hazardsAndMonitoring && (
              <div className="space-y-1 pt-2 border-t border-white/[0.06]">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-amber-400 flex items-center gap-1">
                  <ShieldAlert size={12} />
                  <span>{t('research.hazards')}</span>
                </h3>
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                  {report.hazardsAndMonitoring}
                </p>
              </div>
            )}

            {report.keyFindings.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  {t('research.keyFindings')}
                </h3>
                <ul className="space-y-1 list-disc list-inside text-xs text-slate-200">
                  {report.keyFindings.map((finding, idx) => (
                    <li key={idx} className="leading-snug">
                      {finding}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {report.citations.length > 0 && (
            <div className="spatial-card rounded-2xl p-3.5 space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                {t('research.citations')} ({report.citations.length})
              </h3>
              <div className="space-y-1.5">
                {report.citations.map((cit) => (
                  <a
                    key={cit.url}
                    href={cit.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block p-2.5 rounded-xl bg-[#050811] border border-white/[0.08] hover:border-sky-400/45 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-sky-200 leading-snug line-clamp-2">
                        {cit.title}
                      </span>
                      <ExternalLink size={13} className="text-sky-400 shrink-0 mt-0.5" />
                    </div>
                    {cit.snippet && (
                      <p className="text-[10.5px] text-slate-400 mt-1 line-clamp-2">{cit.snippet}</p>
                    )}
                    <p className="text-[10px] font-mono text-slate-500 truncate mt-1">{cit.url}</p>
                  </a>
                ))}
              </div>
            </div>
          )}

          {report.searchQueries.length > 0 && (
            <div className="px-2 text-[10px] font-mono text-slate-400 flex flex-wrap gap-1.5">
              <span className="text-slate-500">{t('research.queries')}:</span>
              {report.searchQueries.map((q) => (
                <span key={q} className="px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.06]">
                  {q}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
