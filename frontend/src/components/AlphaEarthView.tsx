import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AnalysisResponse } from '../types';
import { Layers, Copy, Check, Satellite, Sliders, Code2, CheckCircle2, KeyRound } from 'lucide-react';

interface Props {
  data: AnalysisResponse | null;
}

type OverlayMode = 'alphaearth' | 'ndwi' | 'none';

export const AlphaEarthView: React.FC<Props> = ({ data }) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const geeLayerRef = useRef<L.TileLayer | null>(null);
  const roiCircleRef = useRef<L.Circle | null>(null);

  const [overlayMode, setOverlayMode] = useState<OverlayMode>('alphaearth');
  const [opacity, setOpacity] = useState<number>(0.8);
  const [copied, setCopied] = useState(false);

  const lat = data?.location.latitude;
  const lon = data?.location.longitude;
  const radiusM = data?.location.radius_m ?? 2000;
  const driftUrl = data?.alphaearth_gee.tile_url ?? null;
  const ndwiUrl = data?.alphaearth_gee.ndwi_tile_url ?? null;

  // Initialize embedded GEE map
  useEffect(() => {
    if (!mapContainerRef.current || lat === undefined || lon === undefined) return;

    if (!mapRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [lat, lon],
        zoom: 13,
        zoomControl: true,
        attributionControl: true,
      });

      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Esri Satellite × Google Earth Engine',
          maxZoom: 18,
        }
      ).addTo(map);

      mapRef.current = map;
    } else {
      mapRef.current.setView([lat, lon], 13);
    }

    const map = mapRef.current;

    if (roiCircleRef.current) {
      roiCircleRef.current.remove();
    }
    roiCircleRef.current = L.circle([lat, lon], {
      radius: radiusM,
      color: '#38bdf8',
      weight: 2,
      dashArray: '6 4',
      fillColor: '#0284c7',
      fillOpacity: driftUrl ? 0.04 : 0.14,
    }).addTo(map);

    return () => {
      // Keep instance alive across overlay switches; cleanup on unmount below
    };
  }, [lat, lon, radiusM, driftUrl]);

  // Cleanup map on unmount
  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Update live GEE Tile Layer overlay automatically
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (geeLayerRef.current) {
      geeLayerRef.current.remove();
      geeLayerRef.current = null;
    }

    const activeUrl =
      overlayMode === 'alphaearth'
        ? driftUrl
        : overlayMode === 'ndwi'
        ? ndwiUrl
        : null;

    if (activeUrl) {
      geeLayerRef.current = L.tileLayer(activeUrl, {
        opacity,
        maxZoom: 18,
      }).addTo(map);
    }
  }, [overlayMode, opacity, driftUrl, ndwiUrl]);

  if (!data) {
    return (
      <section aria-labelledby="empty-ae-heading" className="rounded-2xl bg-slate-900/60 border border-slate-800 p-8 text-center space-y-2">
        <Layers className="w-10 h-10 text-slate-500 mx-auto" aria-hidden="true" />
        <h2 id="empty-ae-heading" className="text-base font-bold text-white">
          Carte Google Earth Engine en attente
        </h2>
        <p className="text-xs text-slate-400">
          Choisissez une zone dans l'onglet <strong>Carte</strong> : le moteur AlphaEarth 64D s'exécute automatiquement en arrière-plan.
        </p>
      </section>
    );
  }

  const { alphaearth_gee, location } = data;
  const isLive = alphaearth_gee.mode === 'live_gee';

  const handleCopy = () => {
    navigator.clipboard.writeText(alphaearth_gee.gee_editor_script);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section aria-labelledby="ae-heading" className="space-y-4">
      {/* Header Status Card */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Satellite className="w-3.5 h-3.5" aria-hidden="true" />
              Carte GEE Intégrée — Exécution Arrière-Plan
            </span>
            <h2 id="ae-heading" className="text-base font-bold text-white mt-1">
              AlphaEarth 64D ({alphaearth_gee.years.join(' → ')}) • {location.name}
            </h2>
          </div>
          <span
            className={`text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 flex items-center gap-1 ${
              isLive
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            }`}
          >
            {isLive ? <CheckCircle2 className="w-3 h-3" /> : <KeyRound className="w-3 h-3" />}
            {isLive ? 'LIVE GEE' : 'AUTH REQUISE'}
          </span>
        </div>

        {/* Live Metrics */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Dérive Cosinus Moyenne</span>
            <span className="font-mono text-white font-bold text-lg">
              {alphaearth_gee.mean_cosine_drift !== null
                ? alphaearth_gee.mean_cosine_drift.toFixed(4)
                : 'En attente GEE'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Pic Local (P90)</span>
            <span className="font-mono text-cyan-300 font-bold text-lg">
              {alphaearth_gee.p90_cosine_drift !== null
                ? alphaearth_gee.p90_cosine_drift.toFixed(4)
                : `Rayon ${alphaearth_gee.radius_m / 1000} km`}
            </span>
          </div>
        </div>
      </div>

      {/* Embedded Live Google Earth Engine Map */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden shadow-2xl">
        {/* Layer Switcher & Opacity Bar */}
        <div className="p-3 border-b border-slate-800 space-y-2.5">
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Sélecteur de couche Google Earth Engine">
            <button
              type="button"
              onClick={() => setOverlayMode('alphaearth')}
              className={`min-h-[40px] px-2 rounded-lg text-[11px] font-bold border transition-colors ${
                overlayMode === 'alphaearth'
                  ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              AlphaEarth 64D
            </button>
            <button
              type="button"
              onClick={() => setOverlayMode('ndwi')}
              className={`min-h-[40px] px-2 rounded-lg text-[11px] font-bold border transition-colors ${
                overlayMode === 'ndwi'
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              Eau (NDWI S2)
            </button>
            <button
              type="button"
              onClick={() => setOverlayMode('none')}
              className={`min-h-[40px] px-2 rounded-lg text-[11px] font-bold border transition-colors ${
                overlayMode === 'none'
                  ? 'bg-slate-700 text-white border-slate-500'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              Satellite Pur
            </button>
          </div>

          {isLive && overlayMode !== 'none' && (
            <div className="flex items-center gap-3 text-xs text-slate-300">
              <Sliders className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
              <label htmlFor="gee-opacity-slider" className="text-[11px] shrink-0">
                Opacité couche :
              </label>
              <input
                id="gee-opacity-slider"
                name="gee_opacity"
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={opacity}
                onChange={(e) => setOpacity(parseFloat(e.target.value))}
                className="flex-1 accent-cyan-400"
              />
              <span className="font-mono text-[11px] w-9 text-right">{Math.round(opacity * 100)}%</span>
            </div>
          )}
        </div>

        {/* Live Map Container */}
        <div
          ref={mapContainerRef}
          className="w-full h-[340px]"
          aria-label="Carte Google Earth Engine intégrée avec couche AlphaEarth 64D"
        />

        {/* Legend Footer */}
        <div className="px-3.5 py-2.5 bg-slate-950 border-t border-slate-800 space-y-1.5">
          <div className="flex justify-between text-[10px] font-mono text-slate-400">
            <span>{overlayMode === 'ndwi' ? 'Sol sec (-0.5)' : 'Stable (0.00)'}</span>
            <span>{overlayMode === 'ndwi' ? 'Eau libre (+0.5)' : 'Dérive critique (0.35+)'}</span>
          </div>
          <div
            className="h-2 rounded-full"
            style={{
              background:
                overlayMode === 'ndwi'
                  ? 'linear-gradient(to right, #7c2d12, #d97706, #fef08a, #38bdf8, #1d4ed8)'
                  : 'linear-gradient(to right, #0f172a, #0284c7, #10b981, #f59e0b, #ef4444)',
            }}
          />
          {!isLive && (
            <p className="text-[11px] text-amber-300/90 pt-1 leading-snug">
              Pour activer les tuiles GEE en direct sur cette carte : lancez{' '}
              <code className="bg-slate-900 px-1.5 py-0.5 rounded text-cyan-300">
                earthengine authenticate
              </code>{' '}
              une seule fois (ou déployez sur Cloud Run).
            </p>
          )}
        </div>
      </div>

      {/* Collapsed Background Script Inspector (Hidden by default) */}
      <details className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
        <summary className="px-4 py-3 text-xs font-semibold text-slate-300 cursor-pointer flex items-center justify-between hover:bg-slate-800/50">
          <span className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-slate-400" aria-hidden="true" />
            <span>Mode avancé : voir le script GEE exécuté en arrière-plan</span>
          </span>
          <span className="text-[10px] font-mono text-slate-500">{alphaearth_gee.dataset_id}</span>
        </summary>
        <div className="p-3 border-t border-slate-800 space-y-2 bg-slate-950">
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copier le script GEE"
            className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-800 text-slate-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-700"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copié' : 'Copier le script'}</span>
          </button>
          <pre className="text-[11px] font-mono text-emerald-200 overflow-x-auto leading-relaxed">
            <code>{alphaearth_gee.gee_editor_script}</code>
          </pre>
        </div>
      </details>
    </section>
  );
};
