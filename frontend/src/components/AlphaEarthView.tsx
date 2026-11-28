import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AnalysisResponse } from '../types';
import { Layers, Copy, Check, Satellite, Sliders, Code2, CheckCircle2 } from 'lucide-react';

interface Props {
  data: AnalysisResponse | null;
}

type OverlayMode = 'primary' | 'ndvi' | 'lst' | 'none';

export const AlphaEarthView: React.FC<Props> = ({ data }) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayLayerRef = useRef<L.TileLayer | null>(null);
  const roiCircleRef = useRef<L.Circle | null>(null);

  const [overlayMode, setOverlayMode] = useState<OverlayMode>('primary');
  const [opacity, setOpacity] = useState<number>(0.72);
  const [copied, setCopied] = useState(false);

  const lat = data?.location.latitude;
  const lon = data?.location.longitude;
  const radiusM = data?.location.radius_m ?? 2000;
  const ae = data?.alphaearth_gee;

  useEffect(() => {
    if (!mapContainerRef.current || lat === undefined || lon === undefined) return;

    if (!mapRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [lat, lon],
        zoom: 10,
        zoomControl: true,
        attributionControl: true,
      });

      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Esri Satellite × NASA GIBS / GEE',
          maxZoom: 18,
        }
      ).addTo(map);

      mapRef.current = map;
    } else {
      mapRef.current.setView([lat, lon], 10);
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
      fillOpacity: 0.04,
    }).addTo(map);
  }, [lat, lon, radiusM]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ae) return;

    if (overlayLayerRef.current) {
      overlayLayerRef.current.remove();
      overlayLayerRef.current = null;
    }

    let url: string | null = null;
    let maxNativeZoom = 9;

    if (overlayMode === 'primary') {
      if (ae.tile_url) {
        url = ae.tile_url;
        maxNativeZoom = 15;
      } else {
        url = ae.smap_soil_tile_url;
        maxNativeZoom = 6;
      }
    } else if (overlayMode === 'ndvi') {
      url = ae.ndwi_tile_url || ae.ndvi_tile_url;
      maxNativeZoom = ae.ndwi_tile_url ? 15 : 9;
    } else if (overlayMode === 'lst') {
      url = ae.lst_tile_url;
      maxNativeZoom = 7;
    }

    if (url) {
      overlayLayerRef.current = L.tileLayer(url, {
        opacity,
        maxNativeZoom,
        maxZoom: 18,
      }).addTo(map);
    }
  }, [overlayMode, opacity, ae]);

  if (!data || !ae) {
    return (
      <section aria-labelledby="empty-ae-heading" className="rounded-2xl bg-slate-900/60 border border-slate-800 p-8 text-center space-y-2">
        <Layers className="w-10 h-10 text-slate-500 mx-auto" aria-hidden="true" />
        <h2 id="empty-ae-heading" className="text-base font-bold text-white">
          Couches Satellites Live en attente
        </h2>
        <p className="text-xs text-slate-400">
          Choisissez une zone dans l'onglet <strong>Carte</strong> pour charger automatiquement les couches satellitaires (NASA SMAP, MODIS NDVI, Chaleur Sol & AlphaEarth GEE).
        </p>
      </section>
    );
  }

  const { location, nasa_power } = data;
  const isLiveGee = ae.mode === 'live_gee';

  const handleCopy = () => {
    navigator.clipboard.writeText(ae.gee_editor_script);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const legend =
    overlayMode === 'ndvi'
      ? {
          left: ae.ndwi_tile_url ? 'Sol sec (-0.5)' : 'Sol nu / sec (NDVI 0)',
          right: ae.ndwi_tile_url ? 'Eau libre (+0.5)' : 'Végétation dense (NDVI 1)',
          gradient: 'linear-gradient(to right, #7c2d12, #d97706, #fef08a, #22c55e, #15803d)',
        }
      : overlayMode === 'lst'
      ? {
          left: 'Surface froide (0 °C)',
          right: 'Chaleur extrême (45+ °C)',
          gradient: 'linear-gradient(to right, #1d4ed8, #38bdf8, #fde047, #f97316, #dc2626)',
        }
      : {
          left: isLiveGee ? 'Stable (0.00)' : 'Sol aride (SMAP 0%)',
          right: isLiveGee ? 'Dérive critique (0.35+)' : 'Sol saturé (SMAP 100%)',
          gradient: isLiveGee
            ? 'linear-gradient(to right, #0f172a, #0284c7, #10b981, #f59e0b, #ef4444)'
            : 'linear-gradient(to right, #7c2d12, #d97706, #eab308, #38bdf8, #1d4ed8)',
        };

  return (
    <section aria-labelledby="ae-heading" className="space-y-4">
      {/* Header Status Card */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Satellite className="w-3.5 h-3.5" aria-hidden="true" />
              Imagerie Satellitaire Temps Réel (Zéro Connexion)
            </span>
            <h2 id="ae-heading" className="text-base font-bold text-white mt-1">
              {location.name}
            </h2>
          </div>
          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 flex items-center gap-1 bg-emerald-500/20 text-emerald-300 border-emerald-500/40">
            <CheckCircle2 className="w-3 h-3" />
            {isLiveGee ? 'GEE + NASA LIVE' : 'NASA GIBS LIVE'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">
              {isLiveGee ? 'Dérive AlphaEarth 64D' : 'Humidité Sol (NASA SMAP)'}
            </span>
            <span className="font-mono text-white font-bold text-lg">
              {isLiveGee && ae.mean_cosine_drift !== null
                ? ae.mean_cosine_drift.toFixed(4)
                : nasa_power.summary.latest_soil_wetness_root !== null
                ? `${Math.round(nasa_power.summary.latest_soil_wetness_root * 100)}%`
                : 'N/A'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Pic Thermique Surface</span>
            <span className="font-mono text-cyan-300 font-bold text-lg">
              {nasa_power.summary.peak_temp_max_c !== null
                ? `${nasa_power.summary.peak_temp_max_c} °C`
                : 'N/A'}
            </span>
          </div>
        </div>
      </div>

      {/* Embedded Live Satellite Heatmap */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden shadow-2xl">
        <div className="p-3 border-b border-slate-800 space-y-2.5">
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Sélecteur de couche satellitaire">
            <button
              type="button"
              onClick={() => setOverlayMode('primary')}
              className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                overlayMode === 'primary'
                  ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              {isLiveGee ? 'AlphaEarth' : 'Eau Sol'}
            </button>
            <button
              type="button"
              onClick={() => setOverlayMode('ndvi')}
              className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                overlayMode === 'ndvi'
                  ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              {ae.ndwi_tile_url ? 'NDWI S2' : 'Végétation'}
            </button>
            <button
              type="button"
              onClick={() => setOverlayMode('lst')}
              className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                overlayMode === 'lst'
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              Chaleur
            </button>
            <button
              type="button"
              onClick={() => setOverlayMode('none')}
              className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                overlayMode === 'none'
                  ? 'bg-slate-700 text-white border-slate-500'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              Pur
            </button>
          </div>

          {overlayMode !== 'none' && (
            <div className="flex items-center gap-3 text-xs text-slate-300">
              <Sliders className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
              <label htmlFor="gee-opacity-slider" className="text-[11px] shrink-0">
                Opacité :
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

        <div
          ref={mapContainerRef}
          className="w-full h-[340px]"
          aria-label="Carte satellitaire temps réel NASA GIBS et Google Earth Engine"
        />

        <div className="px-3.5 py-2.5 bg-slate-950 border-t border-slate-800 space-y-1.5">
          <div className="flex justify-between text-[10px] font-mono text-slate-400">
            <span>{legend.left}</span>
            <span>{legend.right}</span>
          </div>
          <div className="h-2 rounded-full" style={{ background: legend.gradient }} />
        </div>
      </div>

      {/* Collapsed Background Script Inspector */}
      <details className="rounded-2xl bg-slate-900/70 border border-slate-800 overflow-hidden">
        <summary className="px-4 py-3 text-xs font-semibold text-slate-300 cursor-pointer flex items-center justify-between hover:bg-slate-800/50">
          <span className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-slate-400" aria-hidden="true" />
            <span>Mode chercheur : script GEE AlphaEarth 64D</span>
          </span>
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
            <code>{ae.gee_editor_script}</code>
          </pre>
        </div>
      </details>
    </section>
  );
};
