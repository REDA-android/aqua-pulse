import React, { useMemo } from 'react';
import { MorphIcon } from 'morphicons/react';
import { Sparkles, RefreshCw, Loader2, AlertTriangle } from 'lucide';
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

const SECTION_NUM_COLORS = [
  'text-sky-400',
  'text-amber-300',
  'text-emerald-400',
];

export const GemmaBriefView: React.FC<Props> = React.memo(({
  data,
  analysisError = null,
  onRetryAnalysis,
  onReanalyze,
  isLoading,
  isPhone = false,
}) => {
  const structuredSections = useMemo(
    () => (data ? parseBriefSections(data.gemma_advisor.brief) : []),
    [data]
  );

  if (!data) {
    return (
      <section aria-labelledby="gemma-heading" className="space-y-3.5">
        {analysisError && (
          <div
            role="alert"
            className="orbis-section p-4 border-rose-400/35 bg-rose-950/25 space-y-2.5"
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
                className="w-full h-9 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
              >
                <MorphIcon icon={RefreshCw} size={13} reducedMotion="user" />
                <span>Réessayer</span>
              </button>
            )}
          </div>
        )}
        <div className="orbis-section p-6 text-center space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-sky-400/10 flex items-center justify-center mx-auto text-sky-300">
            <MorphIcon icon={Sparkles} size={18} strokeWidth={1.8} reducedMotion="user" />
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
  const net7d = data.weathernext.summary.net_water_balance_7d_mm;
  const rootWet = data.nasa_power.summary.latest_soil_wetness_root;
  const rootDisplay = rootWet !== null ? `${Math.round(rootWet * 100)}%` : 'N/A';

  return (
    <section
      aria-labelledby="gemma-heading"
      className={`space-y-3 ${isPhone ? 'pb-4' : ''}`}
      data-testid={isPhone ? 'mobile-brief-view' : 'desktop-brief-view'}
    >
      {/* Unified Header + Flush Hairline Key Figures Strip */}
      <div className="orbis-section overflow-hidden">
        <div className="flex items-center justify-between gap-2 p-3.5">
          <div className="min-w-0">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-sky-300 flex items-center gap-1.5">
              <MorphIcon icon={Sparkles} size={12} reducedMotion="user" />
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
            className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.04] hover:bg-white/[0.1] active:bg-white/15 text-slate-300 hover:text-white inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-50"
          >
            <MorphIcon
              icon={isLoading ? Loader2 : RefreshCw}
              size={14}
              className={isLoading ? 'animate-spin' : ''}
              reducedMotion="user"
            />
          </button>
        </div>

        <div className="orbis-inset-strip grid grid-cols-3 divide-x divide-white/[0.07]">
          <div className="px-3 py-2.5">
            <span className="text-[10px] text-slate-400 block">Score risque</span>
            <span className="text-sm font-bold text-white font-mono tabular-nums">
              {data.risk.score}
              <span className="text-[10px] font-normal text-slate-400">/100</span>
            </span>
          </div>
          <div className="px-3 py-2.5">
            <span className="text-[10px] text-slate-400 block">Bilan 7j</span>
            {wxUnavailable ? (
              <span className="text-xs font-mono text-slate-500">N/A</span>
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
          <div className="px-3 py-2.5">
            <span className="text-[10px] text-slate-400 block">Sol racinaire</span>
            {rootDisplay === 'N/A' ? (
              <span className="text-xs font-mono text-slate-500">N/A</span>
            ) : (
              <span className="text-sm font-bold text-sky-300 font-mono tabular-nums">
                {rootDisplay}
              </span>
            )}
          </div>
        </div>

        {wxUnavailable && (
          <div className="orbis-inset-strip px-3.5 py-2 text-[11px] text-amber-200 flex items-center justify-between gap-2">
            <span>{data.weathernext.warning || 'Prévisions météo temporairement indisponibles.'}</span>
            {onRetryAnalysis && (
              <button
                type="button"
                onClick={onRetryAnalysis}
                className="text-[10.5px] font-semibold text-amber-300 hover:text-amber-200 underline shrink-0"
              >
                Réessayer
              </button>
            )}
          </div>
        )}
      </div>

      {/* Distinct Sequentially Numbered Sections (01, 02, 03...) */}
      {structuredSections.length > 0 ? (
        <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
          {structuredSections.map((sec, idx) => (
            <article
              key={`${sec.number}-${sec.title}`}
              data-testid={isPhone ? `mobile-brief-section-${sec.number}` : `brief-section-${sec.number}`}
              className="p-3.5 space-y-2.5"
            >
              <div className="flex items-baseline gap-2.5">
                <span
                  className={`text-xs font-mono font-bold tabular-nums shrink-0 ${
                    SECTION_NUM_COLORS[idx % SECTION_NUM_COLORS.length]
                  }`}
                >
                  {String(sec.number).padStart(2, '0')}
                </span>
                <h3 className="text-[13px] font-bold text-white leading-snug flex-1 min-w-0">
                  {sec.title}
                </h3>
              </div>

              {sec.body && (
                <p className="text-[12.5px] text-slate-200 leading-relaxed">
                  {sec.body}
                </p>
              )}

              {sec.bullets.length > 0 && (
                <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  {sec.bullets.map((bullet, bIdx) => (
                    <li
                      key={bIdx}
                      className="flex items-start gap-2.5 py-2 text-[12px] text-slate-200 leading-snug"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-400/80 shrink-0 mt-1.5" />
                      <span className="flex-1 min-w-0">{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </div>
      ) : (
        <article className="orbis-section p-3.5 text-xs text-slate-200 leading-relaxed">
          <ChatMarkdown content={sanitizeBriefProse(data.gemma_advisor.brief)} />
        </article>
      )}
    </section>
  );
});
