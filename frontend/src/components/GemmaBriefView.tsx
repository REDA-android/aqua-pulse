import React from 'react';
import { MorphIcon } from 'morphicons/react';
import { Sparkles, RefreshCw, Loader2 } from 'lucide';
import { AnalysisResponse } from '../types';
import { ChatMarkdown } from './ChatMarkdown';

interface Props {
  data: AnalysisResponse | null;
  onReanalyze: () => void;
  isLoading: boolean;
}

export const GemmaBriefView: React.FC<Props> = React.memo(({
  data,
  onReanalyze,
  isLoading,
}) => {
  return (
    <section aria-labelledby="gemma-heading" className="space-y-3.5">
      {!data ? (
        <div className="py-8 px-4 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center mx-auto text-slate-400">
            <MorphIcon icon={Sparkles} size={22} strokeWidth={1.8} reducedMotion="user" />
          </div>
          <h2 id="gemma-heading" className="text-sm font-bold text-white">
            Briefing Gemma 3 en attente
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed max-w-[260px] mx-auto">
            Sélectionnez une coordonnée sur la carte pour générer le plan d'action hydrique basé sur NASA POWER & WeatherNext.
          </p>
        </div>
      ) : (
        <article className="spatial-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1.5">
                <MorphIcon icon={Sparkles} size={13} reducedMotion="user" />
                Plan d'Action Terrain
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
          <div className="text-xs text-slate-200 leading-relaxed">
            <ChatMarkdown content={data.gemma_advisor.brief} />
          </div>
        </article>
      )}
    </section>
  );
});
