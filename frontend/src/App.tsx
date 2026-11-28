import React, { useCallback, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Droplets,
  Loader2,
  AlertTriangle,
  RotateCcw,
  Activity,
  Satellite,
  Database,
  Sparkles,
} from 'lucide';
import { AnalysisResponse, MobileTab, SpectralIndexItem } from './types';
import { runHydricAnalysis } from './services/api';
import { MapPickerView } from './components/MapPickerView';
import { TelemetryView } from './components/TelemetryView';
import { AlphaEarthView } from './components/AlphaEarthView';
import { CatalogView } from './components/CatalogView';
import { GemmaBriefView } from './components/GemmaBriefView';
import { BottomNav } from './components/BottomNav';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<MobileTab>('map');
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lon: number; name?: string } | null>(null);
  const [activeSpectralIndex, setActiveSpectralIndex] = useState<string>('NDWI');
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gemmaKey, setGemmaKey] = useState<string>(() => sessionStorage.getItem('aqua_gemma_key') || '');

  const executeAnalysis = useCallback(
    async (lat: number, lon: number, name?: string, keyOverride?: string, idxOverride?: string) => {
      setSelectedCoords({ lat, lon, name });
      setIsLoading(true);
      setError(null);

      try {
        const res = await runHydricAnalysis({
          latitude: lat,
          longitude: lon,
          place_name: name,
          radius_m: 2000,
          spectral_index: idxOverride ?? activeSpectralIndex,
          gemma_api_key: keyOverride ?? (gemmaKey || undefined),
        });
        setAnalysis(res);
        setActiveTab('telemetry');
      } catch (err: any) {
        setError(err.message || "Erreur lors de l'analyse satellitaire.");
      } finally {
        setIsLoading(false);
      }
    },
    [gemmaKey, activeSpectralIndex]
  );

  const handleSaveKey = (key: string) => {
    setGemmaKey(key);
    if (key) sessionStorage.setItem('aqua_gemma_key', key);
    else sessionStorage.removeItem('aqua_gemma_key');
  };

  const handleReanalyze = () => {
    if (selectedCoords) {
      executeAnalysis(selectedCoords.lat, selectedCoords.lon, selectedCoords.name);
    }
  };

  const handlePickCatalogIndex = (idx: SpectralIndexItem) => {
    setActiveSpectralIndex(idx.short_name);
    setActiveTab(analysis ? 'alphaearth' : 'map');
  };

  const headerMorphIcon =
    activeTab === 'telemetry'
      ? Activity
      : activeTab === 'alphaearth'
      ? Satellite
      : activeTab === 'catalog'
      ? Database
      : activeTab === 'gemma'
      ? Sparkles
      : Droplets;

  return (
    <div className="min-h-screen text-slate-100 pb-24">
      {/* Mobile-First Top Bar with Morphicons Brand Morphing */}
      <header
        role="banner"
        className="sticky top-0 z-40 bg-slate-950/85 backdrop-blur-xl border-b border-slate-800/80 px-4 py-3"
      >
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-emerald-400 flex items-center justify-center text-slate-950 shadow-lg shadow-cyan-500/25">
              <MorphIcon icon={headerMorphIcon} size={20} strokeWidth={2.4} reducedMotion="user" />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight text-white leading-none">
                AQUA-PULSE
              </h1>
              <p className="text-[10px] text-slate-400 mt-0.5 font-mono">
                AlphaEarth 64D • NASA • WeatherNext • 280+ Indices
              </p>
            </div>
          </div>

          {analysis && (
            <button
              type="button"
              onClick={() => {
                setAnalysis(null);
                setSelectedCoords(null);
                setError(null);
                setActiveTab('map');
              }}
              aria-label="Réinitialiser l'analyse et revenir à l'état vide"
              className="min-h-[40px] px-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-300 hover:text-white flex items-center gap-1"
            >
              <MorphIcon icon={RotateCcw} size={14} reducedMotion="user" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Container */}
      <main role="main" className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        {isLoading && (
          <div
            role="status"
            aria-live="polite"
            className="glass-card rounded-2xl border-cyan-500/40 p-4 flex items-center gap-3"
          >
            <MorphIcon icon={Loader2} size={20} className="text-cyan-400 animate-spin shrink-0" reducedMotion="user" />
            <div className="text-xs">
              <p className="font-bold text-cyan-200">Interrogation satellitaire en cours...</p>
              <p className="text-cyan-300/80">NASA POWER (30j) + WeatherNext (7j) + NASA GIBS / GEE</p>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-rose-950/60 border border-rose-500/40 p-4 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-xs text-rose-200">
              <MorphIcon icon={AlertTriangle} size={16} className="text-rose-400 shrink-0 mt-0.5" reducedMotion="user" />
              <span>{error}</span>
            </div>
            {selectedCoords && (
              <button
                type="button"
                onClick={handleReanalyze}
                className="min-h-[36px] px-3 rounded-lg bg-rose-500 text-white font-bold text-xs shrink-0"
              >
                Réessayer
              </button>
            )}
          </div>
        )}

        {activeTab === 'map' && (
          <MapPickerView
            selectedCoords={selectedCoords}
            geeTileUrl={analysis?.alphaearth_gee.tile_url || analysis?.alphaearth_gee.ndvi_tile_url}
            isLoading={isLoading}
            onSelectLocation={(lat, lon, name) => executeAnalysis(lat, lon, name)}
          />
        )}

        {activeTab === 'telemetry' && <TelemetryView data={analysis} />}

        {activeTab === 'alphaearth' && (
          <AlphaEarthView
            data={analysis}
            activeSpectralIndex={activeSpectralIndex}
            onChangeSpectralIndex={setActiveSpectralIndex}
          />
        )}

        {activeTab === 'catalog' && (
          <CatalogView
            activeSpectralIndex={activeSpectralIndex}
            onSelectSpectralIndex={handlePickCatalogIndex}
          />
        )}

        {activeTab === 'gemma' && (
          <GemmaBriefView
            data={analysis}
            gemmaKey={gemmaKey}
            onSaveKey={handleSaveKey}
            onReanalyzeWithKey={handleReanalyze}
            isLoading={isLoading}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        hasData={analysis !== null}
      />
    </div>
  );
};
