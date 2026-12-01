import React, { useCallback, useMemo, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Droplets,
  Flame,
  Wind,
  CloudRain,
  Activity,
  Gauge,
  MapPin,
  FileDown,
  Check,
  TrendingUp,
  TrendingDown,
  Minus,
  Bookmark,
  Trash2,
} from 'lucide';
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
}) => {
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportedJustNow, setExportedJustNow] = useState(false);
  const [savingZone, setSavingZone] = useState(false);
  const [savedJustNow, setSavedJustNow] = useState(false);

  const { risk, location, weathernext } = data;

  const { riskConfig, dashOffset } = useMemo(() => {
    const cfg =
      risk.level === 'CRITICAL'
        ? { badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30', stroke: '#fb7185', glow: 'rgba(251,113,133,0.28)' }
        : risk.level === 'HIGH'
        ? { badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30', stroke: '#fbbf24', glow: 'rgba(251,191,36,0.25)' }
        : risk.level === 'MODERATE'
        ? { badge: 'bg-yellow-500/15 text-yellow-200 border-yellow-500/30', stroke: '#facc15', glow: 'rgba(250,204,21,0.22)' }
        : { badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', stroke: '#34d399', glow: 'rgba(52,211,153,0.25)' };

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

  return (
    <div className="spatial-card rounded-2xl p-4 space-y-3">
      <div className="flex items-center gap-4">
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
              strokeDasharray={GAUGE_CIRCUMFERENCE}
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

      {/* Actions: Export PDF Summary + Save to Firestore */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleExportPdf}
          disabled={exportingPdf}
          aria-label="Exporter Rapport PDF complet avec analyses, indices spectraux actifs et graphiques de tendance"
          className={`flex-1 h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-all disabled:opacity-50 whitespace-nowrap ${
            exportedJustNow
              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
              : 'bg-sky-400/15 hover:bg-sky-400/25 text-sky-200 border-sky-400/35 hover:border-sky-400/60'
          }`}
        >
          <MorphIcon
            icon={exportedJustNow ? Check : FileDown}
            size={14}
            strokeWidth={2.2}
            reducedMotion="user"
          />
          <span>{exportedJustNow ? 'Rapport PDF prêt' : 'Exporter Rapport PDF'}</span>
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
          className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-all disabled:opacity-50 ${
            savedJustNow
              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
              : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border-white/10'
          }`}
        >
          <MorphIcon
            icon={savedJustNow ? Check : Bookmark}
            size={14}
            strokeWidth={2.1}
            reducedMotion="user"
          />
          <span>{savedJustNow ? 'Sauvegardé' : 'Sauvegarder'}</span>
        </button>
      </div>
    </div>
  );
});

const HydricKpiGrid = React.memo<{
  nasaPower: NasaPowerData;
  weathernext: WeatherNextData;
}>(({ nasaPower, weathernext }) => {
  const formatted = useMemo(() => {
    const ns = nasaPower.summary;
    const ws = weathernext.summary;
    return {
      netBalanceSign: ws.net_water_balance_7d_mm > 0 ? '+' : '',
      netBalance: ws.net_water_balance_7d_mm,
      precip7d: ws.total_precip_7d_mm,
      et07d: ws.total_et0_7d_mm,
      rootPct: ns.latest_soil_wetness_root !== null ? `${Math.round(ns.latest_soil_wetness_root * 100)}%` : 'N/A',
      topPct: ns.mean_soil_wetness_top !== null ? `${Math.round(ns.mean_soil_wetness_top * 100)}%` : '—',
      maxTemp7d: ws.max_temp_7d_c ?? '—',
      peakTemp30d: ns.peak_temp_max_c ?? '—',
      precip30d: ns.total_precip_30d_mm,
      maxWind7d: ws.max_wind_7d_kmh ?? '—',
    };
  }, [nasaPower.summary, weathernext.summary]);

  return (
    <div className="grid grid-cols-2 gap-2.5">
      <div className="spatial-card rounded-xl p-3 space-y-1">
        <div className="flex items-center gap-1.5 text-sky-400 text-[11px] font-medium">
          <MorphIcon icon={Droplets} size={13} reducedMotion="user" />
          <span>Bilan Eau 7j</span>
        </div>
        <p className="text-lg font-bold text-white tabular-nums tracking-tight">
          {formatted.netBalanceSign}
          {formatted.netBalance} <span className="text-xs font-normal text-slate-400">mm</span>
        </p>
        <p className="text-[10px] text-slate-400 font-mono">
          Pluie {formatted.precip7d} − ET0 {formatted.et07d}
        </p>
      </div>

      <div className="spatial-card rounded-xl p-3 space-y-1">
        <div className="flex items-center gap-1.5 text-emerald-400 text-[11px] font-medium">
          <MorphIcon icon={Activity} size={13} reducedMotion="user" />
          <span>Sol Racinaire</span>
        </div>
        <p className="text-lg font-bold text-white tabular-nums tracking-tight">{formatted.rootPct}</p>
        <p className="text-[10px] text-slate-400 font-mono">SMAP Surf. {formatted.topPct}</p>
      </div>

      <div className="spatial-card rounded-xl p-3 space-y-1">
        <div className="flex items-center gap-1.5 text-amber-400 text-[11px] font-medium">
          <MorphIcon icon={Flame} size={13} reducedMotion="user" />
          <span>Pic Thermique</span>
        </div>
        <p className="text-lg font-bold text-white tabular-nums tracking-tight">
          {formatted.maxTemp7d} <span className="text-xs font-normal text-slate-400">°C</span>
        </p>
        <p className="text-[10px] text-slate-400 font-mono">Max 30j : {formatted.peakTemp30d} °C</p>
      </div>

      <div className="spatial-card rounded-xl p-3 space-y-1">
        <div className="flex items-center gap-1.5 text-indigo-300 text-[11px] font-medium">
          <MorphIcon icon={CloudRain} size={13} reducedMotion="user" />
          <span>Pluie 30j</span>
        </div>
        <p className="text-lg font-bold text-white tabular-nums tracking-tight">
          {formatted.precip30d} <span className="text-xs font-normal text-slate-400">mm</span>
        </p>
        <p className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
          <MorphIcon icon={Wind} size={10} reducedMotion="user" />
          Vent {formatted.maxWind7d} km/h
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
    <div className="spatial-card rounded-2xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
            Historique Sol SMAP (30j)
          </h3>
          <p className="text-[10px] text-slate-500 font-mono">
            {nasaPower.window.start.slice(5)} → {nasaPower.window.end.slice(5)} · NASA SMAP / POWER
          </p>
        </div>
        {soilChart.trendPct !== null && (
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md border ${
              soilChart.trendPct > 1
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : soilChart.trendPct < -1
                ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                : 'bg-white/[0.05] text-slate-300 border-white/10'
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

      {/* Interactive Readout Bar */}
      {activePoint && (
        <div className="flex items-center justify-between text-[10.5px] font-mono px-2.5 py-1.5 rounded-lg bg-[#050811]/80 border border-white/[0.06]">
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
}>(({ factors }) => {
  const rows = useMemo(
    () =>
      factors.map((f) => ({
        ...f,
        pct: Math.min(100, Math.round((f.contribution / f.max) * 100)),
      })),
    [factors]
  );

  return (
    <div className="spatial-card rounded-2xl p-3.5 space-y-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        Décomposition du Risque Hydrique
      </h3>
      <div className="space-y-2.5">
        {rows.map((f) => (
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
}>(({ series }) => (
  <div className="spatial-card rounded-2xl p-3.5 space-y-2">
    <div className="flex items-center justify-between">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
        Prévisions WeatherNext (7j)
      </h3>
      <span className="text-[10px] font-mono text-slate-500">Pluie · Bilan</span>
    </div>
    <div className="divide-y divide-white/[0.05]">
      {series.map((d) => (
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
));

const SavedZonesCard = React.memo<{
  items: SavedAnalysisDoc[];
  onSelect: (lat: number, lon: number, name?: string) => void;
  onDelete: (id: string) => void;
}>(({ items, onSelect, onDelete }) => {
  if (items.length === 0) return null;

  return (
    <div className="spatial-card rounded-2xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
          Zones enregistrées ({items.length})
        </h3>
        <span className="text-[10px] font-mono text-slate-500">Synchronisé</span>
      </div>
      <div className="space-y-1.5">
        {items.slice(0, 8).map((item) => (
          <div
            key={item.id}
            className="flex items-center gap-2 p-2 rounded-xl bg-white/[0.03] border border-white/[0.06] hover:border-sky-400/30 transition-colors"
          >
            <button
              type="button"
              onClick={() => onSelect(item.latitude, item.longitude, item.placeName)}
              className="flex-1 min-w-0 text-left"
            >
              <p className="text-xs font-semibold text-white truncate">{item.placeName}</p>
              <p className="text-[10px] font-mono text-slate-400">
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
}

export const TelemetryView: React.FC<Props> = React.memo(
  ({
    data,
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
  }) => {
    if (!data) {
      return (
        <section aria-labelledby="empty-telemetry-heading" className="space-y-4">
          <div className="py-8 px-4 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center mx-auto text-slate-400">
              <MorphIcon icon={Gauge} size={22} strokeWidth={1.8} reducedMotion="user" />
            </div>
            <div className="space-y-1">
              <h2 id="empty-telemetry-heading" className="text-sm font-bold text-white">
                En attente d'une zone sur Terre
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed max-w-[260px] mx-auto">
                Cliquez sur la carte satellite ou utilisez la barre de recherche pour charger NASA POWER, Open-Meteo, Copernicus, SoilGrids, USGS &amp; GBIF.
              </p>
            </div>
          </div>
          <SavedZonesCard
            items={savedAnalyses}
            onSelect={onSelectSavedZone}
            onDelete={onDeleteSavedZone}
          />
        </section>
      );
    }

    return (
      <section aria-labelledby="telemetry-heading" className="space-y-3.5">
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
        />
        <WeatherAlertsCard weathernext={data.weathernext} />
        <HydricKpiGrid nasaPower={data.nasa_power} weathernext={data.weathernext} />
        <React.Suspense
          fallback={
            <div className="spatial-card rounded-2xl p-4 h-[250px] flex items-center justify-center text-xs text-slate-400">
              Chargement du graphique spectral...
            </div>
          }
        >
          <SpectralHistoryChart
            nasaPower={data.nasa_power}
            activeSpectralIndex={activeSpectralIndex || data.location.spectral_index || 'NDWI'}
            threshold={data.location.threshold}
            onSelectSpectralIndex={onSelectSpectralIndex}
          />
        </React.Suspense>
        <SmapHistoryChart nasaPower={data.nasa_power} />
        <RiskBreakdownCard factors={data.risk.factors} />
        <WeatherNextForecastCard series={data.weathernext.series} />
        <EarthScienceCards
          profile={data.earth_science}
          elevationM={data.weathernext.elevation_m}
          loading={earthScienceLoading}
        />
        <SavedZonesCard
          items={savedAnalyses}
          onSelect={onSelectSavedZone}
          onDelete={onDeleteSavedZone}
        />
      </section>
    );
  }
);
