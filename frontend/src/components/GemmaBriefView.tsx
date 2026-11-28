import React, { useState } from 'react';
import { AnalysisResponse } from '../types';
import { Sparkles, KeyRound, RefreshCw, Loader2 } from 'lucide-react';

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

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveKey(draftKey.trim());
    if (data) {
      onReanalyzeWithKey();
    }
  };

  return (
    <section aria-labelledby="gemma-heading" className="space-y-4">
      {/* Cloud Gemma 3 API Key Config (No Local Ollama Needed) */}
      <form onSubmit={handleApply} className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
        <div className="flex items-center gap-2 text-cyan-400">
          <KeyRound className="w-4 h-4" aria-hidden="true" />
          <h2 id="gemma-heading" className="text-sm font-bold text-white">
            Google DeepMind Gemma 3 Cloud (Mobile-Ready)
          </h2>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Fonctionne 100% dans le cloud sans Ollama local. Entrez votre clé gratuite Google AI Studio (<code>aistudio.google.com</code>) pour activer <strong>gemma-3-27b-it</strong> sur téléphone.
        </p>
        <div className="flex gap-2">
          <input
            id="gemma-api-key-input"
            name="gemma_api_key"
            type="password"
            value={draftKey}
            onChange={(e) => setDraftKey(e.target.value)}
            placeholder="Clé API Google AI Studio (optionnelle)..."
            aria-label="Clé API Google AI Studio pour Gemma 3 Cloud"
            className="flex-1 min-h-[48px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500"
          />
          <button
            type="submit"
            disabled={isLoading}
            className="min-h-[48px] px-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-400 disabled:opacity-50"
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            <span>Activer</span>
          </button>
        </div>
      </form>

      {/* Brief Output */}
      {!data ? (
        <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-8 text-center space-y-2">
          <Sparkles className="w-10 h-10 text-slate-500 mx-auto" aria-hidden="true" />
          <h3 className="text-base font-bold text-white">Briefing terrain en attente</h3>
          <p className="text-xs text-slate-400">
            Sélectionnez une coordonnée GPS dans l'onglet <strong>Carte</strong> pour générer les recommandations basées sur les données NASA + WeatherNext.
          </p>
        </div>
      ) : (
        <article className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              Plan d'Action Terrain — {data.location.name}
            </span>
          </div>
          <p className="text-[11px] font-mono text-slate-400">Moteur : {data.gemma_advisor.engine}</p>
          <div className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">
            {data.gemma_advisor.brief}
          </div>
        </article>
      )}
    </section>
  );
};
