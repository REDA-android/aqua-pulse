import React, { useRef, useState } from 'react';
import { Button, Spinner } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  AlertTriangle,
  BarChart3,
  BellPlus,
  Download,
  FileSpreadsheet,
  Pentagon,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AoiDrawMode,
  AoiPolygon,
  ZonalStatsResult,
} from '../../types';
import { fetchZonalStats } from '../../services/api';
import {
  buildAoiGeoJsonExport,
  buildQuickSquareAoi,
  buildZonalStatsCsv,
} from '../../utils/aoiGeometry';
import {
  buildAoiGeoJsonFilename,
  buildAoiStatsCsvFilename,
} from '../../config/brand';

const QUICK_INDICES = ['NDWI', 'NDVI', 'NDMI', 'MNDWI', 'NBR', 'NDBI', 'NDCI', 'DPDD', 'NBLI'];

interface Props {
  targetCoords: { lat: number; lon: number; name?: string };
  activeSpectralIndex: string;
  aoiDrawMode: AoiDrawMode;
  onChangeAoiDrawMode: (mode: AoiDrawMode) => void;
  activeAoi: AoiPolygon | null;
  onChangeAoi: (aoi: AoiPolygon | null) => void;
  onImportGeoJsonFile: (file: File) => void;
  onCreateAlertFromAoi: (aoi: AoiPolygon, indexCode: string, meanVal: number | null) => void;
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const AoiZonalPanel: React.FC<Props> = React.memo(
  ({
    targetCoords,
    activeSpectralIndex,
    aoiDrawMode,
    onChangeAoiDrawMode,
    activeAoi,
    onChangeAoi,
    onImportGeoJsonFile,
    onCreateAlertFromAoi,
  }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [indexCode, setIndexCode] = useState<string>(activeSpectralIndex || 'NDWI');
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [zonal, setZonal] = useState<ZonalStatsResult | null>(null);

    const handleComputeZonal = async () => {
      if (!activeAoi) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchZonalStats({
          polygon: {
            type: 'Polygon',
            coordinates: [activeAoi.ring],
          },
          index: indexCode,
        });
        setZonal(res);
      } catch (err: any) {
        setError(err?.message || 'Impossible de calculer les statistiques zonales.');
      } finally {
        setLoading(false);
      }
    };

    const handleQuickBuffer = () => {
      const aoi = buildQuickSquareAoi(
        targetCoords.lat,
        targetCoords.lon,
        2,
        targetCoords.name ? `AOI · ${targetCoords.name}` : 'Zone AOI (4×4 km)'
      );
      if (aoi) {
        setZonal(null);
        setError(null);
        onChangeAoi(aoi);
      }
    };

    const handleExportGeoJson = () => {
      if (!activeAoi) return;
      const content = buildAoiGeoJsonExport(activeAoi, zonal);
      triggerDownload(
        content,
        buildAoiGeoJsonFilename(activeAoi.name),
        'application/geo+json;charset=utf-8'
      );
    };

    const handleExportCsv = () => {
      if (!activeAoi || !zonal) return;
      const content = buildZonalStatsCsv(activeAoi, zonal);
      triggerDownload(
        content,
        buildAoiStatsCsvFilename(activeAoi.name, zonal.index),
        'text/csv;charset=utf-8'
      );
    };

    return (
      <div className="space-y-3" data-testid="aoi-zonal-panel">
        <input
          ref={fileInputRef}
          type="file"
          accept=".geojson,.json,application/geo+json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              setZonal(null);
              onImportGeoJsonFile(f);
            }
            e.target.value = '';
          }}
          className="hidden"
          aria-hidden="true"
        />

        {/* Drawing & Import Actions */}
        <div className="spatial-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-white">Délimitation AOI &amp; Géométrie</h3>
              <p className="text-[10px] text-slate-400">
                Polygone libre, rectangle, import GeoJSON ou zone rapide
              </p>
            </div>
            {activeAoi && (
              <button
                type="button"
                onClick={() => {
                  setZonal(null);
                  onChangeAoi(null);
                }}
                aria-label="Effacer la zone AOI"
                className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 flex items-center justify-center"
              >
                <MorphIcon icon={Trash2} size={13} reducedMotion="user" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              variant={aoiDrawMode === 'polygon' ? 'filled' : 'glass'}
              tint={aoiDrawMode === 'polygon' ? '#0284c7' : undefined}
              size="sm"
              onClick={() => onChangeAoiDrawMode(aoiDrawMode === 'polygon' ? 'none' : 'polygon')}
              icon={<MorphIcon icon={Pentagon} size={13} reducedMotion="user" />}
              className="aq-glisse-btn"
            >
              Polygone libre
            </Button>

            <Button
              type="button"
              variant={aoiDrawMode === 'rectangle' ? 'filled' : 'glass'}
              tint={aoiDrawMode === 'rectangle' ? '#0284c7' : undefined}
              size="sm"
              onClick={() => onChangeAoiDrawMode(aoiDrawMode === 'rectangle' ? 'none' : 'rectangle')}
              icon={<MorphIcon icon={Square} size={13} reducedMotion="user" />}
              className="aq-glisse-btn"
            >
              Rectangle
            </Button>

            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              icon={<MorphIcon icon={Upload} size={13} reducedMotion="user" />}
              className="aq-glisse-btn"
            >
              Importer GeoJSON
            </Button>

            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={handleQuickBuffer}
              icon={<MorphIcon icon={Sparkles} size={13} className="text-emerald-400" reducedMotion="user" />}
              className="aq-glisse-btn"
            >
              Zone 4×4 km ici
            </Button>
          </div>
        </div>

        {/* Active AOI Summary & Zonal Runner */}
        {activeAoi ? (
          <div className="spatial-card rounded-2xl p-3.5 space-y-3 border border-emerald-400/25">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                  Polygone AOI actif
                </span>
                <h4 className="text-xs font-bold text-white truncate">{activeAoi.name}</h4>
              </div>
              <button
                type="button"
                onClick={handleExportGeoJson}
                className="h-7 px-2 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[10.5px] text-slate-200 inline-flex items-center gap-1 shrink-0"
              >
                <MorphIcon icon={Download} size={12} reducedMotion="user" />
                <span>GeoJSON</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-2">
                <p className="text-[9.5px] text-slate-400">Surface</p>
                <p className="text-xs font-bold font-mono tabular-nums text-white mt-0.5">
                  {activeAoi.areaKm2 >= 1
                    ? `${activeAoi.areaKm2.toFixed(2)} km²`
                    : `${activeAoi.areaHa.toFixed(1)} ha`}
                </p>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-2">
                <p className="text-[9.5px] text-slate-400">Périmètre</p>
                <p className="text-xs font-bold font-mono tabular-nums text-white mt-0.5">
                  {activeAoi.perimeterKm.toFixed(2)} km
                </p>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-2">
                <p className="text-[9.5px] text-slate-400">Sommets</p>
                <p className="text-xs font-bold font-mono tabular-nums text-white mt-0.5">
                  {activeAoi.ring.length - 1}
                </p>
              </div>
            </div>

            <div className="flex items-end gap-2">
              <label className="flex-1 space-y-1">
                <span className="text-[10px] text-slate-400 block">Indice zonal à calculer</span>
                <select
                  aria-label="Indice spectral pour statistiques zonales"
                  value={indexCode}
                  onChange={(e) => setIndexCode(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg bg-slate-900/80 border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                >
                  {Array.from(new Set([activeSpectralIndex, ...QUICK_INDICES].filter(Boolean))).map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>

              <Button
                type="button"
                variant="filled"
                tint="#059669"
                size="sm"
                loading={loading}
                onClick={() => void handleComputeZonal()}
                icon={<MorphIcon icon={BarChart3} size={13} reducedMotion="user" />}
                className="aq-glisse-btn !h-8 shrink-0"
              >
                Calculer stats
              </Button>
            </div>
          </div>
        ) : (
          <div className="spatial-card rounded-2xl p-4 text-center text-xs text-slate-300 leading-relaxed">
            Dessinez un polygone ou un rectangle sur la carte, importez un GeoJSON ou créez une zone 4×4 km pour lancer les statistiques zonales réelles.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="spatial-card rounded-2xl p-3 border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex items-center justify-between gap-2"
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <MorphIcon icon={AlertTriangle} size={14} className="text-rose-400 shrink-0 mt-0.5" reducedMotion="user" />
              <span className="break-words">{error}</span>
            </div>
            {activeAoi && (
              <button
                type="button"
                onClick={() => void handleComputeZonal()}
                disabled={loading}
                className="h-7 px-2.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/45 text-[10.5px] font-semibold text-white shrink-0 disabled:opacity-50"
              >
                Réessayer
              </button>
            )}
          </div>
        )}

        {loading && (
          <div className="spatial-card rounded-2xl p-4 flex items-center justify-center gap-2 text-xs text-emerald-200">
            <Spinner size="sm" className="text-emerald-400" />
            <span>Calcul des statistiques zonales TiTiler sur la scène la plus claire...</span>
          </div>
        )}

        {/* Zonal Statistics Results */}
        {zonal && activeAoi && (
          <div className="spatial-card rounded-2xl p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-white">
                  Stats Zonales · {zonal.index}
                </h4>
                <p className="text-[10px] font-mono text-slate-400">
                  {zonal.scene_date} · Nuages {zonal.cloud_cover_pct}% · {zonal.stats.valid_pixels.toLocaleString('fr-FR')} px ({zonal.stats.valid_percent}%)
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                aria-label="Exporter les statistiques zonales en CSV"
                className="h-7 px-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-[10.5px] font-medium text-sky-200 inline-flex items-center gap-1 shrink-0"
              >
                <MorphIcon icon={FileSpreadsheet} size={12} reducedMotion="user" />
                <span>CSV</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-center">
              {[
                { label: 'Min', val: zonal.stats.min },
                { label: 'Médiane', val: zonal.stats.median },
                { label: 'Moyenne', val: zonal.stats.mean },
                { label: 'P10', val: zonal.stats.p10 },
                { label: 'P90', val: zonal.stats.p90 },
                { label: 'Max', val: zonal.stats.max },
              ].map((m) => (
                <div key={m.label} className="rounded-lg bg-white/[0.04] border border-white/[0.06] py-1.5 px-1">
                  <span className="text-[9.5px] text-slate-400 block">{m.label}</span>
                  <span className="text-xs font-bold font-mono tabular-nums text-white">
                    {m.val !== null ? m.val.toFixed(3) : '—'}
                  </span>
                </div>
              ))}
            </div>

            {zonal.histogram.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] text-slate-400">
                  Distribution spectrale ({zonal.histogram.length} classes · σ = {zonal.stats.std?.toFixed(3) ?? '—'})
                </p>
                <div className="h-32 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={zonal.histogram} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 9 }} />
                      <YAxis tick={{ fill: '#94a3b8', fontSize: 9 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'rgba(10, 15, 28, 0.94)',
                          border: '1px solid rgba(255,255,255,0.14)',
                          borderRadius: '10px',
                          fontSize: '11px',
                        }}
                      />
                      <Bar dataKey="count" name="Pixels" fill="#34d399" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={() => onCreateAlertFromAoi(activeAoi, zonal.index, zonal.stats.mean)}
              icon={<MorphIcon icon={BellPlus} size={13} className="text-amber-300" reducedMotion="user" />}
              className="aq-glisse-btn w-full"
            >
              Créer une alerte automatique sur cette AOI
            </Button>
          </div>
        )}
      </div>
    );
  }
);
