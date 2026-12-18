import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  MapPin,
  Palette,
  RefreshCw,
} from 'lucide-react';
import { generateVectorDiagram } from '../services/api';
import { useLanguage } from '../contexts/LanguageContext';
import { AnalysisResponse, VectorDiagramDocument, VectorDiagramLayer } from '../types';
import {
  moveVectorLayer,
  sanitizeSvgMarkup,
  serializeVectorDiagramToSvg,
  toggleVectorLayerVisibility,
  updateVectorLabelText,
  updateVectorLayerColor,
} from '../utils/svgLayers';

interface Props {
  analysis: AnalysisResponse | null;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  activeSpectralIndex?: string;
}

const SWATCH_COLORS = ['#0ea5e9', '#10b981', '#6366f1', '#f59e0b', '#fb7185', '#94a3b8'];

export const EditableVectorLayersPanel: React.FC<Props> = React.memo(
  ({ analysis, selectedCoords, activeSpectralIndex }) => {
    const { lang, t } = useLanguage();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [doc, setDoc] = useState<VectorDiagramDocument | null>(null);
    const [layers, setLayers] = useState<VectorDiagramLayer[]>([]);
    const [selectedLayerId, setSelectedLayerId] = useState<string>('strata');

    const activeCoords = useMemo(() => {
      if (analysis) {
        return {
          lat: analysis.location.latitude,
          lon: analysis.location.longitude,
          name: analysis.location.name,
        };
      }
      return selectedCoords;
    }, [analysis, selectedCoords]);

    const handleGenerate = async () => {
      if (!activeCoords || loading) return;
      setLoading(true);
      setError(null);
      try {
        const soil = analysis?.earth_science?.soilgrids;
        const seismic = analysis?.earth_science?.usgs_seismic;
        const wetnessRoot = analysis?.nasa_power.summary.latest_soil_wetness_root;
        const res = await generateVectorDiagram({
          latitude: activeCoords.lat,
          longitude: activeCoords.lon,
          placeName: activeCoords.name,
          language: lang,
          elevationM: analysis?.weathernext.elevation_m ?? null,
          soilPh: soil?.ph_h2o ?? null,
          soilTexture: soil?.texture_class ?? null,
          clayPct: soil?.clay_pct ?? null,
          sandPct: soil?.sand_pct ?? null,
          siltPct: soil?.silt_pct ?? null,
          seismicCount: seismic?.event_count ?? null,
          maxQuakeMag: seismic?.max_magnitude ?? null,
          wetnessPct: wetnessRoot !== null && wetnessRoot !== undefined ? wetnessRoot * 100 : null,
          spectralIndex: activeSpectralIndex || analysis?.location.spectral_index || 'NDWI',
        });
        setDoc(res);
        setLayers(res.layers);
        if (res.layers.length > 0 && !res.layers.some((l) => l.id === selectedLayerId)) {
          setSelectedLayerId(res.layers[0].id);
        }
      } catch (err: any) {
        setError(err?.message || 'Génération du diagramme vectoriel impossible.');
      } finally {
        setLoading(false);
      }
    };

    // Auto-generate when coordinates become available and diagram not yet loaded
    useEffect(() => {
      if (activeCoords && !doc && !loading) {
        void handleGenerate();
      }
      // Only trigger initial generation cleanly per activeCoords availability
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeCoords?.lat, activeCoords?.lon]);

    const liveSvg = useMemo(() => {
      if (!doc) return '';
      const raw = serializeVectorDiagramToSvg({
        title: doc.title,
        width: doc.width,
        height: doc.height,
        layers,
      });
      return sanitizeSvgMarkup(raw);
    }, [doc, layers]);

    const activeLayer = useMemo(
      () => layers.find((l) => l.id === selectedLayerId) || layers[0] || null,
      [layers, selectedLayerId]
    );

    const handleExportSvg = () => {
      if (!liveSvg || !doc) return;
      const blob = new Blob([liveSvg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (activeCoords?.name || 'orbis-section')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 32);
      a.href = url;
      a.download = `${slug || 'orbis'}-geology.svg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    return (
      <div className="space-y-3" data-testid="vector-layers-studio">
        {/* Header & Generate Bar */}
        <div className="spatial-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
                <Layers size={14} className="text-emerald-400 shrink-0" />
                <span className="truncate">{t('vector.title')}</span>
              </h2>
              <p className="text-[10.5px] text-slate-400 mt-0.5">{t('vector.subtitle')}</p>
            </div>
            {doc && (
              <span className="text-[10px] font-mono text-emerald-300 shrink-0">{doc.model}</span>
            )}
          </div>

          {activeCoords ? (
            <div className="px-2.5 py-1.5 rounded-xl bg-[#050811] border border-white/[0.08] flex items-center gap-1.5 text-[11px] text-slate-200">
              <MapPin size={12} className="text-sky-400 shrink-0" />
              <span className="truncate font-medium">
                {activeCoords.name ||
                  `${activeCoords.lat.toFixed(3)}°, ${activeCoords.lon.toFixed(3)}°`}
              </span>
            </div>
          ) : (
            <div className="px-2.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-100">
              {t('telemetry.waitingZoneDesc')}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!activeCoords || loading}
              onClick={() => void handleGenerate()}
              data-testid="vector-generate-btn"
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
            >
              {loading ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              <span>{doc ? t('vector.regenerate') : t('vector.generate')}</span>
            </button>

            <button
              type="button"
              disabled={!liveSvg}
              onClick={handleExportSvg}
              data-testid="vector-export-btn"
              className="min-h-[40px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-slate-100 font-semibold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
            >
              <Download size={14} />
              <span>{t('vector.exportSvg')}</span>
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-100 flex items-start gap-2"
          >
            <AlertTriangle size={14} className="text-rose-300 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Interactive Sanitized SVG Canvas */}
        {liveSvg ? (
          <div
            className="spatial-card rounded-2xl p-2 overflow-hidden"
            data-testid="vector-svg-preview"
            dangerouslySetInnerHTML={{ __html: liveSvg }}
          />
        ) : !loading && !activeCoords ? (
          <div className="spatial-card rounded-2xl p-5 text-center space-y-2">
            <h3 className="text-xs font-bold text-white">{t('vector.emptyTitle')}</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">{t('vector.emptyDesc')}</p>
          </div>
        ) : null}

        {/* Editable Layer Stack */}
        {layers.length > 0 && (
          <div className="spatial-card rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                {t('vector.layers')} ({layers.filter((l) => l.visible).length}/{layers.length})
              </h3>
            </div>

            <div className="space-y-1.5" data-testid="vector-layer-list">
              {layers.map((layer, index) => {
                const isSelected = activeLayer?.id === layer.id;
                return (
                  <div
                    key={layer.id}
                    data-layer-row={layer.id}
                    className={`rounded-xl border p-2 transition-colors ${
                      isSelected
                        ? 'bg-sky-500/10 border-sky-400/45'
                        : 'bg-[#050811] border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setLayers((prev) => toggleVectorLayerVisibility(prev, layer.id))
                        }
                        aria-label={
                          layer.visible
                            ? `${t('vector.hidden')} ${layer.name}`
                            : `${t('vector.visible')} ${layer.name}`
                        }
                        data-testid={`toggle-layer-${layer.id}`}
                        className="min-w-[40px] min-h-[40px] rounded-lg bg-white/[0.05] hover:bg-white/10 flex items-center justify-center text-slate-200 shrink-0"
                      >
                        {layer.visible ? (
                          <Eye size={14} className="text-emerald-300" />
                        ) : (
                          <EyeOff size={14} className="text-slate-500" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedLayerId(layer.id)}
                        className="flex-1 min-w-0 min-h-[40px] px-1.5 text-left flex items-center gap-2"
                      >
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                          style={{ backgroundColor: layer.color }}
                        />
                        <span
                          className={`text-xs font-semibold truncate ${
                            layer.visible ? 'text-white' : 'text-slate-500 line-through'
                          }`}
                        >
                          {layer.name}
                        </span>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() =>
                            setLayers((prev) => moveVectorLayer(prev, layer.id, 'up'))
                          }
                          aria-label={`${t('vector.moveUp')} ${layer.name}`}
                          className="min-w-[36px] min-h-[36px] rounded-lg bg-white/[0.04] hover:bg-white/10 flex items-center justify-center text-slate-300 disabled:opacity-30"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={index === layers.length - 1}
                          onClick={() =>
                            setLayers((prev) => moveVectorLayer(prev, layer.id, 'down'))
                          }
                          aria-label={`${t('vector.moveDown')} ${layer.name}`}
                          className="min-w-[36px] min-h-[36px] rounded-lg bg-white/[0.04] hover:bg-white/10 flex items-center justify-center text-slate-300 disabled:opacity-30"
                        >
                          <ArrowDown size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Layer Color & Label Text Editor */}
        {activeLayer && (
          <div className="spatial-card rounded-2xl p-3.5 space-y-3" data-testid="vector-active-editor">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Palette size={12} className="text-sky-400" />
                <span>
                  {activeLayer.name} · {t('vector.color')}
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                {SWATCH_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() =>
                      setLayers((prev) => updateVectorLayerColor(prev, activeLayer.id, hex))
                    }
                    aria-label={`Color ${hex}`}
                    className={`w-6 h-6 rounded-full border transition-transform ${
                      activeLayer.color.toLowerCase() === hex.toLowerCase()
                        ? 'scale-110 border-white ring-2 ring-sky-400/50'
                        : 'border-white/25'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {activeLayer.labels.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
                <span className="text-[10.5px] font-mono text-slate-400 block">
                  {t('vector.labels')}
                </span>
                {activeLayer.labels.map((lbl) => (
                  <input
                    key={lbl.id}
                    type="text"
                    value={lbl.text}
                    onChange={(e) =>
                      setLayers((prev) =>
                        updateVectorLabelText(prev, activeLayer.id, lbl.id, e.target.value)
                      )
                    }
                    aria-label={`Label ${lbl.id}`}
                    data-testid={`edit-label-${lbl.id}`}
                    className="w-full h-9 px-2.5 rounded-xl bg-[#050811] border border-white/10 focus:border-emerald-400/60 focus:outline-none text-xs text-white"
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);
