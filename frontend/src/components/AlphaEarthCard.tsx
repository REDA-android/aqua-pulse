import React, { useState } from 'react';
import { Button, Spinner } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  Globe,
  Layers,
  Play,
  Radar,
  Sparkles,
} from 'lucide';
import type {
  AlphaEarthAnalysisMode,
  AlphaEarthLiveResult,
  GeeCloudState,
} from '../types';
import { AnimatedNumber } from './ui/AnimatedNumber';

const ALPHAEARTH_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025] as const;

const RGB_PRESETS: Array<{
  id: string;
  label: string;
  bands: [string, string, string];
}> = [
  { id: 'landscape', label: 'Paysages (A01·A16·A09)', bands: ['A01', 'A16', 'A09'] },
  { id: 'hydro', label: 'Hydrologie (A04·A12·A28)', bands: ['A04', 'A12', 'A28'] },
  { id: 'agro', label: 'Cultures (A07·A21·A33)', bands: ['A07', 'A21', 'A33'] },
];

export interface AlphaEarthRequestOptions {
  mode: AlphaEarthAnalysisMode;
  yearStart: number;
  yearEnd: number;
  bands: [string, string, string];
  projectId: string;
}

interface Props {
  geeCloud: GeeCloudState;
  mapCenter: { lat: number; lon: number };
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  alphaEarthResult: AlphaEarthLiveResult | null;
  alphaEarthLoading: boolean;
  alphaEarthError: string | null;
  onUpdateGeeProjectId: (projectId: string) => void;
  onConnectGeeOAuth: (projectId: string) => Promise<void>;
  onDisconnectGeeOAuth: () => void;
  onRunAlphaEarth: (opts: AlphaEarthRequestOptions) => Promise<void>;
}

const DRIFT_TEXT: Record<string, string> = {
  stable: 'text-emerald-300',
  moderate: 'text-sky-300',
  high: 'text-amber-300',
  critical: 'text-rose-300',
  unavailable: 'text-slate-400',
};

export const AlphaEarthCard: React.FC<Props> = ({
  geeCloud,
  mapCenter,
  selectedCoords,
  alphaEarthResult,
  alphaEarthLoading,
  alphaEarthError,
  onRunAlphaEarth,
}) => {
  const [mode, setMode] = useState<AlphaEarthAnalysisMode>('rgb');
  const [yearStart, setYearStart] = useState<number>(2023);
  const [yearEnd, setYearEnd] = useState<number>(2024);
  const [rgbPresetId, setRgbPresetId] = useState<string>('landscape');

  const activePreset = RGB_PRESETS.find((p) => p.id === rgbPresetId) ?? RGB_PRESETS[0];
  const targetPoint = selectedCoords ?? mapCenter;

  const handleExecute = () => {
    void onRunAlphaEarth({
      mode,
      yearStart,
      yearEnd,
      bands: activePreset.bands,
      projectId: geeCloud.projectId,
    });
  };

  return (
    <div
      className="orbis-section overflow-hidden"
      aria-labelledby="alphaearth-heading"
    >
      <div className="p-3.5 space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3
              id="alphaearth-heading"
              className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 flex items-center gap-1.5"
            >
              <MorphIcon
                icon={mode === 'similarity' ? Radar : mode === 'drift' ? Layers : Globe}
                size={13}
                spring="smooth"
                className="text-sky-400 shrink-0"
                reducedMotion="user"
              />
              <span className="truncate">AlphaEarth Foundations 64D</span>
            </h3>
            <p className="text-[10px] font-mono text-slate-500 truncate mt-0.5">
              GOOGLE/SATELLITE_EMBEDDING/V1 · 10 m
            </p>
          </div>

          <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-slate-300 shrink-0">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                geeCloud.connected ? 'bg-emerald-400' : 'bg-sky-400'
              }`}
              aria-hidden="true"
            />
            {geeCloud.connected
              ? geeCloud.mode === 'service_account'
                ? 'GEE Serveur'
                : 'GEE Cloud'
              : 'Open Data'}
          </span>
        </div>

        {/* 3 Planetary Analysis Modes */}
        <div
          role="radiogroup"
          aria-label="Mode d'analyse AlphaEarth 64D"
          className="grid grid-cols-3 gap-0.5 p-1 rounded-xl bg-white/[0.03] border border-white/[0.07]"
        >
          {(
            [
              { value: 'rgb', label: 'RGB 64D' },
              { value: 'drift', label: 'Dérive' },
              { value: 'similarity', label: 'Similarité' },
            ] as const
          ).map((item) => {
            const active = mode === item.value;
            return (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setMode(item.value)}
                className={`h-7 px-2 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white/[0.1] text-sky-300'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Mode-Specific Controls */}
        {mode === 'rgb' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">Combinaison spectrale 64D</span>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span>Année</span>
                <select
                  aria-label="Année AlphaEarth Empreinte RGB"
                  value={yearEnd}
                  onChange={(e) => setYearEnd(Number(e.target.value))}
                  className="h-7 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] font-mono text-[11px] text-white focus:border-sky-400/60 focus:outline-none"
                >
                  {ALPHAEARTH_YEARS.map((y) => (
                    <option key={y} value={y} className="bg-[#0a1222]">
                      {y}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div
              className="-mx-3.5 border-t border-white/[0.07] divide-y divide-white/[0.07]"
              role="group"
              aria-label="Préréglages bandes AlphaEarth RGB"
            >
              {RGB_PRESETS.map((preset) => {
                const active = preset.id === rgbPresetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setRgbPresetId(preset.id)}
                    className={`w-full px-3.5 py-2 text-left text-[11px] font-medium transition-colors flex items-center justify-between ${
                      active
                        ? 'bg-sky-400/[0.09] text-sky-200'
                        : 'bg-transparent text-slate-300 hover:bg-white/[0.03]'
                    }`}
                  >
                    <span>{preset.label}</span>
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {preset.bands.join('/')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {mode === 'drift' && (
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[10px] text-slate-400">Année référence (A)</span>
              <select
                aria-label="Année de départ pour la dérive AlphaEarth"
                value={yearStart}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setYearStart(next);
                  if (next >= yearEnd) {
                    setYearEnd(Math.min(2025, next + 1));
                  }
                }}
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.09] font-mono text-[11px] text-white focus:border-sky-400/60 focus:outline-none"
              >
                {ALPHAEARTH_YEARS.slice(0, -1).map((y) => (
                  <option key={y} value={y} className="bg-[#0a1222]">
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-slate-400">Année cible (B)</span>
              <select
                aria-label="Année cible pour la dérive AlphaEarth"
                value={yearEnd}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setYearEnd(next);
                  if (next <= yearStart) {
                    setYearStart(Math.max(2017, next - 1));
                  }
                }}
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.09] font-mono text-[11px] text-white focus:border-sky-400/60 focus:outline-none"
              >
                {ALPHAEARTH_YEARS.slice(1).map((y) => (
                  <option key={y} value={y} className="bg-[#0a1222]">
                    {y}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {mode === 'similarity' && (
          <div className="py-2 border-y border-white/[0.07] flex items-center justify-between gap-2 text-[11px]">
            <div className="min-w-0">
              <div className="text-slate-200 font-medium flex items-center gap-1.5">
                <MorphIcon icon={Radar} size={13} className="text-sky-400 shrink-0" reducedMotion="user" />
                <span className="truncate">
                  Cible : {selectedCoords?.name || `${targetPoint.lat.toFixed(3)}°, ${targetPoint.lon.toFixed(3)}°`}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Surligne les pixels 10 m au profil 64D identique.
              </p>
            </div>
            <select
              aria-label="Année pour la recherche de similarité AlphaEarth"
              value={yearEnd}
              onChange={(e) => setYearEnd(Number(e.target.value))}
              className="h-7 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] font-mono text-[11px] text-white shrink-0"
            >
              {ALPHAEARTH_YEARS.map((y) => (
                <option key={y} value={y} className="bg-[#0a1222]">
                  {y}
                </option>
              ))}
            </select>
          </div>
        )}

        {alphaEarthError && (
          <p className="text-[11px] text-rose-300 leading-snug">
            {alphaEarthError}
          </p>
        )}
      </div>

      {/* Flush Primary Compute Action */}
      <div className="orbis-inset-strip">
        <Button
          type="button"
          size="md"
          variant="glass"
          tint="#38bdf8"
          loading={alphaEarthLoading}
          onClick={handleExecute}
          aria-label="Calculer et afficher AlphaEarth 64D sur la carte"
          icon={
            alphaEarthLoading ? (
              <Spinner size="sm" className="text-sky-300" />
            ) : (
              <MorphIcon
                icon={mode === 'similarity' ? Sparkles : mode === 'drift' ? Layers : Play}
                size={13}
                strokeWidth={2.2}
                spring="snappy"
                className="text-sky-300"
                reducedMotion="user"
              />
            )
          }
          className="w-full aq-glisse-btn !rounded-none !border-0"
        >
          {alphaEarthLoading
            ? 'Calcul AlphaEarth 64D en cours...'
            : mode === 'rgb'
            ? `Afficher Empreinte RGB ${yearEnd} (10 m)`
            : mode === 'drift'
            ? `Calculer Dérive ${yearStart}→${yearEnd} (10 m)`
            : `Trouver Zones Similaires (${yearEnd})`}
        </Button>
      </div>

      {/* Live 64D Analytical Readout & Fingerprint Sparkline */}
      {alphaEarthResult && (
        <div className="orbis-inset-strip -mx-3.5 px-3.5 pt-2.5 pb-0.5 space-y-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-emerald-300 truncate">
              {alphaEarthResult.gee_execution.layer_name}
            </span>
            <span className="font-mono text-[10px] text-slate-500 shrink-0 tabular-nums">
              {alphaEarthResult.latency_ms} ms
            </span>
          </div>

          {alphaEarthResult.mode === 'drift' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[10.5px] font-semibold uppercase tracking-wider ${
                    DRIFT_TEXT[alphaEarthResult.drift_classification.level] || DRIFT_TEXT.unavailable
                  }`}
                >
                  {alphaEarthResult.drift_classification.label}
                </span>
                <span className="font-mono text-white font-semibold tabular-nums">
                  Moy. {alphaEarthResult.mean_cosine_drift?.toFixed(3) ?? '—'} · P90{' '}
                  {alphaEarthResult.p90_cosine_drift?.toFixed(3) ?? '—'}
                </span>
              </div>
              <p className="text-[10.5px] text-slate-400 leading-snug">
                {alphaEarthResult.drift_classification.summary}
              </p>
            </div>
          )}

          {alphaEarthResult.mode === 'similarity' && alphaEarthResult.similarity_mean !== null && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Similarité cosinus locale</span>
              <span className="font-mono text-cyan-300 font-bold tabular-nums">
                <AnimatedNumber value={Math.round(alphaEarthResult.similarity_mean * 100)} suffix=" %" />
              </span>
            </div>
          )}

          {alphaEarthResult.vector_summary.validBandCount > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span>Signature locale 64D (A00–A63)</span>
                <span className="font-mono text-slate-300 tabular-nums">
                  ‖v‖₂ = {alphaEarthResult.vector_summary.l2Norm.toFixed(2)}
                </span>
              </div>
              <div
                className="h-9 rounded-lg bg-[#050811]/70 border border-white/[0.07] px-1.5 py-1 flex items-center gap-[1px]"
                aria-label="Profil vectoriel AlphaEarth 64 dimensions"
              >
                {alphaEarthResult.vector_summary.values64.map((v, idx) => {
                  const clamped = Math.max(-0.4, Math.min(0.4, v));
                  const pct = Math.max(8, Math.round((Math.abs(clamped) / 0.4) * 100));
                  const positive = clamped >= 0;
                  return (
                    <div
                      key={idx}
                      title={`A${String(idx).padStart(2, '0')}: ${v.toFixed(3)}`}
                      className="flex-1 h-full flex flex-col justify-center"
                    >
                      <div
                        className={`w-full rounded-[1px] ${
                          positive ? 'bg-cyan-400/85' : 'bg-amber-400/80'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-slate-300 tabular-nums">
                {alphaEarthResult.vector_summary.topDimensions.slice(0, 4).map((dim) => (
                  <span key={dim.band}>
                    {dim.band}: {dim.value >= 0 ? '+' : ''}
                    {dim.value.toFixed(2)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
