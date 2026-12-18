import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Scale, Sparkles } from 'lucide-react';
import { evaluateDecision } from '../services/api';
import { AnalysisResponse, DecisionEvaluationResponse } from '../types';

interface Props {
  analysis: AnalysisResponse | null;
}

type PresetMode = 'hydric_triage' | 'scientific_relevance' | 'custom';

export const DecisionTriagePanel: React.FC<Props> = React.memo(({ analysis }) => {
  const [preset, setPreset] = useState<PresetMode>('hydric_triage');
  const [customType, setCustomType] = useState<'noul' | 'choice' | 'score'>('noul');
  const [customQuestion, setCustomQuestion] = useState(
    'Ce scénario nécessite-t-il une intervention géotechnique ou environnementale immédiate ?'
  );
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DecisionEvaluationResponse | null>(null);

  const telemetrySummary = useMemo(() => {
    if (!analysis) return '';
    const wet =
      analysis.nasa_power.summary.mean_soil_wetness_root != null
        ? `${Math.round(analysis.nasa_power.summary.mean_soil_wetness_root * 100)}%`
        : 'N/A';
    return [
      `Zone: ${analysis.location.name} (${analysis.location.latitude.toFixed(3)}, ${analysis.location.longitude.toFixed(3)})`,
      `Indice terrain & aléas: ${analysis.risk.score}/100 (${analysis.risk.label})`,
      `Humidité racinaire moyenne 30j (NASA POWER): ${wet}`,
      `Précipitations cumulées 30j: ${analysis.nasa_power.summary.total_precip_30d_mm} mm`,
      `Bilan eau-sol prévu 7j (WeatherNext): ${analysis.weathernext.summary.net_water_balance_7d_mm} mm`,
      `Température max 7j: ${analysis.weathernext.summary.max_temp_7d_c ?? 'N/A'} °C`,
    ].join('\n');
  }, [analysis]);

  useEffect(() => {
    if (preset === 'hydric_triage' && telemetrySummary && !inputText.trim()) {
      setInputText(telemetrySummary);
    }
  }, [preset, telemetrySummary, inputText]);

  const handleLoadTelemetry = () => {
    if (telemetrySummary) setInputText(telemetrySummary);
  };

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await evaluateDecision({
        preset,
        inputText: inputText.trim(),
        customQuestion: preset === 'custom' ? customQuestion.trim() : undefined,
        customType: preset === 'custom' ? customType : undefined,
      });
      setResult(res);
    } catch (err: any) {
      setError(err?.message || 'Évaluation Decisions indisponible.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3 overflow-y-auto scroller pr-0.5">
      <form onSubmit={handleEvaluate} className="spatial-card rounded-2xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-white inline-flex items-center gap-1.5">
            <Scale size={14} className="text-indigo-400" />
            <span>Triage Calibré (Decisions API)</span>
          </h3>
          <span className="text-[10px] font-mono text-indigo-300">gemini-decision-1</span>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {[
            { id: 'hydric_triage' as const, label: 'Triage Terrain' },
            { id: 'scientific_relevance' as const, label: 'Rigueur Sci.' },
            { id: 'custom' as const, label: 'Critère Libre' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPreset(item.id);
                if (item.id === 'hydric_triage' && telemetrySummary) {
                  setInputText(telemetrySummary);
                }
              }}
              className={`h-8 px-1.5 rounded-lg text-[10.5px] font-semibold border transition-colors ${
                preset === item.id
                  ? 'bg-indigo-400/20 text-indigo-200 border-indigo-400/45'
                  : 'bg-[#050811] text-slate-400 border-white/[0.08] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-1">
              {(['noul', 'choice', 'score'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setCustomType(t)}
                  className={`h-7 rounded-lg text-[10px] font-mono uppercase border ${
                    customType === t
                      ? 'bg-sky-400/20 text-sky-200 border-sky-400/40'
                      : 'bg-[#050811] text-slate-400 border-white/[0.08]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder="Question d’évaluation binaire ou rubric..."
              className="w-full h-9 px-3 rounded-xl bg-[#050811] border border-white/10 text-xs text-white placeholder-slate-500 focus:border-indigo-400/60 focus:outline-none"
            />
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-mono text-slate-400">
              Données ou texte à évaluer
            </label>
            {telemetrySummary && (
              <button
                type="button"
                onClick={handleLoadTelemetry}
                className="text-[10px] text-sky-300 hover:underline font-medium"
              >
                Charger télémétrie active
              </button>
            )}
          </div>
          <textarea
            rows={4}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Collez un résumé d’article, un bulletin météo ou cliquez sur « Charger télémétrie active »..."
            className="w-full p-2.5 rounded-xl bg-[#050811] border border-white/10 text-xs text-white placeholder-slate-500 focus:border-indigo-400/60 focus:outline-none scroller"
          />
        </div>

        <button
          type="submit"
          disabled={!inputText.trim() || loading}
          className="w-full h-9 rounded-xl bg-indigo-400 hover:bg-indigo-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          <span>Calculer les scores calibrés</span>
        </button>
      </form>

      {error && (
        <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
          {error}
        </p>
      )}

      {result && (
        <div className="spatial-card rounded-2xl p-3 space-y-2.5">
          <div className="flex items-center justify-between text-[10.5px] font-mono text-indigo-300">
            <span>Résultat ({result.preset})</span>
            <span>{result.model}</span>
          </div>

          <div className="space-y-2">
            {Object.entries(result.answers).map(([key, val]: [string, any]) => {
              const prob =
                typeof val?.noul === 'number'
                  ? Math.round(val.noul * 100)
                  : typeof val?.score === 'number'
                  ? Math.round((val.score / 4) * 100)
                  : null;
              const conf =
                typeof val?.confidence === 'number' ? Math.round(val.confidence * 100) : null;
              return (
                <div
                  key={key}
                  className="p-2.5 rounded-xl bg-[#050811] border border-white/[0.07] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-slate-300 truncate">{key}</span>
                    <span className="font-mono font-bold text-white tabular-nums shrink-0">
                      {val?.choice
                        ? `Choix ${val.choice}`
                        : typeof val?.score === 'number'
                        ? `Niveau ${(val.score + 1).toFixed(1)} / 5`
                        : prob !== null
                        ? `${prob}% OUI`
                        : '—'}
                    </span>
                  </div>

                  {prob !== null && (
                    <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-400"
                        style={{ width: `${Math.max(4, Math.min(100, prob))}%` }}
                      />
                    </div>
                  )}

                  {conf !== null && (
                    <p className="text-[10px] font-mono text-slate-400 tabular-nums">
                      Confiance calibrée : {conf}%
                    </p>
                  )}

                  {val?.choiceScores && typeof val.choiceScores === 'object' && (
                    <div className="grid grid-cols-2 gap-1 pt-1">
                      {Object.entries(val.choiceScores).map(([optKey, optScore]) => (
                        <div
                          key={optKey}
                          className="flex items-center justify-between px-2 py-1 rounded bg-white/[0.04] text-[10px] font-mono tabular-nums"
                        >
                          <span className="text-slate-400">{optKey}</span>
                          <span className="text-sky-300">
                            {Math.round(Number(optScore) * 100)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
