import React, { useCallback, useEffect, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { AnalysisResponse, SavedAnalysisDoc } from '../types';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

interface Props {
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  analysis: AnalysisResponse | null;
  savedAnalyses: SavedAnalysisDoc[];
  onSelectLocation: (lat: number, lon: number, name?: string) => void;
  onMapCenterChange?: (lat: number, lon: number) => void;
  topOffsetClass?: string;
}

const MapCameraController: React.FC<{
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  zoomCommand: { delta: number; seq: number };
  recenterSeq: number;
}> = ({ selectedCoords, zoomCommand, recenterSeq }) => {
  const map = useMap();

  useEffect(() => {
    if (!map || !selectedCoords) return;
    map.panTo({ lat: selectedCoords.lat, lng: selectedCoords.lon });
    const currentZoom = map.getZoom() ?? 4;
    if (currentZoom < 11) {
      map.setZoom(11);
    }
  }, [map, selectedCoords]);

  useEffect(() => {
    if (!map || zoomCommand.seq === 0) return;
    const currentZoom = map.getZoom() ?? 4;
    map.setZoom(Math.max(2, Math.min(18, currentZoom + zoomCommand.delta)));
  }, [map, zoomCommand]);

  useEffect(() => {
    if (!map || recenterSeq === 0 || !selectedCoords) return;
    map.panTo({ lat: selectedCoords.lat, lng: selectedCoords.lon });
    map.setZoom(12);
  }, [map, recenterSeq, selectedCoords]);

  return null;
};

const ActiveAnalysisMarker: React.FC<{
  selectedCoords: { lat: number; lon: number; name?: string };
  analysis: AnalysisResponse | null;
}> = ({ selectedCoords, analysis }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(true);

  useEffect(() => {
    setInfoOpen(true);
  }, [selectedCoords.lat, selectedCoords.lon]);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: selectedCoords.lat, lng: selectedCoords.lon }}
        title={selectedCoords.name || 'Zone analysée'}
        onClick={() => setInfoOpen((prev) => !prev)}
      >
        <Pin background="#38bdf8" borderColor="#0284c7" glyphColor="#082f49" scale={1.15} />
      </AdvancedMarker>

      {infoOpen && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setInfoOpen(false)} maxWidth={240}>
          <div className="text-slate-900 space-y-1 p-0.5">
            <p className="text-xs font-bold leading-snug">
              {analysis?.location.name || selectedCoords.name || 'Zone sélectionnée'}
            </p>
            <p className="text-[11px] font-mono text-slate-600">
              {selectedCoords.lat.toFixed(4)}°, {selectedCoords.lon.toFixed(4)}°
            </p>
            {analysis && (
              <p className="text-[11px] font-semibold text-sky-700">
                Risque hydrique : {analysis.risk.score}/100 ({analysis.risk.label})
              </p>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const SavedZoneMarker: React.FC<{
  item: SavedAnalysisDoc;
  onSelect: (lat: number, lon: number, name?: string) => void;
}> = ({ item, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  const pinBg =
    item.riskLevel === 'CRITICAL'
      ? '#f43f5e'
      : item.riskLevel === 'HIGH'
      ? '#f59e0b'
      : item.riskLevel === 'MODERATE'
      ? '#eab308'
      : '#10b981';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: item.latitude, lng: item.longitude }}
        title={item.placeName}
        onClick={() => setOpen((o) => !o)}
      >
        <Pin background={pinBg} borderColor="#0f172a" glyphColor="#ffffff" scale={0.95} />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={220}>
          <div className="text-slate-900 space-y-1.5 p-0.5">
            <p className="text-xs font-bold">{item.placeName}</p>
            <p className="text-[11px] text-slate-600">
              Score sauvegardé : <strong>{item.riskScore}/100</strong>
            </p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onSelect(item.latitude, item.longitude, item.placeName);
              }}
              className="px-2.5 py-1 rounded bg-sky-600 text-white text-[11px] font-semibold hover:bg-sky-700"
            >
              Analyser cette zone
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const GoogleMapsInner: React.FC<
  Props & {
    mapTypeId: 'hybrid' | 'roadmap' | 'terrain';
    zoomCommand: { delta: number; seq: number };
    recenterSeq: number;
  }
> = ({
  selectedCoords,
  analysis,
  savedAnalyses,
  onSelectLocation,
  onMapCenterChange,
  mapTypeId,
  zoomCommand,
  recenterSeq,
}) => {
  const status = useApiLoadingStatus();

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const latLng = ev.detail.latLng;
      if (!latLng) return;
      onSelectLocation(latLng.lat, latLng.lng);
    },
    [onSelectLocation]
  );

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#050811] text-slate-300 text-xs px-6 text-center">
        <div className="spatial-panel rounded-2xl p-4 max-w-sm space-y-1.5">
          <p className="font-semibold text-white">Google Maps temporairement indisponible</p>
          <p className="text-slate-400">
            Vérifiez la clé API Google Maps Platform ou basculez vers la couche Sentinel-2 ci-dessous.
          </p>
        </div>
      </div>
    );
  }

  return (
    <GoogleMap
      defaultCenter={selectedCoords ? { lat: selectedCoords.lat, lng: selectedCoords.lon } : { lat: 31.63, lng: -7.99 }}
      defaultZoom={selectedCoords ? 11 : 4}
      mapId="DEMO_MAP_ID"
      mapTypeId={mapTypeId}
      gestureHandling="greedy"
      disableDefaultUI
      clickableIcons={false}
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      onClick={handleMapClick}
      onCameraChanged={(ev) => {
        const c = ev.detail.center;
        if (c) onMapCenterChange?.(c.lat, c.lng);
      }}
      style={{ width: '100%', height: '100%' }}
    >
      <MapCameraController
        selectedCoords={selectedCoords}
        zoomCommand={zoomCommand}
        recenterSeq={recenterSeq}
      />
      {selectedCoords && <ActiveAnalysisMarker selectedCoords={selectedCoords} analysis={analysis} />}
      {savedAnalyses.map((item) => (
        <SavedZoneMarker key={item.id} item={item} onSelect={onSelectLocation} />
      ))}
    </GoogleMap>
  );
};

export const GoogleMapsLayer: React.FC<
  Props & {
    zoomCommand: { delta: number; seq: number };
    recenterSeq: number;
  }
> = React.memo(({ selectedCoords, analysis, savedAnalyses, onSelectLocation, onMapCenterChange, topOffsetClass = 'top-[68px] left-3', zoomCommand, recenterSeq }) => {
  const [mapTypeId, setMapTypeId] = useState<'hybrid' | 'roadmap' | 'terrain'>('hybrid');

  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <div className="absolute inset-0 z-0 w-full h-full flex items-center justify-center bg-[#050811] text-slate-300 text-xs px-6 text-center">
        <div className="spatial-panel rounded-2xl p-5 max-w-sm space-y-2">
          <p className="font-semibold text-white">Clé Google Maps Platform non détectée</p>
          <p className="text-slate-400">
            Configurez <code className="font-mono text-sky-300">VITE_GOOGLE_MAPS_API_KEY</code> ou utilisez les fonds Sentinel-2 / Esri / OSM.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="absolute inset-0 z-0 w-full h-full"
      aria-label="Carte interactive Google Maps Platform — cliquez pour analyser un point"
    >
      <APIProvider
        apiKey={GOOGLE_MAPS_API_KEY}
        language="fr"
        region="FR"
        libraries={['marker']}
      >
        <GoogleMapsInner
          selectedCoords={selectedCoords}
          analysis={analysis}
          savedAnalyses={savedAnalyses}
          onSelectLocation={onSelectLocation}
          onMapCenterChange={onMapCenterChange}
          mapTypeId={mapTypeId}
          zoomCommand={zoomCommand}
          recenterSeq={recenterSeq}
        />
      </APIProvider>

      {/* Google Maps Layer Type Selector (Hybrid Satellite / Terrain / Roadmap) */}
      <div
        role="group"
        aria-label="Type de vue Google Maps"
        className={`absolute ${topOffsetClass} z-20 spatial-panel rounded-xl p-1 flex items-center gap-1`}
      >
        {(
          [
            { id: 'hybrid', label: 'Satellite' },
            { id: 'terrain', label: 'Relief' },
            { id: 'roadmap', label: 'Plan' },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setMapTypeId(opt.id)}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-medium phi-transition ${
              mapTypeId === opt.id
                ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-400/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
});
