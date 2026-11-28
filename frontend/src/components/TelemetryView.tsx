import React from 'react';
import { MorphIcon } from 'morphicons/react';
import { Droplets, Flame, Wind, CloudRain, Activity, Gauge, MapPin } from 'lucide';
import { AnalysisResponse } from '../types';

interface Props {
  data: AnalysisResponse | null;
}

export const TelemetryView: React.FC<Props> = ({ data }) => {
  if (!data) {
    return (
      <section aria-labelledby="empty-telemetry-heading" className="py-10 px-4 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center mx-auto text-slate-400">
          <MorphIcon icon={Gauge} size={22} strokeWidth={1.8} reducedMotion="user" />
        </div>
        <div className="space-y-1">
          <h2 id="empty-telemetry-heading" className="text-sm font-bold text-white">
            En attente d'une zone sur Terre
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed max-w-[260px] mx-auto">
            Cliquez sur la carte satellite ou utilisez la barre de recherche pour charger les données NASA POWER & WeatherNext.
          </p>
        </div>
      </section>
    );
  }

  const { risk, nasa_power, weathernext, location } = data;

  const riskConfig =
    risk.level === 'CRITICAL'
      ? { badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30', stroke: '#fb7185', glow: 'rgba(251,113,133,0.28)' }
      : risk.level === 'HIGH'
      ? { badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30', stroke: '#fbbf24', glow: 'rgba(251,191,36,0.25)' }
      : risk.level === 'MODERATE'
      ? { badge: 'bg-yellow-500/15 text-yellow-200 border-yellow-500/30', stroke: '#facc15', glow: 'rgba(250,204,21,0.22)' }
      : { badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', stroke: '#34d399', glow: 'rgba(52,211,153,0.25)' };

  const circumference = 2 * Math.PI * 40;
  const dashOffset = circumference * (1 - risk.score / 100);

  // Real SVG Area Curve for NASA 30-day root soil wetness
  const soilSeries = nasa_power.series.filter((p) => p.soil_wetness_root !== null);
  const svgPoints = soilSeries.map((p, idx) => {
    const x = soilSeries.length > 1 ? (idx / (soilSeries.length - 1)) * 280 : 140;
    const y = 74 - Math.max(0, Math.min(1, p.soil_wetness_root ?? 0)) * 64;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const polylineStr = svgPoints.join(' ');
  const areaStr = soilSeries.length > 1 ? `0,76 ${polylineStr} 280,76` : '';

  return (
    <section aria-labelledby="telemetry-heading" className="space-y-3.5">
      {/* Location & Hydric Risk Hero Card */}
      <div className="spatial-card rounded-2xl p-4 flex items-center gap-4">
        <div className="relative w-20 h-20 shrink-0">
          <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden="true">
            <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="8" />
            <circle
              cx="50"
              cy="50"
              r="40"
              fill="none"
              stroke={riskConfig.stroke}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ filter: `drop-shadow(0 0 6px ${riskConfig.glow})`, transition: 'stroke-dashoffset 600ms ease' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-xl font-bold text-white tabular-nums leading-none">{risk.score}</span>
            <span className="text-[9px] font-mono text-slate-400 mt-0.5">/ 100</span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <span className={`inline-flex items-center text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${riskConfig.badge}`}>
            {risk.label}
          </span>
          <h2 id="telemetry-heading" className="text-sm font-bold text-white truncate">
            {location.name}
          </h2>
          <p className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
            <MorphIcon icon={MapPin} size={11} className="text-sky-400 shrink-0" reducedMotion="user" />
            <span className="truncate">
              {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}° · {weathernext.elevation_m ?? '—'}m
            </span>
          </p>
        </div>
      </div>

      {/* 4 Crisp Metric Tiles */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="spatial-card rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-sky-400 text-[11px] font-medium">
            <MorphIcon icon={Droplets} size={13} reducedMotion="user" />
            <span>Bilan Eau 7j</span>
          </div>
          <p className="text-lg font-bold text-white tabular-nums tracking-tight">
            {weathernext.summary.net_water_balance_7d_mm > 0 ? '+' : ''}
            {weathernext.summary.net_water_balance_7d_mm} <span className="text-xs font-normal text-slate-400">mm</span>
          </p>
          <p className="text-[10px] text-slate-400 font-mono">
            Pluie {weathernext.summary.total_precip_7d_mm} − ET0 {weathernext.summary.total_et0_7d_mm}
          </p>
        </div>

        <div className="spatial-card rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-emerald-400 text-[11px] font-medium">
            <MorphIcon icon={Activity} size={13} reducedMotion="user" />
            <span>Sol Racinaire</span>
          </div>
          <p className="text-lg font-bold text-white tabular-nums tracking-tight">
            {nasa_power.summary.latest_soil_wetness_root !== null
              ? `${Math.round(nasa_power.summary.latest_soil_wetness_root * 100)}%`
              : 'N/A'}
          </p>
          <p className="text-[10px] text-slate-400 font-mono">NASA GWETROOT</p>
        </div>

        <div className="spatial-card rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-amber-400 text-[11px] font-medium">
            <MorphIcon icon={Flame} size={13} reducedMotion="user" />
            <span>Pic Thermique</span>
          </div>
          <p className="text-lg font-bold text-white tabular-nums tracking-tight">
            {weathernext.summary.max_temp_7d_c ?? '—'} <span className="text-xs font-normal text-slate-400">°C</span>
          </p>
          <p className="text-[10px] text-slate-400 font-mono">
            Max 30j : {nasa_power.summary.peak_temp_max_c ?? '—'} °C
          </p>
        </div>

        <div className="spatial-card rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-indigo-300 text-[11px] font-medium">
            <MorphIcon icon={CloudRain} size={13} reducedMotion="user" />
            <span>Pluie 30j</span>
          </div>
          <p className="text-lg font-bold text-white tabular-nums tracking-tight">
            {nasa_power.summary.total_precip_30d_mm} <span className="text-xs font-normal text-slate-400">mm</span>
          </p>
          <p className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
            <MorphIcon icon={Wind} size={10} reducedMotion="user" />
            Vent {weathernext.summary.max_wind_7d_kmh ?? '—'} km/h
          </p>
        </div>
      </div>

      {/* Scientific Risk Breakdown */}
      <div className="spatial-card rounded-2xl p-3.5 space-y-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Décomposition du Risque Hydrique
        </h3>
        <div className="space-y-2.5">
          {risk.factors.map((f) => {
            const pct = Math.min(100, Math.round((f.contribution / f.max) * 100));
            return (
              <div key={f.name} className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300">{f.name}</span>
                  <span className="font-mono text-white font-medium">
                    {f.value} <span className="text-slate-500">({f.contribution}/{f.max})</span>
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* NASA POWER 30-Day Soil Wetness Area Chart */}
      {soilSeries.length > 1 && (
        <div className="spatial-card rounded-2xl p-3.5 space-y-2">
          <div className="flex justify-between items-center">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
              Humidité Racinaire (30j)
            </h3>
            <span className="text-[10px] text-slate-500 font-mono">
              {nasa_power.window.start.slice(5)} → {nasa_power.window.end.slice(5)}
            </span>
          </div>
          <svg
            viewBox="0 0 280 82"
            className="w-full h-20 overflow-visible"
            role="img"
            aria-label="Courbe réelle d'humidité racinaire NASA POWER sur 30 jours"
          >
            <defs>
              <linearGradient id="soilAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            <line x1="0" y1="76" x2="280" y2="76" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
            <line x1="0" y1="42" x2="280" y2="42" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" strokeWidth="1" />
            <polygon fill="url(#soilAreaGrad)" points={areaStr} />
            <polyline fill="none" stroke="#34d399" strokeWidth="2" strokeLinejoin="round" points={polylineStr} />
          </svg>
        </div>
      )}

      {/* WeatherNext 7-Day Daily Projection */}
      <div className="spatial-card rounded-2xl p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
            Prévisions WeatherNext (7j)
          </h3>
          <span className="text-[10px] font-mono text-slate-500">Pluie · Bilan</span>
        </div>
        <div className="divide-y divide-white/[0.05]">
          {weathernext.series.map((d) => (
            <div key={d.date} className="flex items-center justify-between text-[11px] py-2">
              <span className="font-mono text-slate-400 w-12">{d.date.slice(5)}</span>
              <span className="text-slate-400 tabular-nums">
                {d.temp_min_c ?? '—'}° / <strong className="text-white font-semibold">{d.temp_max_c ?? '—'}°</strong>
              </span>
              <span className="text-sky-300 font-mono w-14 text-right">{d.precip_mm} mm</span>
              <span
                className={`font-mono font-semibold w-16 text-right ${
                  d.water_balance_mm < -3 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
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
