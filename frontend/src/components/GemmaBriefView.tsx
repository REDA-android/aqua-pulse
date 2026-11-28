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
    <section aria-labelledby="gemma-heading" className="space-y-4">
      <form onSubmit={handleApply} className="glass-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-cyan-400">
          <MorphIcon icon={KeyRound} size={16} reducedMotion="user" />
          <h2 id="gemma-heading" className="text-sm font-extrabold text-white">
            Google DeepMind Gemma 3 Cloud (Mobile-Ready)
          </h2>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Fonctionne 100% dans le cloud sans Ollama local. Entrez une clé gratuite Google AI Studio (<code>aistudio.google.com</code>) pour activer <strong>gemma-3-27b-it</strong> sur téléphone.
        </p>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              id="gemma-api-key-input"
              name="gemma_api_key"
              type={showKey ? 'text' : 'password'}
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="Clé API Google AI Studio (optionnelle)..."
              aria-label="Clé API Google AI Studio pour Gemma 3 Cloud"
              className="w-full min-h-[48px] pl-3 pr-10 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              aria-label={showKey ? 'Masquer la clé API' : 'Afficher la clé API'}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white"
            >
              <MorphIcon icon={showKey ? EyeOff : Eye} size={15} reducedMotion="user" />
            </button>
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 hover:brightness-110 disabled:opacity-50"
          >
            <MorphIcon icon={isLoading ? Loader2 : RefreshCw} size={15} className={isLoading ? 'animate-spin' : ''} reducedMotion="user" />
            <span>Activer</span>
          </button>
        </div>
      </form>

      {!data ? (
        <div className="glass-card rounded-2xl p-8 text-center space-y-2">
          <MorphIcon icon={Sparkles} size={36} className="text-slate-500 mx-auto" reducedMotion="user" />
          <h3 className="text-base font-bold text-white">Briefing terrain en attente</h3>
          <p className="text-xs text-slate-400">
            Sélectionnez une coordonnée GPS dans l'onglet <strong>Carte</strong> pour générer le plan d'action basé sur NASA POWER + WeatherNext.
          </p>
        </div>
      ) : (
        <article className="glass-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <span className="text-xs font-extrabold text-emerald-400 flex items-center gap-1.5">
              <MorphIcon icon={Sparkles} size={15} reducedMotion="user" />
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
