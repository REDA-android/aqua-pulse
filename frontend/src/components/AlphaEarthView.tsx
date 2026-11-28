import React, { useState } from 'react';
import { AnalysisResponse } from '../types';
import { Layers, Copy, Check, ExternalLink, Satellite } from 'lucide-react';

interface Props {
  data: AnalysisResponse | null;
}

export const AlphaEarthView: React.FC<Props> = ({ data }) => {
  const [copied, setCopied] = useState(false);

  if (!data) {
    return (
      <section aria-labelledby="empty-ae-heading" className="rounded-2xl bg-slate-900/60 border border-slate-800 p-8 text-center space-y-2">
        <Layers className="w-10 h-10 text-slate-500 mx-auto" aria-hidden="true" />
        <h2 id="empty-ae-heading" className="text-base font-bold text-white">
          AlphaEarth Foundations 64D en attente
        </h2>
        <p className="text-xs text-slate-400">
          Choisissez une zone dans l'onglet <strong>Carte</strong> pour générer l'analyse satellitaire 64D Google Earth Engine.
        </p>
      </section>
    );
  }

  const { alphaearth_gee, location } = data;

  const handleCopy = () => {
    navigator.clipboard.writeText(alphaearth_gee.gee_editor_script);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section aria-labelledby="ae-heading" className="space-y-4">
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Satellite className="w-3.5 h-3.5" aria-hidden="true" />
              Google DeepMind AlphaEarth Foundations
            </span>
            <h2 id="ae-heading" className="text-base font-bold text-white mt-1">
              Embeddings Satellitaires 64D ({alphaearth_gee.years.join(' → ')})
            </h2>
          </div>
          <span
            className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${
              alphaearth_gee.mode === 'live_gee'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
            }`}
          >
            {alphaearth_gee.mode === 'live_gee' ? 'LIVE GEE' : 'GEE EDITOR PRÊT'}
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{alphaearth_gee.status_message}</p>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Dataset GEE Officiel</span>
            <span className="font-mono text-cyan-300 font-semibold break-all text-[11px]">
              {alphaearth_gee.dataset_id}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Dérive Cosinus 64D</span>
            <span className="font-mono text-white font-bold text-base">
              {alphaearth_gee.mean_cosine_drift !== null
                ? alphaearth_gee.mean_cosine_drift.toFixed(4)
                : 'Via GEE Editor'}
            </span>
          </div>
        </div>
      </div>

      {/* GEE Code Editor Script Box */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-white">
            Script GEE Editor — {location.name}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copier le script Google Earth Engine"
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 hover:bg-cyan-400"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copié !' : 'Copier script'}</span>
            </button>
            <a
              href="https://code.earthengine.google.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 border border-slate-700 font-semibold text-xs flex items-center gap-1.5 hover:bg-slate-700"
            >
              <span>Ouvrir GEE</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
        <pre className="p-4 text-[11px] font-mono text-emerald-200 bg-slate-950 overflow-x-auto leading-relaxed max-h-[340px]">
          <code>{alphaearth_gee.gee_editor_script}</code>
        </pre>
      </div>
    </section>
  );
};
