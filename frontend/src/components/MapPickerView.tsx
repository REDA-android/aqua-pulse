import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MorphIcon } from 'morphicons/react';
import {
  Crosshair,
  FolderOpen,
  Search,
  Satellite,
  UploadCloud,
  MapPin,
  Loader2,
  AlertCircle,
  Globe,
  Moon,
  Map,
} from 'lucide';
import { geocodePlace } from '../services/api';
import { pickGeoFolderNative, parseGeoFilesFallback, LocalGeoTarget } from '../services/localGeoLoader';
import { GeocodeResult } from '../types';

type BasemapId = 'sentinel2' | 'esri' | 'dark' | 'osm';

const BASEMAPS: Record<BasemapId, { label: string; url: string; attribution: string }> = {
  sentinel2: {
    label: 'Sentinel-2',
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
    attribution: 'EOX Sentinel-2 Cloudless',
  },
  esri: {
    label: 'ESRI Sat',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Esri World Imagery',
  },
  dark: {
    label: 'Dark',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: 'CartoDB Dark Matter',
  },
  osm: {
    label: 'OSM',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: 'OpenStreetMap',
  },
};

interface Props {
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  geeTileUrl?: string | null;
  isLoading: boolean;
  onSelectLocation: (lat: number, lon: number, name?: string) => void;
}

export const MapPickerView: React.FC<Props> = ({
  selectedCoords,
  geeTileUrl,
  isLoading,
  onSelectLocation,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const geeOverlayRef = useRef<L.TileLayer | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement>(null);

  const [basemap, setBasemap] = useState<BasemapId>('sentinel2');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [localTargets, setLocalTargets] = useState<LocalGeoTarget[]>([]);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  const isNativeFsSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [22, 0],
      zoom: 2,
      zoomControl: false,
      attributionControl: true,
    });

    baseLayerRef.current = L.tileLayer(BASEMAPS.sentinel2.url, {
      attribution: BASEMAPS.sentinel2.attribution,
      maxZoom: 18,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onSelectLocation(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [onSelectLocation]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (baseLayerRef.current) baseLayerRef.current.remove();
    const cfg = BASEMAPS[basemap];
    baseLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
    }).addTo(map);
    baseLayerRef.current.bringToBack();
  }, [basemap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedCoords) return;

    if (markerRef.current) markerRef.current.remove();

    markerRef.current = L.circleMarker([selectedCoords.lat, selectedCoords.lon], {
      radius: 10,
      color: '#38bdf8',
      weight: 3,
      fillColor: '#10b981',
      fillOpacity: 0.75,
    }).addTo(map);

    map.flyTo([selectedCoords.lat, selectedCoords.lon], 10, { duration: 1.0 });
  }, [selectedCoords]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (geeOverlayRef.current) {
      geeOverlayRef.current.remove();
      geeOverlayRef.current = null;
    }
    if (geeTileUrl) {
      geeOverlayRef.current = L.tileLayer(geeTileUrl, {
        opacity: 0.65,
        maxNativeZoom: 9,
        maxZoom: 18,
      }).addTo(map);
    }
  }, [geeTileUrl]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setGeoError(null);
    try {
      const found = await geocodePlace(query.trim());
      setResults(found);
      if (found.length === 0) {
        setGeoError('Aucun lieu trouvé. Essayez une ville, un bassin ou un barrage.');
      }
    } catch (err: any) {
      setGeoError(err.message);
    } finally {
      setSearching(false);
    }
  };

  const handleGps = () => {
    if (!navigator.geolocation) {
      setGeoError("La géolocalisation GPS n'est pas supportée sur cet appareil.");
      return;
    }
    setGpsBusy(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        onSelectLocation(pos.coords.latitude, pos.coords.longitude, 'Ma Position GPS');
      },
      (err) => {
        setGpsBusy(false);
        setGeoError(`GPS indisponible : ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handlePickNativeFolder = async () => {
    setGeoError(null);
    try {
      const targets = await pickGeoFolderNative();
      setLocalTargets(targets);
      if (targets.length === 0) {
        setGeoError('Aucun fichier .geojson ou .json avec coordonnées trouvé dans ce dossier.');
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') setGeoError(err.message);
    }
  };

  const handleFallbackFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setGeoError(null);
    const targets = await parseGeoFilesFallback(e.target.files);
    setLocalTargets(targets);
    if (targets.length === 0) {
      setGeoError('Aucun fichier .geojson ou .json géolocalisé détecté dans ce dossier.');
    }
  };

  const basemapIcon = basemap === 'dark' ? Moon : basemap === 'osm' ? Map : Globe;

  return (
    <section aria-labelledby="map-view-heading" className="space-y-3.5">
      {/* Mandatory Empty State Card */}
      {!selectedCoords ? (
        <div className="glass-card rounded-2xl p-4 space-y-2 shadow-xl">
          <div className="flex items-center gap-2.5 text-cyan-400">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
              <MorphIcon icon={Satellite} size={18} strokeWidth={2} reducedMotion="user" />
            </div>
            <h2 id="map-view-heading" className="text-sm font-extrabold text-white">
              Sélectionnez une zone réelle sur Terre
            </h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            <strong>État vide initial (zéro donnée fictive) :</strong> activez votre GPS mobile, recherchez un lac/bassin, touchez la carte Sentinel-2 ou chargez un dossier local <code>.geojson</code>.
          </p>
        </div>
      ) : (
        <h2 id="map-view-heading" className="sr-only">
          Carte satellite interactive
        </h2>
      )}

      {/* Search Form */}
      <form onSubmit={handleSearch} className="flex gap-2" role="search" aria-label="Rechercher un lieu sur Terre">
        <div className="relative flex-1">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
            <MorphIcon icon={searching ? Loader2 : Search} size={16} className={searching ? 'animate-spin text-cyan-400' : ''} reducedMotion="user" />
          </span>
          <input
            id="place-search-input"
            name="place_query"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un lac, barrage, ville..."
            aria-label="Nom du lieu à analyser"
            className="w-full min-h-[48px] pl-10 pr-3 rounded-xl bg-slate-900/90 border border-slate-700/80 text-sm text-white placeholder-slate-400 focus:border-cyan-400"
          />
        </div>
        <button
          type="submit"
          disabled={searching || isLoading}
          aria-label="Lancer la recherche de lieu"
          className="min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 font-extrabold text-xs hover:brightness-110 disabled:opacity-50 shadow-lg shadow-cyan-500/20"
        >
          Chercher
        </button>
      </form>

      {/* Geocode Results */}
      {results.length > 0 && (
        <ul className="glass-card rounded-xl divide-y divide-slate-800/80 overflow-hidden" aria-label="Résultats de recherche">
          {results.map((r, i) => (
            <li key={`${r.latitude}-${r.longitude}-${i}`}>
              <button
                type="button"
                onClick={() => {
                  setResults([]);
                  onSelectLocation(r.latitude, r.longitude, r.name.split(',').slice(0, 2).join(','));
                }}
                className="w-full min-h-[48px] px-3.5 py-2.5 text-left hover:bg-slate-800/70 flex items-center gap-2.5 text-xs text-slate-200"
              >
                <MorphIcon icon={MapPin} size={16} className="text-cyan-400 shrink-0" reducedMotion="user" />
                <span className="line-clamp-2">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Mobile Action Buttons: GPS + Native showDirectoryPicker + webkitdirectory Fallback */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={handleGps}
          disabled={gpsBusy || isLoading}
          aria-label="Utiliser ma position GPS actuelle"
          className="min-h-[48px] px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-bold text-xs flex items-center justify-center gap-2 hover:bg-emerald-500/25 disabled:opacity-50"
        >
          <MorphIcon icon={gpsBusy ? Loader2 : Crosshair} size={16} className={gpsBusy ? 'animate-spin' : ''} reducedMotion="user" />
          <span>Ma Position GPS</span>
        </button>

        {isNativeFsSupported && (
          <button
            type="button"
            onClick={handlePickNativeFolder}
            disabled={isLoading}
            aria-label="Charger un dossier local GeoJSON via showDirectoryPicker"
            className="min-h-[48px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
          >
            <MorphIcon icon={FolderOpen} size={16} className="text-cyan-400" reducedMotion="user" />
            <span>Dossier GeoJSON</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => fallbackInputRef.current?.click()}
          disabled={isLoading}
          aria-label="Importer un dossier local de secours via webkitdirectory"
          className="min-h-[48px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
        >
          <MorphIcon icon={UploadCloud} size={16} className="text-sky-400" reducedMotion="user" />
          <span>{isNativeFsSupported ? 'Import secours' : 'Dossier GeoJSON'}</span>
        </button>

        <input
          id="geo-folder-fallback"
          name="geo_folder_fallback"
          ref={fallbackInputRef}
          type="file"
          onChange={handleFallbackFiles}
          {...({ webkitdirectory: '', directory: '' } as any)}
          multiple
          className="hidden"
          aria-hidden="true"
        />
      </div>

      {/* Local GeoJSON Targets */}
      {localTargets.length > 0 && (
        <div className="glass-card rounded-xl p-3 space-y-2 border-cyan-500/30">
          <p className="text-xs font-bold text-cyan-300">
            Cibles GeoJSON détectées ({localTargets.length}) :
          </p>
          <div className="flex flex-wrap gap-2">
            {localTargets.map((t) => (
              <button
                key={t.fileName}
                type="button"
                onClick={() => onSelectLocation(t.latitude, t.longitude, t.fileName)}
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-cyan-500/20 border border-slate-700 text-xs text-white font-medium"
              >
                {t.fileName} ({t.latitude.toFixed(2)}, {t.longitude.toFixed(2)})
              </button>
            ))}
          </div>
        </div>
      )}

      {geoError && (
        <div role="alert" className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
          <MorphIcon icon={AlertCircle} size={16} className="shrink-0 text-rose-400" reducedMotion="user" />
          <span>{geoError}</span>
        </div>
      )}

      {/* Real Satellite Map with 4-Basemap Switcher */}
      <div className="glass-card rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
            <MorphIcon icon={basemapIcon} size={14} className="text-cyan-400" reducedMotion="user" />
            <span>Fond Carte</span>
          </span>
          <div className="flex gap-1" role="group" aria-label="Sélecteur de fond cartographique">
            {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setBasemap(id)}
                className={`min-h-[32px] px-2 rounded-lg text-[10px] font-bold transition-colors ${
                  basemap === id
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-slate-900 text-slate-400 hover:text-white'
                }`}
              >
                {BASEMAPS[id].label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <div
            ref={mapContainerRef}
            className="w-full h-[350px] sm:h-[420px]"
            aria-label="Carte satellite mondiale interactive — touchez pour analyser un point"
          />
          <div className="absolute bottom-3 left-3 z-[400] bg-slate-950/85 backdrop-blur border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-200 pointer-events-none">
            Touchez n'importe quel point sur Terre pour lancer l'analyse
          </div>
        </div>
      </div>
    </section>
  );
};
