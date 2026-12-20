import React, { useMemo } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MorphIcon } from 'morphicons/react';
import { TrendingDown, TrendingUp, Minus } from 'lucide';
import type { NasaPowerData } from '../types';
import {
  buildSpectralTimeSeries,
  type SpectralSeriesPoint,
} from '../utils/spectralTimeSeries';

const QUICK_INDICES = ['NDWI', 'NDVI', 'NDMI', 'MNDWI', 'NBR'] as const;

interface TooltipPayloadItem {
  payload?: SpectralSeriesPoint;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  indexName: string;
  accentColor: string;
}

const SpectralTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  indexName,
  accentColor,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }

  const pt = payload[0].payload;
  const formattedVal = pt.indexValue.toFixed(3);

  return (
    <div className="rounded-xl bg-[#060a14]/95 border border-white/15 px-3 py-2 shadow-2xl text-[11px] font-mono space-y-1.5 backdrop-blur-md">
      <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-1">
        <span className="text-slate-400">{pt.date}</span>
        <span className="font-bold tabular-nums" style={{ color: accentColor }}>
          {indexName} {formattedVal}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[10px] tabular-nums">
        <span className="text-slate-400">
          SMAP Surf.{' '}
          <strong className="text-slate-200">
            {pt.soilTopPct !== null ? `${pt.soilTopPct}%` : '—'}
          </strong>
        </span>
        <span className="text-slate-400">
          Racinaire{' '}
          <strong className="text-slate-200">
            {pt.soilRootPct !== null ? `${pt.soilRootPct}%` : '—'}
          </strong>
        </span>
        <span className="text-slate-400">
          Pluie <strong className="text-indigo-300">{pt.precipMm.toFixed(1)} mm</strong>
        </span>
        <span className="text-slate-400">
          Tmax{' '}
          <strong className="text-amber-300">
            {pt.tempMaxC !== null ? `${pt.tempMaxC.toFixed(1)} °C` : '—'}
          </strong>
        </span>
      </div>
    </div>
  );
};

interface Props {
  nasaPower: NasaPowerData;
  activeSpectralIndex: string;
  threshold?: number;
  onSelectSpectralIndex?: (indexName: string) => void;
}

export const SpectralHistoryChart: React.FC<Props> = React.memo(
  ({ nasaPower, activeSpectralIndex, threshold = 0.05, onSelectSpectralIndex }) => {
    const normalizedIndex = (activeSpectralIndex || 'NDWI').trim().toUpperCase();

    const series = useMemo(
      () => buildSpectralTimeSeries(nasaPower, normalizedIndex),
      [nasaPower, normalizedIndex]
    );

    const quickChoices = useMemo(() => {
      const list: string[] = [...QUICK_INDICES];
      if (!list.includes(normalizedIndex)) {
        list.unshift(normalizedIndex);
      }
      return list;
    }, [normalizedIndex]);

    const maxPrecip = useMemo(() => {
      if (!series) return 20;
      const peak = Math.max(...series.points.map((p) => p.precipMm), 0);
      return Math.max(12, Math.ceil(peak * 2.4));
    }, [series]);

    if (!series) {
      return null;
    }

    const { stats, meta } = series;
    const trendDirection =
      stats.delta === null
        ? 'flat'
        : stats.delta > 0.015
        ? 'up'
        : stats.delta < -0.015
        ? 'down'
        : 'flat';

    const trendColorClass =
      trendDirection === 'up'
        ? 'text-emerald-300'
        : trendDirection === 'down'
        ? 'text-rose-300'
        : 'text-slate-300';

    const showThresholdLine =
      threshold >= series.yDomain[0] && threshold <= series.yDomain[1];

    return (
      <section
        aria-label={`Variation temporelle de l'index spectral ${series.indexName} sur 30 jours`}
        className="orbis-section p-3.5 space-y-3"
      >
        {/* Header: Title + Unboxed Metadata + Delta Readout */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold text-white tracking-tight">
                Tendance {series.indexName} (30j · proxy NASA POWER)
              </h3>
            </div>
            <p className="text-[10.5px] font-mono text-slate-400 truncate">
              {meta.labelFr} · {nasaPower.window.start.slice(5)} → {nasaPower.window.end.slice(5)}
            </p>
          </div>

          {stats.delta !== null && (
            <div
              className={`shrink-0 flex items-center gap-1 text-[11px] font-mono font-semibold tabular-nums ${trendColorClass}`}
              title="Évolution entre les 5 premiers et les 5 derniers jours"
            >
              <MorphIcon
                icon={
                  trendDirection === 'up'
                    ? TrendingUp
                    : trendDirection === 'down'
                    ? TrendingDown
                    : Minus
                }
                size={12}
                reducedMotion="user"
              />
              <span>
                {stats.delta >= 0 ? '+' : ''}
                {stats.delta.toFixed(3)}
              </span>
            </div>
          )}
        </div>

        {/* Interactive Segmented Selector for Spectral Indices */}
        {onSelectSpectralIndex && (
          <div
            role="tablist"
            aria-label="Choisir l'index spectral à visualiser sur 30 jours"
            className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.03] border border-white/[0.07] overflow-x-auto no-scrollbar"
          >
            {quickChoices.map((idx) => {
              const isSelected = idx === series.indexName;
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onSelectSpectralIndex(idx)}
                  className={`flex-1 min-w-[50px] h-7 px-2 rounded-lg text-[10.5px] font-mono font-semibold whitespace-nowrap shrink-0 phi-transition ${
                    isSelected
                      ? 'bg-white/14 text-white border border-white/15'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  {idx}
                </button>
              );
            })}
          </div>
        )}

        {/* Calibrated Recharts ComposedChart (30-Day Index Area + Daily Rainfall Bars) */}
        <div className="w-full min-w-0 h-[196px]" data-testid="spectral-recharts-container">
          <ResponsiveContainer width="100%" height={196}>
            <ComposedChart
              data={series.points}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient id={meta.gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={meta.accentColor} stopOpacity={0.34} />
                  <stop offset="100%" stopColor={meta.accentColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>

              <CartesianGrid
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray="3 3"
                vertical={false}
              />

              <XAxis
                dataKey="shortDate"
                tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'ui-monospace, SFMono-Regular, monospace' }}
                axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                tickLine={false}
                minTickGap={24}
              />

              <YAxis
                yAxisId="index"
                domain={series.yDomain}
                tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'ui-monospace, SFMono-Regular, monospace' }}
                axisLine={false}
                tickLine={false}
                width={44}
                tickFormatter={(val: number) =>
                  series.yDomain[0] < 0 && val > 0 ? `+${Number(val).toFixed(2)}` : Number(val).toFixed(2)
                }
              />

              <YAxis
                yAxisId="precip"
                orientation="right"
                domain={[0, maxPrecip]}
                hide
              />

              <Tooltip
                cursor={{ stroke: 'rgba(255,255,255,0.22)', strokeDasharray: '2 2' }}
                content={
                  <SpectralTooltip
                    indexName={series.indexName}
                    accentColor={meta.accentColor}
                  />
                }
              />

              {showThresholdLine && (
                <ReferenceLine
                  yAxisId="index"
                  y={threshold}
                  stroke="rgba(255,255,255,0.24)"
                  strokeDasharray="4 4"
                />
              )}

              <Bar
                yAxisId="precip"
                dataKey="precipMm"
                name="Pluie (mm)"
                fill="rgba(129, 140, 248, 0.32)"
                radius={[2, 2, 0, 0]}
                barSize={5}
                isAnimationActive={false}
              />

              <Area
                yAxisId="index"
                type="monotone"
                dataKey="indexValue"
                name={series.indexName}
                stroke={meta.accentColor}
                strokeWidth={2}
                fill={`url(#${meta.gradientId})`}
                dot={false}
                activeDot={{
                  r: 4,
                  fill: meta.accentColor,
                  stroke: '#050811',
                  strokeWidth: 2,
                }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Precision Tabular Stats Strip + Legend */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.06] font-mono tabular-nums">
          <div>
            <p className="text-[10px] text-slate-500">Actuel ({series.indexName})</p>
            <p className="text-xs font-semibold text-white">
              {series.yDomain[0] < 0 && stats.latest > 0 ? '+' : ''}
              {stats.latest.toFixed(3)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-slate-500">Moyenne 30j</p>
            <p className="text-xs font-semibold text-slate-200">
              {series.yDomain[0] < 0 && stats.mean > 0 ? '+' : ''}
              {stats.mean.toFixed(3)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-slate-500">Min / Max</p>
            <p className="text-xs font-semibold text-slate-200">
              {stats.min.toFixed(2)} / {stats.max.toFixed(2)}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-0.5 rounded-full"
                style={{ backgroundColor: meta.accentColor }}
              />
              <span>{series.indexName}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-sm bg-indigo-400/50" />
              <span>Pluie NASA POWER</span>
            </span>
          </div>
          <span className="font-mono text-slate-500 truncate">{series.points.length} jours</span>
        </div>
      </section>
    );
  }
);
