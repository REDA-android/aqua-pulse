import React, { useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import { Sparkles, KeyRound, RefreshCw, Loader2, Eye, EyeOff } from 'lucide';
import { AnalysisResponse } from '../types';

interface Props {
  data: AnalysisResponse | null;
  gemmaKey: string;
  onSaveKey: (key: string) => void;
  onReanalyzeWithKey: () => void;
  isLoading: boolean;
}

export const GemmaBriefView: React.FC<Props> = ({
  data,
  gemmaKey,
  onSaveKey,
  onReanalyzeWithKey,
  isLoading,
}) => {
  const [draftKey, setDraftKey] = useState(gemmaKey);
  const [showKey, setShowKey] = useState(false);

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveKey(draftKey.trim());
    if (data) onReanalyzeWithKey();
  };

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
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white/[0.05] text-slate-400 shrink-0">
              {data.gemma_advisor.engine.split(' ')[0]}
            </span>
          </div>
          <div className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">
            {data.gemma_advisor.brief}
          </div>
        </article>
      )}

      {/* Optional Cloud API Key Configuration in clean <details> */}
      <details className="spatial-card rounded-2xl overflow-hidden">
        <summary className="px-3.5 py-3 text-xs font-medium text-slate-300 hover:text-white cursor-pointer flex items-center justify-between select-none list-none">
          <span className="flex items-center gap-2">
            <MorphIcon icon={KeyRound} size={14} className="text-sky-400" reducedMotion="user" />
            <span>Clé Google AI Studio (Gemma 3 Cloud)</span>
          </span>
          <span className="text-[10px] font-mono text-slate-500">{gemmaKey ? 'Configurée' : 'Optionnel'}</span>
        </summary>
        <form onSubmit={handleApply} className="p-3.5 pt-2 border-t border-white/[0.06] space-y-2.5 bg-[#060a14]">
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Entrez une clé gratuite <code>aistudio.google.com</code> pour activer <strong>gemma-3-27b-it</strong> dans le cloud.
          </p>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input
                id="gemma-api-key-input"
                name="gemma_api_key"
                type={showKey ? 'text' : 'password'}
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="AIzaSy..."
                aria-label="Clé API Google AI Studio"
                className="w-full h-9 pl-3 pr-9 rounded-xl bg-[#0a0f1c] border border-white/10 text-xs text-white placeholder-slate-500 focus:border-sky-400"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? 'Masquer la clé' : 'Afficher la clé'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400 hover:text-white"
              >
                <MorphIcon icon={showKey ? EyeOff : Eye} size={14} reducedMotion="user" />
              </button>
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="h-9 px-3.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <MorphIcon icon={isLoading ? Loader2 : RefreshCw} size={13} className={isLoading ? 'animate-spin' : ''} reducedMotion="user" />
              <span>Activer</span>
            </button>
          </div>
        </form>
      </details>
    </section>
  );
};
