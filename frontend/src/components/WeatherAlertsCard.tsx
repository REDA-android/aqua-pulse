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
      accent: 'border-rose-400/70',
      text: 'text-rose-300',
      label: 'Critique',
      iconColor: 'text-rose-400',
    };
  }
  if (severity === 'high') {
    return {
      accent: 'border-amber-400/70',
      text: 'text-amber-300',
      label: 'Élevée',
      iconColor: 'text-amber-400',
    };
  }
  return {
    accent: 'border-sky-400/60',
    text: 'text-sky-300',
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

  if (isPhone) {
    const hasCritical = alerts.some((a) => a.severity === 'critical');
    const hasAlerts = alerts.length > 0;
    const cleanWeatherLabel = wxUnavailable
      ? 'Prévisions temporairement indisponibles'
      : current?.weather_label
      ? normalizeUnavailableLabel(current.weather_label)
      : 'Donnée indisponible';

    const statusLabel = wxUnavailable
      ? 'Indisponible'
      : hasAlerts
      ? `${alerts.length} alerte${alerts.length > 1 ? 's' : ''}`
      : 'Nominal';

    const statusColor = hasCritical
      ? 'text-rose-300'
      : hasAlerts || wxUnavailable
      ? 'text-amber-300'
      : 'text-emerald-300';

    return (
      <div
        className="orbis-section overflow-hidden"
        aria-label="Alertes météo temps réel WeatherNext"
        data-testid="mobile-weather-alerts"
      >
        <button
          type="button"
          onClick={() => setMobileExpanded((v) => !v)}
          aria-expanded={mobileExpanded}
          className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left active:bg-white/[0.03]"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <MorphIcon
              icon={hasAlerts || wxUnavailable ? AlertTriangle : ShieldCheck}
              size={15}
              className={`${statusColor} shrink-0`}
              reducedMotion="user"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <span className="text-xs font-medium text-white truncate">
                  Météo &amp; alertes
                </span>
                <span className={`text-[11px] font-mono font-medium shrink-0 tabular-nums ${statusColor}`}>
                  {statusLabel}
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
            size={15}
            className={`text-slate-400 shrink-0 phi-transition ${mobileExpanded ? 'rotate-180' : ''}`}
            reducedMotion="user"
          />
        </button>

        {mobileExpanded && (
          <div className="orbis-inset-strip px-3.5 pb-3 pt-2.5 space-y-2.5">
            {current && (
              <div className="orbis-hairline-grid grid-cols-3 text-[10.5px] font-mono tabular-nums">
                <div className="orbis-cell px-2.5 py-2">
                  <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">Temp.</span>
                  <span className="text-white font-semibold">
                    {current.temperature_c !== null ? `${current.temperature_c} °C` : 'N/A'}
                  </span>
                </div>
                <div className="orbis-cell px-2.5 py-2">
                  <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">Rafales</span>
                  <span className="text-white font-semibold">
                    {current.wind_gusts_kmh !== null
                      ? `${Math.round(current.wind_gusts_kmh)} km/h`
                      : 'N/A'}
                  </span>
                </div>
                <div className="orbis-cell px-2.5 py-2">
                  <span className="text-[9.5px] uppercase tracking-wider text-slate-400 block">Humidité</span>
                  <span className="text-white font-semibold">
                    {current.relative_humidity_pct !== null
                      ? `${current.relative_humidity_pct}%`
                      : 'N/A'}
                  </span>
                </div>
              </div>
            )}

            {alerts.length === 0 ? (
              <p className="text-[11px] text-slate-300 leading-snug">
                Aucune alerte météo critique active sur les 7 prochains jours.
              </p>
            ) : (
              <ul className="divide-y divide-white/[0.06]" aria-label="Liste des avertissements météorologiques">
                {alerts.map((alert) => {
                  const meta = severityMeta(alert.severity);
                  const Icon = iconForCategory(alert.category);
                  return (
                    <li
                      key={alert.id}
                      className="py-2 first:pt-0 last:pb-0 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <MorphIcon
                            icon={Icon}
                            size={13}
                            className={`${meta.iconColor} shrink-0`}
                            reducedMotion="user"
                          />
                          <span className="text-xs font-medium text-white truncate">
                            {alert.title}
                          </span>
                        </div>
                        <span className={`text-[10.5px] font-mono font-semibold shrink-0 tabular-nums ${meta.text}`}>
                          {alert.metric} · {meta.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">{alert.description}</p>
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
      className="orbis-section p-3.5 space-y-2.5"
      aria-label="Alertes météo temps réel WeatherNext"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 flex items-center gap-1.5">
          <MorphIcon
            icon={alerts.length > 0 ? AlertTriangle : ShieldCheck}
            size={13}
            className={alerts.length > 0 ? 'text-amber-300 shrink-0' : 'text-emerald-400 shrink-0'}
            reducedMotion="user"
          />
          <span>Météo &amp; Alertes</span>
        </h3>
        <span
          className={`text-[10.5px] font-mono tabular-nums ${
            wxUnavailable
              ? 'text-amber-300'
              : alerts.length > 0
              ? 'text-amber-300'
              : 'text-emerald-300'
          }`}
        >
          {wxUnavailable
            ? 'Indisponible'
            : alerts.length > 0
            ? `${alerts.length} alerte${alerts.length > 1 ? 's' : ''}`
            : 'Nominal'}
        </span>
      </div>

      {/* Live WeatherNext Observation Strip */}
      {current && (
        <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-y border-white/[0.07] text-[11px]">
          <span className="font-medium text-white truncate">{current.weather_label}</span>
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

      {/* Warnings or Nominal Status */}
      {wxUnavailable ? (
        <div className="py-1 text-[11px] text-amber-100">
          <p className="font-medium leading-tight">Observation météo temporairement indisponible</p>
          <p className="text-[10.5px] text-amber-200/75 mt-0.5">
            {weathernext.warning || 'Open-Meteo HTTP 429 — les mesures satellitaires NASA restent actives.'}
          </p>
        </div>
      ) : alerts.length === 0 ? (
        <p className="text-[11px] text-slate-400 leading-snug">
          Aucune alerte météo critique active — conditions WeatherNext sous les seuils sur 7 jours.
        </p>
      ) : (
        <ul className="divide-y divide-white/[0.06]" aria-label="Liste des avertissements météorologiques">
          {alerts.map((alert) => {
            const meta = severityMeta(alert.severity);
            const Icon = iconForCategory(alert.category);
            return (
              <li
                key={alert.id}
                className="py-2 first:pt-0 last:pb-0 space-y-0.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MorphIcon icon={Icon} size={13} className={`${meta.iconColor} shrink-0`} reducedMotion="user" />
                    <span className="text-xs font-medium text-white truncate">{alert.title}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono text-[10.5px] tabular-nums">
                    <span className="font-semibold text-white">{alert.metric}</span>
                    <span className={meta.text}>{meta.label}</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">{alert.description}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
