import React, { useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  AlertTriangle,
  ChevronDown,
  CloudLightning,
  CloudRain,
  Flame,
  ShieldCheck,
  Snowflake,
  Sun,
  Wind,
} from 'lucide';
import type { WeatherAlert, WeatherNextData } from '../types';
import { normalizeUnavailableLabel } from '../utils/mobileFormatting';

interface Props {
  weathernext: WeatherNextData;
  isPhone?: boolean;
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

export const WeatherAlertsCard: React.FC<Props> = React.memo(({ weathernext, isPhone = false }) => {
  const alerts = weathernext.alerts ?? [];
  const current = weathernext.current;
  const wxUnavailable = Boolean(weathernext.degraded && weathernext.series.length === 0);
  const [mobileExpanded, setMobileExpanded] = useState(false);

  // Mobile-only compact collapsible weather alert strip so 2x2 KPIs stay visible above the fold
  if (isPhone) {
    const hasCritical = alerts.some((a) => a.severity === 'critical');
    const hasAlerts = alerts.length > 0;
    const cleanWeatherLabel = wxUnavailable
      ? 'Prévisions temporairement indisponibles'
      : current?.weather_label
      ? normalizeUnavailableLabel(current.weather_label)
      : 'Donnée indisponible';

    return (
      <div
        className={`spatial-card rounded-2xl overflow-hidden border ${
          hasCritical
            ? 'border-rose-400/40'
            : hasAlerts || wxUnavailable
            ? 'border-amber-400/40'
            : 'border-white/[0.1]'
        }`}
        aria-label="Alertes météo temps réel WeatherNext"
        data-testid="mobile-weather-alerts"
      >
        <button
          type="button"
          onClick={() => setMobileExpanded((v) => !v)}
          aria-expanded={mobileExpanded}
          className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <MorphIcon
              icon={hasAlerts || wxUnavailable ? AlertTriangle : ShieldCheck}
              size={15}
              className={
                hasCritical
                  ? 'text-rose-400 shrink-0'
                  : hasAlerts || wxUnavailable
                  ? 'text-amber-400 shrink-0'
                  : 'text-emerald-400 shrink-0'
              }
              reducedMotion="user"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-semibold text-white truncate">
                  Météo &amp; alertes
                </span>
                <span
                  className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md border shrink-0 ${
                    hasCritical
                      ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                      : hasAlerts || wxUnavailable
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                      : 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40'
                  }`}
                >
                  {wxUnavailable
                    ? 'Indisponible'
                    : hasAlerts
                    ? `${alerts.length} alerte${alerts.length > 1 ? 's' : ''}`
                    : 'Nominal'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate mt-0.5 tabular-nums">
                {cleanWeatherLabel}
                {current?.temperature_c !== null && current?.temperature_c !== undefined
                  ? ` · ${current.temperature_c} °C`
                  : ''}
                {current?.relative_humidity_pct !== null && current?.relative_humidity_pct !== undefined
                  ? ` · HR ${current.relative_humidity_pct}%`
                  : ''}
              </p>
            </div>
          </div>

          <MorphIcon
            icon={ChevronDown}
            size={16}
            className={`text-slate-400 shrink-0 phi-transition ${mobileExpanded ? 'rotate-180' : ''}`}
            reducedMotion="user"
          />
        </button>

        {mobileExpanded && (
          <div className="px-3.5 pb-3 pt-2 border-t border-white/[0.07] space-y-2.5 bg-[#050811]/60">
            {current && (
              <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono tabular-nums">
                <div className="rounded-lg bg-white/[0.04] border border-white/[0.06] px-2 py-1.5">
                  <span className="text-[9.5px] text-slate-400 block">Temp.</span>
                  <span className="text-white font-semibold">
                    {current.temperature_c !== null ? `${current.temperature_c} °C` : 'N/A'}
                  </span>
                </div>
                <div className="rounded-lg bg-white/[0.04] border border-white/[0.06] px-2 py-1.5">
                  <span className="text-[9.5px] text-slate-400 block">Rafales</span>
                  <span className="text-white font-semibold">
                    {current.wind_gusts_kmh !== null
                      ? `${Math.round(current.wind_gusts_kmh)} km/h`
                      : 'N/A'}
                  </span>
                </div>
                <div className="rounded-lg bg-white/[0.04] border border-white/[0.06] px-2 py-1.5">
                  <span className="text-[9.5px] text-slate-400 block">Humidité</span>
                  <span className="text-white font-semibold">
                    {current.relative_humidity_pct !== null
                      ? `${current.relative_humidity_pct}%`
                      : 'N/A'}
                  </span>
                </div>
              </div>
            )}

            {alerts.length === 0 ? (
              <p className="text-[11.5px] text-emerald-200/90 leading-snug">
                Aucune alerte météo critique active sur les 7 prochains jours.
              </p>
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
                          <MorphIcon
                            icon={Icon}
                            size={13}
                            className={`${meta.iconColor} shrink-0`}
                            reducedMotion="user"
                          />
                          <span className="text-xs font-semibold text-white truncate">
                            {alert.title}
                          </span>
                        </div>
                        <span
                          className={`text-[9.5px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md border shrink-0 ${meta.badge}`}
                        >
                          {alert.metric}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-snug">{alert.description}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  }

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
          {wxUnavailable
            ? 'Indisponible'
            : alerts.length > 0
            ? `${alerts.length} alerte${alerts.length > 1 ? 's' : ''}`
            : 'Nominal'}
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
      {wxUnavailable ? (
        <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-400/25 text-xs text-amber-100">
          <MorphIcon icon={AlertTriangle} size={15} className="text-amber-300 shrink-0" reducedMotion="user" />
          <div className="min-w-0">
            <p className="font-semibold leading-tight">Observation météo temporairement indisponible</p>
            <p className="text-[10.5px] text-amber-200/80 mt-0.5">
              {weathernext.warning || 'Open-Meteo HTTP 429 — les mesures satellitaires NASA restent actives.'}
            </p>
          </div>
        </div>
      ) : alerts.length === 0 ? (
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
