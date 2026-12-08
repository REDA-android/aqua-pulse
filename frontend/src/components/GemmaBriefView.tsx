import React, { useMemo } from 'react';
import { MorphIcon } from 'morphicons/react';
import { Sparkles, RefreshCw, Loader2, CheckCircle2, AlertTriangle } from 'lucide';
import { AnalysisResponse } from '../types';
import { ChatMarkdown } from './ChatMarkdown';
import { parseBriefSections, sanitizeBriefProse } from '../utils/mobileFormatting';

interface Props {
  data: AnalysisResponse | null;
  analysisError?: string | null;
  onRetryAnalysis?: () => void;
  onReanalyze: () => void;
  isLoading: boolean;
  isPhone?: boolean;
}

const SECTION_ACCENTS = [
  'bg-sky-500/20 text-sky-200 border-sky-400/40',
  'bg-amber-500/20 text-amber-200 border-amber-400/40',
  'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
];

export const GemmaBriefView: React.FC<Props> = React.memo(({
  data,
  analysisError = null,
  onRetryAnalysis,
  onReanalyze,
  isLoading,
  isPhone = false,
}) => {
  const mobileSections = useMemo(
    () => (data && isPhone ? parseBriefSections(data.gemma_advisor.brief) : []),
    [data, isPhone]
  );

  if (!data) {
    return (
      <section aria-labelledby="gemma-heading" className="space-y-3.5">
        {analysisError && (
          <div
            role="alert"
            className="spatial-card rounded-2xl p-4 border border-rose-400/40 bg-rose-950/35 space-y-2.5"
          >
            <div className="flex items-start gap-2">
              <MorphIcon icon={AlertTriangle} size={15} className="text-rose-300 shrink-0 mt-0.5" reducedMotion="user" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-bold text-rose-100">Briefing indisponible</p>
                <p className="text-[11px] text-rose-200/90 leading-snug break-words">{analysisError}</p>
              </div>
            </div>
            {onRetryAnalysis && (
              <button
                type="button"
                onClick={onRetryAnalysis}
                className="w-full h-9 rounded-xl bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/45 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
              >
                <MorphIcon icon={RefreshCw} size={13} reducedMotion="user" />
                <span>Réessayer</span>
              </button>
            )}
          </div>
        )}
        <div className="spatial-card rounded-2xl p-5 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-center mx-auto text-emerald-300">
            <MorphIcon icon={Sparkles} size={20} strokeWidth={1.8} reducedMotion="user" />
          </div>
          <h2 id="gemma-heading" className="text-[15px] font-bold text-white">
            Briefing terrain en attente
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed max-w-[270px] mx-auto">
            Sélectionnez une zone sur la carte pour générer la synthèse terrain climat, sols et environnement.
          </p>
        </div>
      </section>
    );
  }

  const wxUnavailable = Boolean(data.weathernext.degraded && data.weathernext.series.length === 0);

  // Mobile-only structured Brief layout: key figures strip + distinct 1, 2, 3 cards
  if (isPhone) {
    const net7d = data.weathernext.summary.net_water_balance_7d_mm;
    const rootWet = data.nasa_power.summary.latest_soil_wetness_root;
    const rootDisplay = rootWet !== null ? `${Math.round(rootWet * 100)}%` : 'N/A';

    return (
      <section aria-labelledby="gemma-heading" className="space-y-3 pb-4" data-testid="mobile-brief-view">
        {/* Header + Key Figures Highlight Strip */}
        <div className="spatial-card rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1.5">
                <MorphIcon icon={Sparkles} size={13} reducedMotion="user" />
                <span>Briefing Terrain</span>
              </span>
              <h2 id="gemma-heading" className="text-sm font-bold text-white truncate mt-0.5">
                {data.location.name}
              </h2>
            </div>
            <button
              type="button"
              onClick={onReanalyze}
              disabled={isLoading}
              aria-label="Actualiser le briefing"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.06] active:bg-white/15 text-slate-200 inline-flex items-center justify-center shrink-0 disabled:opacity-50"
            >
              <MorphIcon
                icon={isLoading ? Loader2 : RefreshCw}
                size={15}
                className={isLoading ? 'animate-spin' : ''}
                reducedMotion="user"
              />
            </button>
          </div>

          {/* Highlighted Key Figures Row */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-[#050811]/80 border border-white/[0.07] px-2.5 py-2">
              <span className="text-[10px] text-slate-400 block">Score risque</span>
              <span className="text-sm font-bold text-white font-mono tabular-nums">
                {data.risk.score}
                <span className="text-[10px] font-normal text-slate-400">/100</span>
              </span>
            </div>
            <div className="rounded-xl bg-[#050811]/80 border border-white/[0.07] px-2.5 py-2">
              <span className="text-[10px] text-slate-400 block">Bilan 7j</span>
              {wxUnavailable ? (
                <span className="inline-flex items-center mt-0.5 px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/10 text-[10.5px] font-mono text-slate-300">
                  N/A
                </span>
              ) : (
                <span
                  className={`text-sm font-bold font-mono tabular-nums ${
                    net7d < -10 ? 'text-rose-300' : net7d < 0 ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {net7d > 0 ? '+' : ''}
                  {net7d} mm
                </span>
              )}
            </div>
            <div className="rounded-xl bg-[#050811]/80 border border-white/[0.07] px-2.5 py-2">
              <span className="text-[10px] text-slate-400 block">Sol racinaire</span>
              {rootDisplay === 'N/A' ? (
                <span className="inline-flex items-center mt-0.5 px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/10 text-[10.5px] font-mono text-slate-300">
                  N/A
                </span>
              ) : (
                <span className="text-sm font-bold text-emerald-300 font-mono tabular-nums">
                  {rootDisplay}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Distinct Sequentially Numbered Cards (1, 2, 3...) */}
        {mobileSections.length > 0 ? (
          <div className="space-y-2.5">
            {mobileSections.map((sec, idx) => (
              <article
                key={`${sec.number}-${sec.title}`}
                data-testid={`mobile-brief-section-${sec.number}`}
                className="spatial-card rounded-2xl p-3.5 space-y-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className={`min-w-[26px] h-6 px-1.5 rounded-lg border text-xs font-mono font-bold tabular-nums inline-flex items-center justify-center shrink-0 mt-0.5 ${
                      SECTION_ACCENTS[idx % SECTION_ACCENTS.length]
                    }`}
                  >
                    {sec.number}.
                  </span>
                  <h3 className="text-[13px] font-bold text-white leading-snug flex-1 min-w-0 pt-0.5">
                    {sec.title}
                  </h3>
                </div>

                {sec.body && (
                  <p className="text-[12.5px] text-slate-200 leading-relaxed pl-0.5">
                    {sec.body}
                  </p>
                )}

                {sec.bullets.length > 0 && (
                  <ul className="space-y-2 pt-0.5">
                    {sec.bullets.map((bullet, bIdx) => (
                      <li
                        key={bIdx}
                        className="flex items-start gap-2 rounded-xl bg-[#050811]/70 border border-white/[0.06] px-2.5 py-2 text-[12px] text-slate-200 leading-snug"
                      >
                        <MorphIcon
                          icon={CheckCircle2}
                          size={14}
                          className="text-emerald-400 shrink-0 mt-0.5"
                          reducedMotion="user"
                        />
                        <span className="flex-1 min-w-0">{bullet}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        ) : (
          <article className="spatial-card rounded-2xl p-3.5 text-xs text-slate-200 leading-relaxed">
            <ChatMarkdown content={sanitizeBriefProse(data.gemma_advisor.brief)} />
          </article>
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="gemma-heading" className="space-y-3.5">
      <article className="spatial-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
          <div className="min-w-0">
            <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1.5">
              <MorphIcon icon={Sparkles} size={13} reducedMotion="user" />
              Plan d&apos;Action Terrain
            </span>
            <h2 id="gemma-heading" className="text-sm font-bold text-white truncate mt-0.5">
              {data.location.name}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white/[0.05] text-slate-400">
              {data.gemma_advisor.engine.split(' ')[0]}
            </span>
            <button
              type="button"
              onClick={onReanalyze}
              disabled={isLoading}
              aria-label="Actualiser le briefing"
              className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white inline-flex items-center justify-center transition-colors disabled:opacity-50"
            >
              <MorphIcon icon={isLoading ? Loader2 : RefreshCw} size={13} className={isLoading ? 'animate-spin' : ''} reducedMotion="user" />
            </button>
          </div>
        </div>
        {wxUnavailable && (
          <div className="rounded-xl px-3 py-2 bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-100 flex items-center justify-between gap-2">
            <span>{data.weathernext.warning || 'Prévisions météo Open-Meteo indisponibles (HTTP 429).'}</span>
            {onRetryAnalysis && (
              <button
                type="button"
                onClick={onRetryAnalysis}
                className="h-6 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[10px] font-semibold shrink-0"
              >
                Réessayer
              </button>
            )}
          </div>
        )}
        <div className="text-xs text-slate-200 leading-relaxed">
          <ChatMarkdown content={data.gemma_advisor.brief} />
        </div>
      </article>
    </section>
  );
});
