import React, { useEffect, useMemo, useState } from 'react';
import { Button, Spinner } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  AlertTriangle,
  CalendarRange,
  Columns2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BiDateCompareState,
  MultiDateTimeSeriesResult,
} from '../../types';
import { fetchMultiDateTimeSeries } from '../../services/api';

const QUICK_INDICES = ['NDWI', 'NDVI', 'NDMI', 'MNDWI', 'NBR', 'NDBI', 'NDCI', 'DPDD', 'NBLI'];

interface Props {
  targetCoords: { lat: number; lon: number; name?: string };
  activeSpectralIndex: string;
  biDateCompare: BiDateCompareState | null;
  onActivateBiDateCompare: (compare: BiDateCompareState | null) => void;
}

export const MultiDateSeriesPanel: React.FC<Props> = React.memo(
  ({ targetCoords, activeSpectralIndex, biDateCompare, onActivateBiDateCompare }) => {
    const [indexCode, setIndexCode] = useState<string>(activeSpectralIndex || 'NDWI');
    const [months, setMonths] = useState<number>(12);
    const [maxCloud, setMaxCloud] = useState<number>(35);
    const [showNasaOverlay, setShowNasaOverlay] = useState<boolean>(true);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [series, setSeries] = useState<MultiDateTimeSeriesResult | null>(null);
    const [beforeDate, setBeforeDate] = useState<string>('');
    const [afterDate, setAfterDate] = useState<string>('');

    useEffect(() => {
      if (activeSpectralIndex && QUICK_INDICES.includes(activeSpectralIndex.toUpperCase())) {
        setIndexCode(activeSpectralIndex.toUpperCase());
      }
    }, [activeSpectralIndex]);

    const runQuery = async (overrideIndex?: string, overrideMonths?: number) => {
      const idx = overrideIndex ?? indexCode;
      const m = overrideMonths ?? months;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchMultiDateTimeSeries({
          lat: targetCoords.lat,
          lon: targetCoords.lon,
          index: idx,
          months: m,
          maxCloudPct: maxCloud,
        });
        setSeries(res);
        if (res.points.length >= 2) {
          setBeforeDate(res.points[0].date);
          setAfterDate(res.points[res.points.length - 1].date);
        } else {
          setBeforeDate('');
          setAfterDate('');
        }
      } catch (err: any) {
        setError(err?.message || 'Impossible de charger la série temporelle STAC.');
      } finally {
        setLoading(false);
      }
    };

    const chartData = useMemo(() => {
      if (!series) return [];
      const nasaByDate = series.nasa_baseline.series;
      return series.points.map((pt) => {
        // Find closest NASA POWER climate bucket for date
        let closestSoil: number | null = null;
        let closestPrecip: number | null = null;
        if (nasaByDate.length > 0) {
          const ptMs = Date.parse(pt.date);
          let bestDiff = Infinity;
          for (const n of nasaByDate) {
            const diff = Math.abs(Date.parse(n.date) - ptMs);
            if (diff < bestDiff) {
              bestDiff = diff;
              closestSoil = n.soil_wetness_root !== null ? Math.round(n.soil_wetness_root * 100) : null;
              closestPrecip = n.precip_mm;
            }
          }
        }
        return {
          date: pt.date,
          shortDate: pt.date.slice(2, 10),
          value: pt.value,
          zScore: pt.z_score,
          anomaly: pt.anomaly,
          cloud: pt.cloud_cover_pct,
          soilPct: closestSoil,
          precipMm: closestPrecip,
        };
      });
    }, [series]);

    const handleLaunchBiDate = () => {
      if (!series || !beforeDate || !afterDate) return;
      const beforePt = series.points.find((p) => p.date === beforeDate);
      const afterPt = series.points.find((p) => p.date === afterDate);
      if (!beforePt || !afterPt) return;
      onActivateBiDateCompare({
        index: series.index,
        sensor: series.sensor,
        beforeDate: beforePt.date,
        afterDate: afterPt.date,
        beforeTileUrl: beforePt.tile_url,
        afterTileUrl: afterPt.tile_url,
        beforeValue: beforePt.value,
        afterValue: afterPt.value,
        legend: series.legend,
      });
    };

    const anomalyBadge = useMemo(() => {
      const a = series?.stats.latest_anomaly;
      if (!a || a === 'normal') {
        return { label: 'Normal', textCls: 'text-emerald-300', dotCls: 'bg-emerald-400' };
      }
      if (a === 'anomaly_low') {
        return { label: 'Anomalie Basse', textCls: 'text-rose-300', dotCls: 'bg-rose-400' };
      }
      if (a === 'anomaly_high') {
        return { label: 'Anomalie Haute', textCls: 'text-sky-300', dotCls: 'bg-sky-400' };
      }
      return { label: 'Vigilance', textCls: 'text-amber-300', dotCls: 'bg-amber-400' };
    }, [series?.stats.latest_anomaly]);

    return (
      <div className="space-y-3" data-testid="multidate-series-panel">
        {/* Controls Card */}
        <div className="orbis-section overflow-hidden">
          <div className="p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <MorphIcon icon={CalendarRange} size={15} className="text-sky-400 shrink-0" reducedMotion="user" />
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-white truncate">
                    Séries STAC &amp; Anomalies Z-score
                  </h3>
                  <p
                    className={`text-[10.5px] text-slate-400 truncate ${
                      targetCoords.name ? '' : 'font-mono tabular-nums'
                    }`}
                  >
                    {targetCoords.name || `${targetCoords.lat.toFixed(4)}, ${targetCoords.lon.toFixed(4)}`}
                  </p>
                </div>
              </div>
              {series && (
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  loading={loading}
                  onClick={() => void runQuery()}
                  icon={<MorphIcon icon={RefreshCw} size={12} reducedMotion="user" />}
                  className="aq-glisse-btn shrink-0"
                >
                  Actualiser
                </Button>
              )}
            </div>

            {/* Index & Horizon selectors */}
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] font-medium text-slate-400 block">Indice</span>
                <select
                  aria-label="Indice spectral de la série temporelle"
                  value={indexCode}
                  onChange={(e) => setIndexCode(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs text-white focus:outline-none focus:border-sky-400/60"
                >
                  {Array.from(new Set([activeSpectralIndex, ...QUICK_INDICES].filter(Boolean))).map((code) => (
                    <option key={code} value={code} className="bg-slate-900 text-white">
                      {code}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-medium text-slate-400 block">Horizon</span>
                <select
                  aria-label="Horizon temporel en mois"
                  value={months}
                  onChange={(e) => setMonths(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs text-white focus:outline-none focus:border-sky-400/60"
                >
                  <option value={6} className="bg-slate-900 text-white">6 mois</option>
                  <option value={12} className="bg-slate-900 text-white">12 mois</option>
                  <option value={24} className="bg-slate-900 text-white">24 mois</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-medium text-slate-400 block">Nuages max</span>
                <select
                  aria-label="Couverture nuageuse maximale"
                  value={maxCloud}
                  onChange={(e) => setMaxCloud(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs text-white focus:outline-none focus:border-sky-400/60"
                >
                  <option value={15} className="bg-slate-900 text-white">≤ 15%</option>
                  <option value={35} className="bg-slate-900 text-white">≤ 35%</option>
                  <option value={60} className="bg-slate-900 text-white">≤ 60%</option>
                </select>
              </label>
            </div>
          </div>

          {!loading && !series && !error && (
            <div className="orbis-inset-strip border-t border-white/[0.07] p-3.5 space-y-2.5">
              <p className="text-[11.5px] text-slate-300 leading-relaxed">
                Lancez une extraction multi-dates sur <strong className="text-white">{indexCode}</strong> pour détecter les anomalies saisonnières (Z-score) et comparer deux dates Avant / Après sur la carte.
              </p>
              <Button
                type="button"
                variant="glass"
                tint="#38bdf8"
                size="sm"
                onClick={() => void runQuery()}
                icon={<MorphIcon icon={RefreshCw} size={12} reducedMotion="user" />}
                className="aq-glisse-btn w-full"
              >
                Extraire {months} mois de scènes STAC
              </Button>
            </div>
          )}
        </div>

        {error && (
          <div className="orbis-section p-3 border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-start gap-2">
            <MorphIcon icon={AlertTriangle} size={14} className="text-rose-400 shrink-0 mt-0.5" reducedMotion="user" />
            <span>{error}</span>
          </div>
        )}

        {loading && !series && (
          <div className="orbis-section p-5 flex items-center justify-center gap-2.5 text-xs text-sky-200">
            <Spinner size="sm" className="text-sky-400" />
            <span>Échantillonnage des scènes STAC réelles &amp; baseline NASA POWER...</span>
          </div>
        )}

        {series && (
          <>
            {/* KPI Summary Grid */}
            <div className="orbis-hairline-grid grid-cols-2">
              <div className="orbis-cell p-3 space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-slate-400">Dernier Z-score</span>
                  <span className={`inline-flex items-center gap-1 text-[9.5px] font-semibold ${anomalyBadge.textCls}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${anomalyBadge.dotCls}`} />
                    <span>{anomalyBadge.label}</span>
                  </span>
                </div>
                <p className="text-base font-bold font-mono tabular-nums text-white">
                  {series.stats.latest_z_score !== null
                    ? `${series.stats.latest_z_score > 0 ? '+' : ''}${series.stats.latest_z_score.toFixed(2)}σ`
                    : '—'}
                </p>
                <p className="text-[10px] text-slate-400 font-mono truncate tabular-nums">
                  Val: {series.stats.latest_value?.toFixed(3) ?? '—'} · Moy: {series.stats.mean?.toFixed(3) ?? '—'}
                </p>
              </div>

              <div className="orbis-cell p-3 space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-slate-400">Tendance / an</span>
                  <MorphIcon
                    icon={(series.stats.trend_per_year ?? 0) >= 0 ? TrendingUp : TrendingDown}
                    size={13}
                    className={(series.stats.trend_per_year ?? 0) >= 0 ? 'text-emerald-400' : 'text-amber-400'}
                    reducedMotion="user"
                  />
                </div>
                <p className="text-base font-bold font-mono tabular-nums text-white">
                  {series.stats.trend_per_year !== null
                    ? `${series.stats.trend_per_year >= 0 ? '+' : ''}${series.stats.trend_per_year.toFixed(3)}`
                    : '—'}
                </p>
                <p className="text-[10px] text-slate-400 font-mono truncate tabular-nums">
                  {series.stats.count} scènes · {series.stats.anomaly_count} anomalie(s)
                </p>
              </div>
            </div>

            {/* Multi-date STAC + NASA POWER Chart */}
            <div className="orbis-section p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-[11px] font-semibold text-white">
                    Évolution {series.index} ({series.sensor})
                  </h4>
                  <p className="text-[10px] text-slate-400">
                    Scènes réelles + humidité racinaire NASA POWER ({series.nasa_baseline.days}j)
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showNasaOverlay}
                    onChange={(e) => setShowNasaOverlay(e.target.checked)}
                    className="rounded border-white/20 bg-slate-900 accent-emerald-400"
                  />
                  <span>NASA Sol</span>
                </label>
              </div>

              {chartData.length === 0 ? (
                <p className="text-xs text-amber-300 py-4 text-center">
                  Aucune scène exploitable sur cet horizon. Augmentez le seuil nuageux.
                </p>
              ) : (
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 6, right: 6, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                      <XAxis dataKey="shortDate" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <YAxis
                        yAxisId="left"
                        domain={['auto', 'auto']}
                        tickFormatter={(v) => Number(v).toFixed(2)}
                        tick={{ fill: '#7dd3fc', fontSize: 10 }}
                      />
                      <YAxis yAxisId="zscore" hide domain={[-3.5, 3.5]} />
                      {showNasaOverlay && (
                        <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tick={{ fill: '#34d399', fontSize: 9 }} />
                      )}
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'rgba(10, 15, 28, 0.94)',
                          border: '1px solid rgba(255,255,255,0.14)',
                          borderRadius: '12px',
                          fontSize: '11px',
                        }}
                      />
                      {series.stats.mean !== null && (
                        <ReferenceLine
                          yAxisId="left"
                          y={series.stats.mean}
                          stroke="#94a3b8"
                          strokeDasharray="4 4"
                        />
                      )}
                      {showNasaOverlay && (
                        <Bar
                          yAxisId="right"
                          dataKey="soilPct"
                          name="Humidité Sol (%)"
                          fill="rgba(52, 211, 153, 0.22)"
                          radius={[3, 3, 0, 0]}
                        />
                      )}
                      <Area
                        yAxisId="left"
                        type="monotone"
                        dataKey="value"
                        name={series.index}
                        stroke="#38bdf8"
                        strokeWidth={2}
                        fill="rgba(56, 189, 248, 0.16)"
                        dot={{ r: 3.5, fill: '#38bdf8', stroke: '#0f172a', strokeWidth: 1.5 }}
                        activeDot={{ r: 5 }}
                      />
                      <Line
                        yAxisId="zscore"
                        type="monotone"
                        dataKey="zScore"
                        name="Z-score (σ)"
                        stroke="#fbbf24"
                        strokeWidth={1.5}
                        strokeDasharray="3 2"
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Bi-Date Before / After Map Comparator */}
            {series.points.length >= 2 && (
              <div className="orbis-section overflow-hidden">
                <div className="p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MorphIcon icon={Columns2} size={14} className="text-sky-400" reducedMotion="user" />
                      <h4 className="text-xs font-bold text-white">Comparateur Bi-Date Avant / Après</h4>
                    </div>
                    {biDateCompare && (
                      <button
                        type="button"
                        onClick={() => onActivateBiDateCompare(null)}
                        className="text-[10px] text-rose-300 hover:text-rose-200 inline-flex items-center gap-1"
                      >
                        <MorphIcon icon={X} size={11} reducedMotion="user" />
                        <span>Quitter</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] text-sky-300 font-medium block">Avant (Gauche)</span>
                      <select
                        aria-label="Date Avant pour comparaison bi-date"
                        value={beforeDate}
                        onChange={(e) => setBeforeDate(e.target.value)}
                        className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-[11px] font-mono text-white focus:outline-none focus:border-sky-400/60"
                      >
                        {series.points.map((pt) => (
                          <option key={`before-${pt.date}`} value={pt.date} className="bg-slate-900 text-white">
                            {pt.date} ({pt.value.toFixed(2)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-emerald-300 font-medium block">Après (Droite)</span>
                      <select
                        aria-label="Date Après pour comparaison bi-date"
                        value={afterDate}
                        onChange={(e) => setAfterDate(e.target.value)}
                        className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-[11px] font-mono text-white focus:outline-none focus:border-sky-400/60"
                      >
                        {series.points.map((pt) => (
                          <option key={`after-${pt.date}`} value={pt.date} className="bg-slate-900 text-white">
                            {pt.date} ({pt.value.toFixed(2)})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                <div className="orbis-inset-strip border-t border-white/[0.07] px-3.5 py-2.5">
                  <Button
                    type="button"
                    variant="glass"
                    tint="#38bdf8"
                    size="sm"
                    disabled={!beforeDate || !afterDate || beforeDate === afterDate}
                    onClick={handleLaunchBiDate}
                    icon={<MorphIcon icon={Columns2} size={13} reducedMotion="user" />}
                    className="aq-glisse-btn w-full"
                  >
                    Comparer Avant / Après sur la carte
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    );
  }
);
