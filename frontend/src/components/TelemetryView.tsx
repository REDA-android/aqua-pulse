import React, { useCallback, useMemo, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Gauge,
  MapPin,
  FileDown,
  Check,
  TrendingUp,
  TrendingDown,
  Minus,
  Bookmark,
  Trash2,
  BellRing,
  ChevronDown,
  LocateFixed,
  Map as MapIcon,
  AlertTriangle,
  RefreshCw,
  Globe,
  Layers,
} from 'lucide';
import { isMissingMetricValue } from '../utils/mobileFormatting';
import { useLanguage } from '../contexts/LanguageContext';
import {
  AnalysisResponse,
  HydricRisk,
  LiveSpectralTile,
  NasaPowerData,
  SavedAnalysisDoc,
  WeatherNextData,
} from '../types';
import type { SpectralScope } from '../utils/spectralAdvisor';
import { EarthScienceCards } from './EarthScienceCards';
import { WeatherAlertsCard } from './WeatherAlertsCard';
import { AnimatedNumber } from './ui/AnimatedNumber';
import { TelemetrySkeleton } from './ui/TelemetrySkeleton';

const SpectralHistoryChart = React.lazy(() =>
  import('./SpectralHistoryChart').then((m) => ({ default: m.SpectralHistoryChart }))
);

const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 40;

const RiskHeroCard = React.memo<{
  data: AnalysisResponse;
  activeSpectralIndex?: string;
  spectralTile?: LiveSpectralTile | null;
  compareMode?: boolean;
  compareRightIndex?: string;
  compareRightTile?: LiveSpectralTile | null;
  spectralScope?: SpectralScope;
  isSignedIn: boolean;
  onSaveAnalysis?: () => Promise<void>;
  onRequireSignIn?: () => Promise<void>;
  onOpenTimeSeries?: () => void;
  onOpenAlerts?: () => void;
  onOpenSiteResearch?: () => void;
  onOpenVectorStudio?: () => void;
  isPhone?: boolean;
}>(({
  data,
  activeSpectralIndex,
  spectralTile,
  compareMode,
  compareRightIndex,
  compareRightTile,
  spectralScope,
  isSignedIn,
  onSaveAnalysis,
  onRequireSignIn,
  onOpenTimeSeries,
  onOpenAlerts,
  onOpenSiteResearch,
  onOpenVectorStudio,
  isPhone = false,
}) => {
  const { t, lang } = useLanguage();
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportedJustNow, setExportedJustNow] = useState(false);
  const [savingZone, setSavingZone] = useState(false);
  const [savedJustNow, setSavedJustNow] = useState(false);

  const { risk, location, weathernext } = data;

  const { riskConfig, dashOffset } = useMemo(() => {
    const cfg =
      risk.level === 'CRITICAL'
        ? { text: 'text-rose-300', dot: 'bg-rose-400', stroke: '#fb7185', glow: 'rgba(251,113,133,0.22)' }
        : risk.level === 'HIGH'
        ? { text: 'text-amber-300', dot: 'bg-amber-400', stroke: '#fbbf24', glow: 'rgba(251,191,36,0.2)' }
        : risk.level === 'MODERATE'
        ? { text: 'text-yellow-200', dot: 'bg-yellow-300', stroke: '#facc15', glow: 'rgba(250,204,21,0.18)' }
        : { text: 'text-emerald-300', dot: 'bg-emerald-400', stroke: '#34d399', glow: 'rgba(52,211,153,0.2)' };

    return {
      riskConfig: cfg,
      dashOffset: GAUGE_CIRCUMFERENCE * (1 - risk.score / 100),
    };
  }, [risk.level, risk.score]);

  const handleExportPdf = useCallback(async () => {
    setExportingPdf(true);
    try {
      const { exportHydricAnalysisPdf } = await import('../services/pdfExport');
      exportHydricAnalysisPdf(data, {
        activeSpectralIndex,
        spectralTile,
        compareMode,
        compareRightIndex,
        compareRightTile,
        spectralScope,
      });
      setExportedJustNow(true);
      setTimeout(() => setExportedJustNow(false), 2200);
    } finally {
      setExportingPdf(false);
    }
  }, [
    data,
    activeSpectralIndex,
    spectralTile,
    compareMode,
    compareRightIndex,
    compareRightTile,
    spectralScope,
  ]);

  const researchLabel = isPhone
    ? lang === 'en'
      ? 'Web Research'
      : 'Recherche Web'
    : t('telemetry.openSiteResearch');
  const vectorLabel = isPhone
    ? lang === 'en'
      ? 'Vector SVG'
      : 'Vectoriel'
    : t('telemetry.openVectorStudio');

  return (
    <div className="orbis-section overflow-hidden">
      <div className={`${isPhone ? 'p-3.5' : 'p-4'} space-y-3`}>
        <div className={`flex items-center ${isPhone ? 'gap-3' : 'gap-4'}`}>
          <div className={`relative shrink-0 ${isPhone ? 'w-16 h-16' : 'w-[74px] h-[74px]'}`}>
            <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden="true">
              <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="6.5" />
              <circle
                cx="50"
                cy="50"
                r="40"
                fill="none"
                stroke={riskConfig.stroke}
                strokeWidth="6.5"
                strokeLinecap="round"
                strokeDasharray={GAUGE_CIRCUMFERENCE}
                strokeDashoffset={dashOffset}
                style={{ filter: `drop-shadow(0 0 5px ${riskConfig.glow})`, transition: 'stroke-dashoffset 600ms ease' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={`${isPhone ? 'text-lg' : 'text-xl'} font-mono font-bold text-white tabular-nums leading-none`}>
                <AnimatedNumber value={risk.score} durationMs={560} />
              </span>
              <span className="text-[9px] font-mono text-slate-500 mt-0.5">/ 100</span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${riskConfig.dot}`} aria-hidden="true" />
              <span className={`text-[10.5px] font-semibold uppercase tracking-[0.06em] truncate ${riskConfig.text}`}>
                {risk.label}
              </span>
            </div>
            <h2 id="telemetry-heading" className="text-[15px] font-semibold text-white leading-snug line-clamp-2">
              {location.name}
            </h2>
            <p className="text-[11px] font-mono text-slate-400 flex items-center gap-1 min-w-0">
              <MorphIcon icon={MapPin} size={11} className="text-slate-400 shrink-0" reducedMotion="user" />
              <span className="truncate tabular-nums">
                {location.latitude.toFixed(3)}°, {location.longitude.toFixed(3)}° ·{' '}
                {weathernext.elevation_m !== null && weathernext.elevation_m !== undefined
                  ? `${Math.round(weathernext.elevation_m)} m`
                  : 'Alt. N/A'}
              </span>
            </p>
          </div>
        </div>

        {/* Subtle unboxed score reading guide */}
        <p className="text-[11px] text-slate-400 leading-snug">
          <span className="font-medium text-slate-300">{t('telemetry.scoreGuideLabel')}</span>{' '}
          {t('telemetry.scoreGuideDesc')}
        </p>
      </div>

      {/* Unified Flush Hairline Action Toolbar (zero stacked floating button boxes) */}
      <div className="orbis-inset-strip divide-y divide-white/[0.07]">
        {isPhone ? (
          <div
            className="grid grid-cols-4 divide-x divide-white/[0.07]"
            data-testid="mobile-telemetry-quick-actions"
          >
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exportingPdf}
              aria-label={t('telemetry.exportPdf')}
              className={`h-10 px-1.5 text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-50 whitespace-nowrap ${
                exportedJustNow
                  ? 'text-emerald-300 bg-emerald-500/10'
                  : 'text-sky-300 active:bg-white/[0.06]'
              }`}
            >
              <MorphIcon
                icon={exportedJustNow ? Check : FileDown}
                size={13}
                strokeWidth={2.1}
                spring="snappy"
                className="shrink-0"
                reducedMotion="user"
              />
              <span>{exportedJustNow ? t('telemetry.pdfReady') : t('telemetry.pdf')}</span>
            </button>

            <button
              type="button"
              disabled={savingZone}
              onClick={async () => {
                if (!isSignedIn) {
                  await onRequireSignIn?.();
                  return;
                }
                setSavingZone(true);
                try {
                  await onSaveAnalysis?.();
                  setSavedJustNow(true);
                  setTimeout(() => setSavedJustNow(false), 2200);
                } finally {
                  setSavingZone(false);
                }
              }}
              aria-label={
                isSignedIn
                  ? 'Sauvegarder cette analyse dans votre espace'
                  : 'Se connecter avec Google pour sauvegarder cette analyse'
              }
              className={`h-10 px-1.5 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-50 whitespace-nowrap ${
                savedJustNow
                  ? 'text-emerald-300 bg-emerald-500/10'
                  : 'text-slate-200 active:bg-white/[0.06]'
              }`}
            >
              <MorphIcon
                icon={savedJustNow ? Check : Bookmark}
                size={13}
                strokeWidth={2}
                spring="snappy"
                className="shrink-0 text-slate-400"
                reducedMotion="user"
              />
              <span>{savedJustNow ? 'OK' : t('telemetry.save')}</span>
            </button>

            {onOpenTimeSeries && (
              <button
                type="button"
                onClick={onOpenTimeSeries}
                aria-label={t('telemetry.series')}
                className="h-10 px-1.5 text-[11px] font-medium text-slate-200 active:bg-white/[0.06] inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
              >
                <MorphIcon icon={TrendingUp} size={13} className="text-slate-400 shrink-0" reducedMotion="user" />
                <span>{t('telemetry.series')}</span>
              </button>
            )}

            {onOpenAlerts && (
              <button
                type="button"
                onClick={onOpenAlerts}
                aria-label={t('telemetry.createAlertAria')}
                className="h-10 px-1.5 text-[11px] font-medium text-slate-200 active:bg-white/[0.06] inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
              >
                <MorphIcon icon={BellRing} size={13} className="text-slate-400 shrink-0" reducedMotion="user" />
                <span>{t('telemetry.alert')}</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-[1.35fr_1fr] divide-x divide-white/[0.07]">
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={exportingPdf}
                aria-label="Exporter Rapport PDF complet avec analyses, indices spectraux actifs et graphiques de tendance"
                className={`h-10 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap ${
                  exportedJustNow
                    ? 'text-emerald-300 bg-emerald-500/10'
                    : 'text-sky-300 hover:bg-white/[0.05]'
                }`}
              >
                <MorphIcon
                  icon={exportedJustNow ? Check : FileDown}
                  size={14}
                  strokeWidth={2.1}
                  spring="snappy"
                  reducedMotion="user"
                />
                <span>{exportedJustNow ? t('telemetry.exportPdfReady') : t('telemetry.exportPdf')}</span>
              </button>

              <button
                type="button"
                disabled={savingZone}
                onClick={async () => {
                  if (!isSignedIn) {
                    await onRequireSignIn?.();
                    return;
                  }
                  setSavingZone(true);
                  try {
                    await onSaveAnalysis?.();
                    setSavedJustNow(true);
                    setTimeout(() => setSavedJustNow(false), 2200);
                  } finally {
                    setSavingZone(false);
                  }
                }}
                aria-label={
                  isSignedIn
                    ? 'Sauvegarder cette analyse dans votre espace'
                    : 'Se connecter avec Google pour sauvegarder cette analyse'
                }
                className={`h-10 px-3 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap ${
                  savedJustNow
                    ? 'text-emerald-300 bg-emerald-500/10'
                    : 'text-slate-200 hover:bg-white/[0.05]'
                }`}
              >
                <MorphIcon
                  icon={savedJustNow ? Check : Bookmark}
                  size={13}
                  strokeWidth={2}
                  spring="snappy"
                  className="text-slate-400"
                  reducedMotion="user"
                />
                <span>{savedJustNow ? t('telemetry.saved') : t('telemetry.saveFull')}</span>
              </button>
            </div>

            {(onOpenTimeSeries || onOpenAlerts) && (
              <div className="grid grid-cols-2 divide-x divide-white/[0.07]">
                {onOpenTimeSeries && (
                  <button
                    type="button"
                    onClick={onOpenTimeSeries}
                    className="h-9 px-2.5 text-[11px] font-medium text-slate-300 hover:text-white hover:bg-white/[0.04] inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MorphIcon icon={TrendingUp} size={12} className="text-sky-300/80 shrink-0" reducedMotion="user" />
                    <span className="truncate">Séries multi-dates</span>
                  </button>
                )}
                {onOpenAlerts && (
                  <button
                    type="button"
                    onClick={onOpenAlerts}
                    className="h-9 px-2.5 text-[11px] font-medium text-slate-300 hover:text-white hover:bg-white/[0.04] inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MorphIcon icon={BellRing} size={12} className="text-amber-300/80 shrink-0" reducedMotion="user" />
                    <span className="truncate">Créer une alerte</span>
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {(onOpenSiteResearch || onOpenVectorStudio) && (
          <div className="grid grid-cols-2 divide-x divide-white/[0.07]" data-testid="telemetry-geo-studio-shortcuts">
            {onOpenSiteResearch && (
              <button
                type="button"
                onClick={onOpenSiteResearch}
                className="h-9 px-2.5 text-[11px] font-medium text-slate-300 hover:text-white hover:bg-white/[0.04] active:bg-white/[0.07] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <MorphIcon icon={Globe} size={12} className="text-sky-300/80 shrink-0" reducedMotion="user" />
                <span className="truncate">{researchLabel}</span>
              </button>
            )}
            {onOpenVectorStudio && (
              <button
                type="button"
                onClick={onOpenVectorStudio}
                className="h-9 px-2.5 text-[11px] font-medium text-slate-300 hover:text-white hover:bg-white/[0.04] active:bg-white/[0.07] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <MorphIcon icon={Layers} size={12} className="text-emerald-300/80 shrink-0" reducedMotion="user" />
                <span className="truncate">{vectorLabel}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

const HydricKpiGrid = React.memo<{
  nasaPower: NasaPowerData;
  weathernext: WeatherNextData;
  isPhone?: boolean;
}>(({ nasaPower, weathernext }) => {
  const wxUnavailable = Boolean(weathernext.degraded && weathernext.series.length === 0);
  const formatted = useMemo(() => {
    const ns = nasaPower.summary;
    const ws = weathernext.summary;
    return {
      wxUnavailable,
      netBalance: ws.net_water_balance_7d_mm,
      precip7d: ws.total_precip_7d_mm,
      et07d: ws.total_et0_7d_mm,
      rootNum: ns.latest_soil_wetness_root !== null ? Math.round(ns.latest_soil_wetness_root * 100) : null,
      topPct: ns.mean_soil_wetness_top !== null ? `${Math.round(ns.mean_soil_wetness_top * 100)}%` : 'N/A',
      maxTemp7dNum:
        !wxUnavailable && ws.max_temp_7d_c !== null && ws.max_temp_7d_c !== undefined
          ? ws.max_temp_7d_c
          : null,
      peakTemp30d: ns.peak_temp_max_c !== null && ns.peak_temp_max_c !== undefined ? `${ns.peak_temp_max_c} °C` : 'N/A',
      precip30d: ns.total_precip_30d_mm,
      maxWind7d:
        !wxUnavailable && ws.max_wind_7d_kmh !== null && ws.max_wind_7d_kmh !== undefined
          ? `${ws.max_wind_7d_kmh} km/h`
          : 'N/A',
    };
  }, [nasaPower.summary, weathernext.summary, wxUnavailable]);

  return (
    <div className="orbis-hairline-grid grid-cols-2" data-testid="hydric-kpi-grid">
      <div className="orbis-cell p-3 min-w-0 flex flex-col justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 truncate">
          Bilan Eau 7j
        </span>
        {formatted.wxUnavailable ? (
          <p className="text-lg font-mono font-bold text-slate-300 tabular-nums leading-none">N/A</p>
        ) : (
          <p className="text-lg font-mono font-bold text-white tabular-nums tracking-tight leading-none">
            <AnimatedNumber value={formatted.netBalance} decimals={1} signed durationMs={480} />
            <span className="text-[11px] font-normal text-slate-400 ml-1">mm</span>
          </p>
        )}
        <p className="text-[10px] text-slate-500 font-mono truncate tabular-nums">
          {formatted.wxUnavailable ? 'Météo N/A' : `Pluie ${formatted.precip7d} − ET0 ${formatted.et07d}`}
        </p>
      </div>

      <div className="orbis-cell p-3 min-w-0 flex flex-col justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 truncate">
          Sol Racinaire
        </span>
        {formatted.rootNum === null ? (
          <p className="text-lg font-mono font-bold text-slate-300 tabular-nums leading-none">N/A</p>
        ) : (
          <p className="text-lg font-mono font-bold text-white tabular-nums tracking-tight leading-none">
            <AnimatedNumber value={formatted.rootNum} suffix="%" durationMs={480} />
          </p>
        )}
        <p className="text-[10px] text-slate-500 font-mono truncate tabular-nums">
          SMAP Surf. {formatted.topPct}
        </p>
      </div>

      <div className="orbis-cell p-3 min-w-0 flex flex-col justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 truncate">
          Pic Thermique
        </span>
        {formatted.maxTemp7dNum !== null ? (
          <p className="text-lg font-mono font-bold text-white tabular-nums tracking-tight leading-none">
            <AnimatedNumber value={formatted.maxTemp7dNum} decimals={1} durationMs={480} />
            <span className="text-[11px] font-normal text-slate-400 ml-1">°C</span>
          </p>
        ) : (
          <p className="text-lg font-mono font-bold text-slate-300 tabular-nums leading-none">N/A</p>
        )}
        <p className="text-[10px] text-slate-500 font-mono truncate tabular-nums">
          Max 30j : {formatted.peakTemp30d}
        </p>
      </div>

      <div className="orbis-cell p-3 min-w-0 flex flex-col justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 truncate">
          Pluie 30j
        </span>
        <p className="text-lg font-mono font-bold text-white tabular-nums tracking-tight leading-none">
          <AnimatedNumber value={formatted.precip30d} decimals={1} durationMs={500} />
          <span className="text-[11px] font-normal text-slate-400 ml-1">mm</span>
        </p>
        <p className="text-[10px] text-slate-500 font-mono truncate tabular-nums">
          Vent {formatted.maxWind7d}
        </p>
      </div>
    </div>
  );
});

const SmapHistoryChart = React.memo<{
  nasaPower: NasaPowerData;
}>(({ nasaPower }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const soilChart = useMemo(() => {
    const pts = nasaPower.series.filter(
      (p) => p.soil_wetness_top !== null || p.soil_wetness_root !== null
    );
    if (pts.length < 2) return null;

    const W = 280;
    const H = 96;
    const padTop = 8;
    const padBottom = 10;
    const plotH = H - padTop - padBottom;
    const baseY = H - padBottom;

    const xAt = (i: number) => (i / (pts.length - 1)) * W;
    const yAt = (v: number) => padTop + (1 - Math.max(0, Math.min(1, v))) * plotH;

    const buildPath = (getter: (p: (typeof pts)[number]) => number | null) => {
      let line = '';
      let area = '';
      let firstX: number | null = null;
      let lastX: number | null = null;
      for (let idx = 0; idx < pts.length; idx++) {
        const val = getter(pts[idx]);
        if (val === null) continue;
        const x = xAt(idx);
        const y = yAt(val);
        if (firstX === null) {
          firstX = x;
          line = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
        } else {
          line += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        lastX = x;
      }
      if (firstX !== null && lastX !== null) {
        area = `${line} L ${lastX.toFixed(1)} ${baseY.toFixed(1)} L ${firstX.toFixed(1)} ${baseY.toFixed(1)} Z`;
      }
      return { line, area };
    };

    const topPath = buildPath((p) => p.soil_wetness_top);
    const rootPath = buildPath((p) => p.soil_wetness_root);

    const validTop = pts
      .map((p) => p.soil_wetness_top)
      .filter((v): v is number => v !== null);
    const maxPrecip = Math.max(
      5,
      ...pts.map((p) => (p.precip_mm !== null ? p.precip_mm : 0))
    );

    const precipBars = pts
      .map((p, idx) => {
        const pr = p.precip_mm ?? 0;
        if (pr <= 0.1) return null;
        const barH = Math.max(2, (pr / maxPrecip) * (plotH * 0.45));
        return { date: p.date, x: xAt(idx) - 2, y: baseY - barH, h: barH };
      })
      .filter((b): b is { date: string; x: number; y: number; h: number } => b !== null);

    let trendPct: number | null = null;
    if (validTop.length >= 6) {
      const win = Math.min(5, Math.floor(validTop.length / 2));
      const firstAvg = validTop.slice(0, win).reduce((a, b) => a + b, 0) / win;
      const lastAvg = validTop.slice(-win).reduce((a, b) => a + b, 0) / win;
      trendPct = Math.round((lastAvg - firstAvg) * 1000) / 10;
    }

    return {
      pts,
      W,
      H,
      padTop,
      baseY,
      xAt,
      yAt,
      topPath,
      rootPath,
      precipBars,
      minTop: validTop.length ? Math.round(Math.min(...validTop) * 100) : null,
      maxTop: validTop.length ? Math.round(Math.max(...validTop) * 100) : null,
      trendPct,
    };
  }, [nasaPower.series]);

  const handleMouseLeave = useCallback(() => setHoveredIdx(null), []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (!soilChart) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setHoveredIdx(Math.round(ratio * (soilChart.pts.length - 1)));
    },
    [soilChart]
  );

  if (!soilChart) return null;

  const activePoint =
    hoveredIdx !== null ? soilChart.pts[hoveredIdx] : soilChart.pts[soilChart.pts.length - 1];

  return (
    <div className="orbis-section p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300">
            Historique Sol SMAP (30j)
          </h3>
          <p className="text-[10px] text-slate-500 font-mono">
            {nasaPower.window.start.slice(5)} → {nasaPower.window.end.slice(5)} · NASA SMAP / POWER
          </p>
        </div>
        {soilChart.trendPct !== null && (
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-mono font-semibold tabular-nums ${
              soilChart.trendPct > 1
                ? 'text-emerald-300'
                : soilChart.trendPct < -1
                ? 'text-rose-300'
                : 'text-slate-300'
            }`}
          >
            <MorphIcon
              icon={
                soilChart.trendPct > 1
                  ? TrendingUp
                  : soilChart.trendPct < -1
                  ? TrendingDown
                  : Minus
              }
              size={11}
              reducedMotion="user"
            />
            {soilChart.trendPct > 0 ? '+' : ''}
            {soilChart.trendPct}%
          </span>
        )}
      </div>

      {/* Interactive Readout Strip */}
      {activePoint && (
        <div className="flex items-center justify-between text-[10.5px] font-mono py-1.5 border-y border-white/[0.07] tabular-nums">
          <span className="text-slate-400">{activePoint.date}</span>
          <div className="flex items-center gap-2.5">
            <span className="text-sky-300">
              Surf.{' '}
              <strong>
                {activePoint.soil_wetness_top !== null
                  ? `${Math.round(activePoint.soil_wetness_top * 100)}%`
                  : '—'}
              </strong>
            </span>
            <span className="text-emerald-300">
              Rac.{' '}
              <strong>
                {activePoint.soil_wetness_root !== null
                  ? `${Math.round(activePoint.soil_wetness_root * 100)}%`
                  : '—'}
              </strong>
            </span>
            <span className="text-indigo-300">
              {activePoint.precip_mm !== null ? `${activePoint.precip_mm}mm` : '0mm'}
            </span>
          </div>
        </div>
      )}

      {/* Dual-Curve SVG Chart (SMAP Topsoil + Root-Zone + Daily Precip Bars) */}
      <div className="relative pl-7">
        <div className="absolute left-0 inset-y-1 flex flex-col justify-between text-[9px] font-mono text-slate-500 pointer-events-none select-none">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>

        <svg
          viewBox={`0 0 ${soilChart.W} ${soilChart.H}`}
          className="w-full h-24 overflow-visible touch-none"
          role="img"
          aria-label="Graphique historique de l'humidité du sol SMAP surface et racinaire sur 30 jours"
          onMouseLeave={handleMouseLeave}
          onMouseMove={handleMouseMove}
        >
          <defs>
            <linearGradient id="smapTopGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="smapRootGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#34d399" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#34d399" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {[1, 0.5, 0].map((lvl) => (
            <line
              key={lvl}
              x1="0"
              y1={soilChart.yAt(lvl)}
              x2={soilChart.W}
              y2={soilChart.yAt(lvl)}
              stroke={lvl === 0 ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.06)'}
              strokeDasharray={lvl === 0.5 ? '3 3' : undefined}
              strokeWidth="1"
            />
          ))}

          {soilChart.precipBars.map((b) => (
            <rect
              key={b.date}
              x={b.x}
              y={b.y}
              width="4"
              height={b.h}
              rx="1"
              fill="rgba(129, 140, 248, 0.35)"
            />
          ))}

          {soilChart.rootPath.area && (
            <path d={soilChart.rootPath.area} fill="url(#smapRootGrad)" />
          )}
          {soilChart.rootPath.line && (
            <path
              d={soilChart.rootPath.line}
              fill="none"
              stroke="#34d399"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          )}

          {soilChart.topPath.area && (
            <path d={soilChart.topPath.area} fill="url(#smapTopGrad)" />
          )}
          {soilChart.topPath.line && (
            <path
              d={soilChart.topPath.line}
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          )}

          {hoveredIdx !== null && soilChart.pts[hoveredIdx] && (
            <>
              <line
                x1={soilChart.xAt(hoveredIdx)}
                y1={soilChart.padTop}
                x2={soilChart.xAt(hoveredIdx)}
                y2={soilChart.baseY}
                stroke="rgba(255,255,255,0.28)"
                strokeDasharray="2 2"
                strokeWidth="1"
              />
              {soilChart.pts[hoveredIdx].soil_wetness_root !== null && (
                <circle
                  cx={soilChart.xAt(hoveredIdx)}
                  cy={soilChart.yAt(soilChart.pts[hoveredIdx].soil_wetness_root!)}
                  r="3.2"
                  fill="#34d399"
                  stroke="#050811"
                  strokeWidth="1.5"
                />
              )}
              {soilChart.pts[hoveredIdx].soil_wetness_top !== null && (
                <circle
                  cx={soilChart.xAt(hoveredIdx)}
                  cy={soilChart.yAt(soilChart.pts[hoveredIdx].soil_wetness_top!)}
                  r="3.5"
                  fill="#38bdf8"
                  stroke="#050811"
                  strokeWidth="1.5"
                />
              )}
            </>
          )}
        </svg>
      </div>

      {/* Chart Legend & SMAP Summary Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-[10px]">
        <div className="flex items-center gap-3 text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 rounded-full bg-sky-400" />
            <span>Surface SMAP</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 rounded-full bg-emerald-400" />
            <span>Racinaire</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-sm bg-indigo-400/60" />
            <span>Pluie</span>
          </span>
        </div>
        {soilChart.minTop !== null && soilChart.maxTop !== null && (
          <span className="font-mono text-slate-400">
            Min {soilChart.minTop}% · Max {soilChart.maxTop}%
          </span>
        )}
      </div>
    </div>
  );
});

const RiskBreakdownCard = React.memo<{
  factors: HydricRisk['factors'];
  isPhone?: boolean;
}>(({ factors, isPhone = false }) => {
  const rows = useMemo(
    () =>
      factors.map((f) => ({
        ...f,
        pct: Math.min(100, Math.round((f.contribution / f.max) * 100)),
        missing: isMissingMetricValue(f.value),
      })),
    [factors]
  );

  const { t } = useLanguage();
  return (
    <div className={isPhone ? 'space-y-2.5' : 'orbis-section p-3.5 space-y-3'}>
      {!isPhone && (
        <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300">
          {t('telemetry.breakdownTitle')}
        </h3>
      )}
      <div className="space-y-2.5">
        {rows.map((f) => (
          <div key={f.name} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-300 truncate">{f.name}</span>
              <span className="font-mono text-white font-medium shrink-0 inline-flex items-center gap-1 tabular-nums">
                <span className={f.missing ? 'text-slate-400' : 'text-white'}>
                  {f.missing ? 'N/A' : f.value}
                </span>
                <span className="text-slate-500">({f.contribution}/{f.max})</span>
              </span>
            </div>
            <div className="h-1 rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-500"
                style={{ width: `${f.pct}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});

const WeatherNextForecastCard = React.memo<{
  series: WeatherNextData['series'];
  warning?: string;
  onRetry?: () => void;
  isPhone?: boolean;
}>(({ series, warning, onRetry, isPhone = false }) => (
  <div className={isPhone ? 'space-y-2' : 'orbis-section p-3.5 space-y-2'}>
    {!isPhone && (
      <div className="flex items-center justify-between">
        <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300">
          Prévisions WeatherNext (7j)
        </h3>
        <span className="text-[10px] font-mono text-slate-500">Pluie · Bilan</span>
      </div>
    )}
    {series.length === 0 ? (
      <div className="rounded-xl bg-amber-500/[0.08] border border-amber-400/25 px-3 py-2 text-[11px] text-amber-100 flex items-center justify-between gap-2">
        <span className="leading-snug">
          {warning || 'Prévisions 7 jours temporairement indisponibles (Open-Meteo HTTP 429).'}
        </span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="h-7 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[10.5px] font-medium text-amber-200 inline-flex items-center gap-1 shrink-0"
          >
            <MorphIcon icon={RefreshCw} size={11} reducedMotion="user" />
            <span>Réessayer</span>
          </button>
        )}
      </div>
    ) : (
      <div className="divide-y divide-white/[0.06]">
        {series.map((d) => (
          <div key={d.date} className="flex items-center justify-between text-[11px] py-2 gap-1">
            <span className="font-mono text-slate-400 w-11 shrink-0 tabular-nums">{d.date.slice(5)}</span>
            <span className="text-slate-400 tabular-nums">
              {d.temp_min_c ?? 'N/A'}° / <strong className="text-white font-semibold">{d.temp_max_c ?? 'N/A'}°</strong>
            </span>
            <span className="text-sky-300 font-mono w-14 text-right tabular-nums">{d.precip_mm} mm</span>
            <span
              className={`font-mono font-semibold w-16 text-right tabular-nums ${
                d.water_balance_mm < -3 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {d.water_balance_mm > 0 ? '+' : ''}
              {d.water_balance_mm} mm
            </span>
          </div>
        ))}
      </div>
    )}
  </div>
));

const MobileTelemetryAccordion: React.FC<{
  title: string;
  subtitle?: string;
  badge?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, badge, defaultOpen = false, children }) => (
  <details
    open={defaultOpen}
    className="group"
    data-testid="mobile-telemetry-accordion"
  >
    <summary className="min-h-[46px] px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer select-none list-none active:bg-white/[0.03]">
      <div className="min-w-0 flex-1">
        <span className="text-xs font-medium text-white block truncate">{title}</span>
        {subtitle && <span className="text-[10.5px] text-slate-400 block truncate">{subtitle}</span>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {badge && (
          <span className="text-[11px] font-mono font-medium text-slate-300 tabular-nums">
            {badge}
          </span>
        )}
        <MorphIcon
          icon={ChevronDown}
          size={15}
          className="text-slate-400 phi-transition group-open:rotate-180"
          reducedMotion="user"
        />
      </div>
    </summary>
    <div className="orbis-inset-strip px-3.5 pb-3 pt-2.5">{children}</div>
  </details>
);

const SavedZonesCard = React.memo<{
  items: SavedAnalysisDoc[];
  onSelect: (lat: number, lon: number, name?: string) => void;
  onDelete: (id: string) => void;
}>(({ items, onSelect, onDelete }) => {
  const { t } = useLanguage();
  if (items.length === 0) return null;

  return (
    <div className="orbis-section overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-white/[0.07] flex items-center justify-between">
        <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300">
          {t('telemetry.savedZonesTitle')} ({items.length})
        </h3>
        <span className="text-[10px] font-mono text-slate-500">{t('telemetry.synced')}</span>
      </div>
      <div className="divide-y divide-white/[0.06]">
        {items.slice(0, 8).map((item) => (
          <div
            key={item.id}
            className="flex items-center gap-2 px-3.5 py-2.5 hover:bg-white/[0.03] transition-colors"
          >
            <button
              type="button"
              onClick={() => onSelect(item.latitude, item.longitude, item.placeName)}
              className="flex-1 min-w-0 text-left"
            >
              <p className="text-xs font-medium text-white truncate">{item.placeName}</p>
              <p className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                {item.latitude.toFixed(2)}°, {item.longitude.toFixed(2)}° · Score {item.riskScore}/100
              </p>
            </button>
            <button
              type="button"
              onClick={() => onDelete(item.id)}
              aria-label={`Supprimer ${item.placeName}`}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors shrink-0"
            >
              <MorphIcon icon={Trash2} size={13} reducedMotion="user" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
});

interface Props {
  data: AnalysisResponse | null;
  analysisError?: string | null;
  onRetryAnalysis?: () => void;
  activeSpectralIndex?: string;
  spectralTile?: LiveSpectralTile | null;
  compareMode?: boolean;
  compareRightIndex?: string;
  compareRightTile?: LiveSpectralTile | null;
  spectralScope?: SpectralScope;
  onSelectSpectralIndex?: (indexName: string) => void;
  earthScienceLoading?: boolean;
  isSignedIn: boolean;
  savedAnalyses: SavedAnalysisDoc[];
  onSaveAnalysis?: () => Promise<void>;
  onRequireSignIn?: () => Promise<void>;
  onSelectSavedZone: (lat: number, lon: number, name?: string) => void;
  onDeleteSavedZone: (id: string) => void;
  onOpenTimeSeries?: () => void;
  onOpenAlerts?: () => void;
  onOpenSiteResearch?: () => void;
  onOpenVectorStudio?: () => void;
  onOpenMap?: () => void;
  onUseGps?: () => void;
  gpsBusy?: boolean;
  loading?: boolean;
  isPhone?: boolean;
}

export const TelemetryView: React.FC<Props> = React.memo(
  ({
    data,
    analysisError = null,
    onRetryAnalysis,
    activeSpectralIndex,
    spectralTile,
    compareMode,
    compareRightIndex,
    compareRightTile,
    spectralScope,
    onSelectSpectralIndex,
    earthScienceLoading = false,
    isSignedIn,
    savedAnalyses,
    onSaveAnalysis,
    onRequireSignIn,
    onSelectSavedZone,
    onDeleteSavedZone,
    onOpenTimeSeries,
    onOpenAlerts,
    onOpenSiteResearch,
    onOpenVectorStudio,
    onOpenMap,
    onUseGps,
    gpsBusy = false,
    loading = false,
    isPhone = false,
  }) => {
    const { t } = useLanguage();
    if (!data && loading) {
      return <TelemetrySkeleton compact={isPhone} />;
    }

    if (!data) {
      return (
        <section aria-labelledby="empty-telemetry-heading" className="space-y-3">
          {analysisError && (
            <div
              role="alert"
              className="orbis-section p-3.5 border-rose-400/35 space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <MorphIcon icon={AlertTriangle} size={15} className="text-rose-300 shrink-0 mt-0.5" reducedMotion="user" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-semibold text-rose-100">
                    Analyse temporairement indisponible
                  </p>
                  <p className="text-[11px] text-rose-200/85 leading-snug break-words">
                    {analysisError}
                  </p>
                </div>
              </div>
              {onRetryAnalysis && (
                <button
                  type="button"
                  onClick={onRetryAnalysis}
                  className="w-full h-9 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <MorphIcon icon={RefreshCw} size={13} reducedMotion="user" />
                  <span>Réessayer</span>
                </button>
              )}
            </div>
          )}

          <div className="orbis-section p-5 text-center space-y-4">
            <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mx-auto text-sky-300">
              <MorphIcon icon={Gauge} size={20} strokeWidth={1.7} reducedMotion="user" />
            </div>

            <div className="space-y-1.5">
              <h2 id="empty-telemetry-heading" className="text-[15px] font-semibold text-white">
                {t('telemetry.waitingZone')}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed max-w-[280px] mx-auto">
                {t('telemetry.waitingZoneDesc')}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
              {onOpenMap && (
                <button
                  type="button"
                  onClick={onOpenMap}
                  className="min-h-[40px] px-4 rounded-xl bg-sky-400/15 hover:bg-sky-400/22 border border-sky-400/35 text-sky-100 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <MorphIcon icon={MapIcon} size={14} reducedMotion="user" />
                  <span>{t('telemetry.pickOnMap')}</span>
                </button>
              )}
              {onUseGps && (
                <button
                  type="button"
                  onClick={onUseGps}
                  disabled={gpsBusy}
                  className="min-h-[40px] px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-slate-100 text-xs font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <MorphIcon icon={LocateFixed} size={14} className="text-emerald-300" reducedMotion="user" />
                  <span>{gpsBusy ? t('telemetry.locating') : t('telemetry.myGps')}</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-500 pt-2.5 border-t border-white/[0.07]">
              {t('telemetry.footerTags')}
            </p>
          </div>
          <SavedZonesCard
            items={savedAnalyses}
            onSelect={onSelectSavedZone}
            onDelete={onDeleteSavedZone}
          />
        </section>
      );
    }

    const activeIdxName = activeSpectralIndex || data.location.spectral_index || 'NDWI';
    const rootPctBadge =
      data.nasa_power.summary.latest_soil_wetness_root !== null
        ? `${Math.round(data.nasa_power.summary.latest_soil_wetness_root * 100)}%`
        : 'N/A';
    const wxUnavailable = Boolean(data.weathernext.degraded && data.weathernext.series.length === 0);
    const net7d = data.weathernext.summary.net_water_balance_7d_mm;
    const net7dBadge = wxUnavailable ? 'N/A' : `${net7d > 0 ? '+' : ''}${net7d} mm`;

    return (
      <section aria-labelledby="telemetry-heading" className={isPhone ? 'space-y-3' : 'space-y-3.5'}>
        {data.weathernext.degraded && (
          <div
            role="status"
            className="orbis-section px-3.5 py-2.5 border-amber-400/30 flex items-center justify-between gap-2.5"
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <MorphIcon icon={AlertTriangle} size={14} className="text-amber-300 shrink-0 mt-0.5" reducedMotion="user" />
              <p className="text-[11px] text-amber-100 leading-snug">
                {data.weathernext.warning ||
                  'Météo Open-Meteo temporairement limitée (HTTP 429). Données NASA / MODIS / AlphaEarth actives.'}
              </p>
            </div>
            {onRetryAnalysis && (
              <button
                type="button"
                onClick={onRetryAnalysis}
                className="h-7 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[10.5px] font-medium text-amber-200 inline-flex items-center gap-1 shrink-0"
              >
                <MorphIcon icon={RefreshCw} size={11} reducedMotion="user" />
                <span>Réessayer</span>
              </button>
            )}
          </div>
        )}

        <RiskHeroCard
          data={data}
          activeSpectralIndex={activeSpectralIndex}
          spectralTile={spectralTile}
          compareMode={compareMode}
          compareRightIndex={compareRightIndex}
          compareRightTile={compareRightTile}
          spectralScope={spectralScope}
          isSignedIn={isSignedIn}
          onSaveAnalysis={onSaveAnalysis}
          onRequireSignIn={onRequireSignIn}
          onOpenTimeSeries={onOpenTimeSeries}
          onOpenAlerts={onOpenAlerts}
          onOpenSiteResearch={onOpenSiteResearch}
          onOpenVectorStudio={onOpenVectorStudio}
          isPhone={isPhone}
        />
        <WeatherAlertsCard weathernext={data.weathernext} isPhone={isPhone} />
        <HydricKpiGrid nasaPower={data.nasa_power} weathernext={data.weathernext} isPhone={isPhone} />

        {isPhone ? (
          <>
            <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
              <MobileTelemetryAccordion
                title={`Tendance ${activeIdxName} (30j)`}
                subtitle="Évolution spectrale · proxy NASA POWER"
                badge={activeIdxName}
              >
                <React.Suspense
                  fallback={
                    <div className="h-[180px] p-2 space-y-2.5" aria-label="Chargement du graphique spectral">
                      <div className="flex items-center justify-between gap-2">
                        <div className="h-3 w-32 rounded aq-shimmer" />
                        <div className="h-3 w-14 rounded aq-shimmer" />
                      </div>
                      <div className="h-[132px] w-full rounded-xl aq-shimmer" />
                    </div>
                  }
                >
                  <SpectralHistoryChart
                    nasaPower={data.nasa_power}
                    activeSpectralIndex={activeIdxName}
                    threshold={data.location.threshold}
                    onSelectSpectralIndex={onSelectSpectralIndex}
                  />
                </React.Suspense>
              </MobileTelemetryAccordion>

              <MobileTelemetryAccordion
                title="Historique Sol SMAP (30j)"
                subtitle="Humidité surface & racinaire · NASA"
                badge={rootPctBadge}
              >
                <SmapHistoryChart nasaPower={data.nasa_power} />
              </MobileTelemetryAccordion>

              <MobileTelemetryAccordion
                title={t('telemetry.breakdownTitle')}
                subtitle={t('telemetry.breakdownSubtitle')}
                badge={`${data.risk.score}/100`}
              >
                <RiskBreakdownCard factors={data.risk.factors} isPhone />
              </MobileTelemetryAccordion>

              <MobileTelemetryAccordion
                title="Prévisions WeatherNext (7j)"
                subtitle="Températures, pluie & bilan quotidien"
                badge={net7dBadge}
              >
                <WeatherNextForecastCard
                  series={data.weathernext.series}
                  warning={data.weathernext.warning}
                  onRetry={onRetryAnalysis}
                  isPhone
                />
              </MobileTelemetryAccordion>
            </div>

            <EarthScienceCards
              profile={data.earth_science}
              elevationM={data.weathernext.elevation_m}
              loading={earthScienceLoading}
              isPhone
            />
          </>
        ) : (
          <>
            <React.Suspense
              fallback={
                <div
                  className="orbis-section p-4 h-[220px] space-y-3"
                  aria-label="Chargement du graphique spectral"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-3.5 w-40 rounded aq-shimmer" />
                    <div className="h-3.5 w-16 rounded aq-shimmer" />
                  </div>
                  <div className="h-[152px] w-full rounded-xl aq-shimmer" />
                </div>
              }
            >
              <SpectralHistoryChart
                nasaPower={data.nasa_power}
                activeSpectralIndex={activeIdxName}
                threshold={data.location.threshold}
                onSelectSpectralIndex={onSelectSpectralIndex}
              />
            </React.Suspense>
            <SmapHistoryChart nasaPower={data.nasa_power} />
            <RiskBreakdownCard factors={data.risk.factors} />
            <WeatherNextForecastCard
              series={data.weathernext.series}
              warning={data.weathernext.warning}
              onRetry={onRetryAnalysis}
            />
            <EarthScienceCards
              profile={data.earth_science}
              elevationM={data.weathernext.elevation_m}
              loading={earthScienceLoading}
            />
          </>
        )}

        <SavedZonesCard
          items={savedAnalyses}
          onSelect={onSelectSavedZone}
          onDelete={onDeleteSavedZone}
        />
      </section>
    );
  }
);
