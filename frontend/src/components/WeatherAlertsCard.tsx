import React from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  AlertTriangle,
  CloudLightning,
  CloudRain,
  Flame,
  ShieldCheck,
  Snowflake,
  Sun,
  Wind,
} from 'lucide';
import type { WeatherAlert, WeatherNextData } from '../types';

interface Props {
  weathernext: WeatherNextData;
}

function severityMeta(severity: WeatherAlert['severity']) {
  if (severity === 'critical') {
    return {
      container: 'bg-rose-500/12 border-rose-400/40',
      badge: 'bg-rose-500/25 text-rose-200 border-rose-400/45',
      label: 'Critique',
      iconColor: 'text-rose-400',
    };
  }
  if (severity === 'high') {
    return {
      container: 'bg-amber-500/12 border-amber-400/35',
      badge: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
      label: 'Élevée',
      iconColor: 'text-amber-400',
    };
  }
  return {
    container: 'bg-sky-500/10 border-sky-400/30',
    badge: 'bg-sky-500/20 text-sky-200 border-sky-400/35',
    label: 'Vigilance',
    iconColor: 'text-sky-300',
  };
}

function iconForCategory(category: WeatherAlert['category']) {
  switch (category) {
    case 'storm':
      return CloudLightning;
    case 'flood':
      return CloudRain;
    case 'wind':
      return Wind;
    case 'heat':
      return Flame;
    case 'frost':
      return Snowflake;
    case 'uv':
      return Sun;
    default:
      return AlertTriangle;
  }
}

export const WeatherAlertsCard: React.FC<Props> = React.memo(({ weathernext }) => {
  const alerts = weathernext.alerts ?? [];
  const current = weathernext.current;

  return (
    <div
      className="spatial-card rounded-2xl p-3.5 space-y-2.5"
      aria-label="Alertes météo temps réel WeatherNext"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
          <MorphIcon icon={AlertTriangle} size={13} className="text-amber-400 shrink-0" reducedMotion="user" />
          <span>Alertes Météo Temps Réel</span>
        </h3>
        <span className="text-[10px] font-mono text-slate-400">
          {alerts.length > 0 ? `${alerts.length} alerte${alerts.length > 1 ? 's' : ''}` : 'Nominal'}
        </span>
      </div>

      {/* Live WeatherNext Current Observation Strip */}
      {current && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[#050811]/80 border border-white/[0.07] text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-white truncate">{current.weather_label}</span>
          </div>
          <div className="flex items-center gap-2.5 font-mono text-[10.5px] text-slate-300 tabular-nums shrink-0">
            {current.temperature_c !== null && (
              <span className="text-white font-semibold">{current.temperature_c} °C</span>
            )}
            {current.wind_gusts_kmh !== null && (
              <span>Raf. {Math.round(current.wind_gusts_kmh)} km/h</span>
            )}
            {current.relative_humidity_pct !== null && (
              <span>HR {current.relative_humidity_pct}%</span>
            )}
          </div>
        </div>
      )}

      {/* Critical / High / Moderate Warnings List */}
      {alerts.length === 0 ? (
        <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-200">
          <MorphIcon icon={ShieldCheck} size={15} className="text-emerald-400 shrink-0" reducedMotion="user" />
          <div className="min-w-0">
            <p className="font-semibold leading-tight">Aucune alerte météo critique active</p>
            <p className="text-[10.5px] text-emerald-300/75 mt-0.5">
              Conditions WeatherNext sous les seuils critiques sur les 7 prochains jours.
            </p>
          </div>
        </div>
      ) : (
        <ul className="space-y-2" aria-label="Liste des avertissements météorologiques">
          {alerts.map((alert) => {
            const meta = severityMeta(alert.severity);
            const Icon = iconForCategory(alert.category);
            return (
              <li
                key={alert.id}
                className={`rounded-xl border p-2.5 space-y-1 ${meta.container}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MorphIcon icon={Icon} size={13} className={`${meta.iconColor} shrink-0`} reducedMotion="user" />
                    <span className="text-xs font-semibold text-white truncate">{alert.title}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono text-[10px] font-bold text-white tabular-nums">
                      {alert.metric}
                    </span>
                    <span
                      className={`text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md border ${meta.badge}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">{alert.description}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
