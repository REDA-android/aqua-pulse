import React, { useCallback, useState } from 'react';
import { Droplets, Loader2, AlertTriangle, RotateCcw } from 'lucide-react';
import { AnalysisResponse, MobileTab } from './types';
import { runHydricAnalysis } from './services/api';
import { MapPickerView } from './components/MapPickerView';
import { TelemetryView } from './components/TelemetryView';
import { AlphaEarthView } from './components/AlphaEarthView';
import { GemmaBriefView } from './components/GemmaBriefView';
import { BottomNav } from './components/BottomNav';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<MobileTab>('map');
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lon: number; name?: string } | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gemmaKey, setGemmaKey] = useState<string>(() => sessionStorage.getItem('aqua_gemma_key') || '');

  const executeAnalysis = useCallback(
    async (lat: number, lon: number, name?: string, keyOverride?: string) => {
      setSelectedCoords({ lat, lon, name });
      setIsLoading(true);
      setError(null);

      try {
        const res = await runHydricAnalysis({
          latitude: lat,
          longitude: lon,
          place_name: name,
          radius_m: 2000,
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
    [gemmaKey]
  );

  const handleSaveKey = (key: string) => {
    setGemmaKey(key);
    if (key) {
      sessionStorage.setItem('aqua_gemma_key', key);
    } else {
      sessionStorage.removeItem('aqua_gemma_key');
    }
  };

  const handleReanalyze = () => {
    if (selectedCoords) {
      executeAnalysis(selectedCoords.lat, selectedCoords.lon, selectedCoords.name);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24">
      {/* Mobile-First Top Bar */}
      <header
        role="banner"
        className="sticky top-0 z-40 bg-slate-950/90 backdrop-blur border-b border-slate-800 px-4 py-3"
      >
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-emerald-400 flex items-center justify-center text-slate-950 shadow-lg shadow-cyan-500/20">
              <Droplets className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight text-white leading-none">
                AQUA-PULSE
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5">
                AlphaEarth 64D × NASA POWER × WeatherNext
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
              className="min-h-[40px] px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-300 hover:text-white flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Container (Mobile-First max-w-lg centered) */}
      <main role="main" className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        {/* Loading Radar Banner */}
        {isLoading && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl bg-cyan-950/50 border border-cyan-500/40 p-4 flex items-center gap-3"
          >
            <Loader2 className="w-5 h-5 text-cyan-400 animate-spin shrink-0" aria-hidden="true" />
            <div className="text-xs">
              <p className="font-bold text-cyan-200">Interrogation satellitaire en cours...</p>
              <p className="text-cyan-300/80">NASA POWER (30j) + WeatherNext (7j) + AlphaEarth 64D GEE</p>
            </div>
          </div>
        )}

        {/* Error Recovery Banner */}
        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-rose-950/60 border border-rose-500/40 p-4 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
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

        {/* Active View */}
        {activeTab === 'map' && (
          <MapPickerView
            selectedCoords={selectedCoords}
            geeTileUrl={analysis?.alphaearth_gee.tile_url || analysis?.alphaearth_gee.ndvi_tile_url}
            isLoading={isLoading}
            onSelectLocation={(lat, lon, name) => executeAnalysis(lat, lon, name)}
          />
        )}

        {activeTab === 'telemetry' && <TelemetryView data={analysis} />}

        {activeTab === 'alphaearth' && <AlphaEarthView data={analysis} />}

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

      {/* Bottom Mobile Navigation */}
      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        hasData={analysis !== null}
      />
    </div>
  );
};
