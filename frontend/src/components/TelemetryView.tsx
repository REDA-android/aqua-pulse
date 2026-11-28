import React from 'react';
import { AnalysisResponse } from '../types';
import { Droplets, Flame, Wind, CloudRain, Activity, Gauge } from 'lucide-react';

interface Props {
  data: AnalysisResponse | null;
}

export const TelemetryView: React.FC<Props> = ({ data }) => {
  if (!data) {
    return (
      <section aria-labelledby="empty-telemetry-heading" className="rounded-2xl bg-slate-900/60 border border-slate-800 p-8 text-center space-y-2">
        <Gauge className="w-10 h-10 text-slate-500 mx-auto" aria-hidden="true" />
        <h2 id="empty-telemetry-heading" className="text-base font-bold text-white">
          Aucune télémétrie chargée
        </h2>
        <p className="text-xs text-slate-400">
          Sélectionnez d'abord un point GPS réel dans l'onglet <strong>Carte</strong> pour interroger NASA POWER et WeatherNext.
        </p>
      </section>
    );
  }

  const { risk, nasa_power, weathernext, location } = data;

  const badgeStyle =
    risk.level === 'CRITICAL'
      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
      : risk.level === 'HIGH'
      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
      : risk.level === 'MODERATE'
      ? 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40'
      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';

  const strokeColor =
    risk.level === 'CRITICAL'
      ? '#fb7185'
      : risk.level === 'HIGH'
      ? '#fbbf24'
      : risk.level === 'MODERATE'
      ? '#facc15'
      : '#34d399';

  const circumference = 2 * Math.PI * 44;
  const dashOffset = circumference * (1 - risk.score / 100);

  // Build real SVG polyline for NASA 30-day root soil wetness
  const soilSeries = nasa_power.series.filter((p) => p.soil_wetness_root !== null);
  const svgPoints = soilSeries
    .map((p, idx) => {
      const x = soilSeries.length > 1 ? (idx / (soilSeries.length - 1)) * 280 : 140;
      const y = 76 - Math.max(0, Math.min(1, p.soil_wetness_root ?? 0)) * 68;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <section aria-labelledby="telemetry-heading" className="space-y-4">
      {/* Main Risk Gauge Card */}
      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 flex items-center gap-4">
        <div className="relative w-24 h-24 shrink-0">
          <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden="true">
            <circle cx="50" cy="50" r="44" fill="none" stroke="#1e293b" strokeWidth="9" />
            <circle
              cx="50"
              cy="50"
              r="44"
              fill="none"
              stroke={strokeColor}
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-xl font-black text-white">{risk.score}</span>
            <span className="text-[10px] text-slate-400">/100</span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${badgeStyle}`}>
            {risk.label}
          </span>
          <h2 id="telemetry-heading" className="text-base font-bold text-white truncate">
            {location.name}
          </h2>
          <p className="text-[11px] font-mono text-slate-400">
            {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}° • Alt. {weathernext.elevation_m ?? '—'} m
          </p>
        </div>
      </div>

      {/* 4 Real KPI Cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-1">
          <div className="flex items-center gap-1.5 text-cyan-400 text-xs font-semibold">
            <Droplets className="w-4 h-4" aria-hidden="true" />
            <span>Bilan Eau 7j</span>
          </div>
          <p className="text-xl font-black text-white">
            {weathernext.summary.net_water_balance_7d_mm > 0 ? '+' : ''}
            {weathernext.summary.net_water_balance_7d_mm} mm
          </p>
          <p className="text-[11px] text-slate-400">
            Pluie {weathernext.summary.total_precip_7d_mm} − ET0 {weathernext.summary.total_et0_7d_mm} mm
          </p>
        </div>

        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-1">
          <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-semibold">
            <Activity className="w-4 h-4" aria-hidden="true" />
            <span>Sol Racinaire</span>
          </div>
          <p className="text-xl font-black text-white">
            {nasa_power.summary.latest_soil_wetness_root !== null
              ? `${Math.round(nasa_power.summary.latest_soil_wetness_root * 100)}%`
              : 'N/A'}
          </p>
          <p className="text-[11px] text-slate-400">NASA POWER GWETROOT</p>
        </div>

        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-1">
          <div className="flex items-center gap-1.5 text-amber-400 text-xs font-semibold">
            <Flame className="w-4 h-4" aria-hidden="true" />
            <span>Pic Thermique 7j</span>
          </div>
          <p className="text-xl font-black text-white">
            {weathernext.summary.max_temp_7d_c ?? '—'} °C
          </p>
          <p className="text-[11px] text-slate-400">
            Pic 30j NASA : {nasa_power.summary.peak_temp_max_c ?? '—'} °C
          </p>
        </div>

        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-1">
          <div className="flex items-center gap-1.5 text-sky-400 text-xs font-semibold">
            <CloudRain className="w-4 h-4" aria-hidden="true" />
            <span>Pluie 30 jours</span>
          </div>
          <p className="text-xl font-black text-white">{nasa_power.summary.total_precip_30d_mm} mm</p>
          <p className="text-[11px] text-slate-400 flex items-center gap-1">
            <Wind className="w-3 h-3" aria-hidden="true" />
            Vent max : {weathernext.summary.max_wind_7d_kmh ?? '—'} km/h
          </p>
        </div>
      </div>

      {/* Transparent Risk Factor Breakdown */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
          Décomposition Scientifique du Risque
        </h3>
        <div className="space-y-2.5">
          {risk.factors.map((f) => {
            const pct = Math.min(100, Math.round((f.contribution / f.max) * 100));
            return (
              <div key={f.name} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">{f.name}</span>
                  <span className="font-mono font-bold text-white">
                    {f.value} ({f.contribution}/{f.max})
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* NASA POWER 30-Day Real Soil Wetness Curve */}
      {soilSeries.length > 1 && (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              Humidité Racinaire Réelle — NASA POWER (30j)
            </h3>
            <span className="text-[11px] text-slate-400 font-mono">
              {nasa_power.window.start} → {nasa_power.window.end}
            </span>
          </div>
          <svg viewBox="0 0 280 84" className="w-full h-24 overflow-visible" role="img" aria-label="Courbe réelle d'humidité racinaire NASA POWER sur 30 jours">
            <line x1="0" y1="76" x2="280" y2="76" stroke="#1e293b" strokeWidth="1" />
            <line x1="0" y1="42" x2="280" y2="42" stroke="#1e293b" strokeDasharray="3 3" strokeWidth="1" />
            <polyline fill="none" stroke="#34d399" strokeWidth="2.5" points={svgPoints} />
          </svg>
        </div>
      )}

      {/* WeatherNext 7-Day Daily Table */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-400">
          Projection WeatherNext / Open-Meteo (7 jours)
        </h3>
        <div className="space-y-1.5">
          {weathernext.series.map((d) => (
            <div
              key={d.date}
              className="flex items-center justify-between text-xs py-1.5 border-b border-slate-800/70 last:border-0"
            >
              <span className="font-mono text-slate-300">{d.date.slice(5)}</span>
              <span className="text-slate-300">
                {d.temp_min_c ?? '—'}° / <strong className="text-white">{d.temp_max_c ?? '—'}°C</strong>
              </span>
              <span className="text-sky-300 font-mono">{d.precip_mm} mm</span>
              <span className={`font-mono font-bold ${d.water_balance_mm < -3 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {d.water_balance_mm > 0 ? '+' : ''}
                {d.water_balance_mm} mm
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
