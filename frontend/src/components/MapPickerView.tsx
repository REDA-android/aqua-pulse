import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  FolderOpen,
  Search,
  Satellite,
  UploadCloud,
  MapPin,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { geocodePlace } from '../services/api';
import { pickGeoFolderNative, parseGeoFilesFallback, LocalGeoTarget } from '../services/localGeoLoader';
import { GeocodeResult } from '../types';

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
  const markerRef = useRef<L.CircleMarker | null>(null);
  const geeOverlayRef = useRef<L.TileLayer | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement>(null);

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
      center: [20, 0],
      zoom: 2,
      zoomControl: false,
      attributionControl: true,
    });

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Esri World Imagery',
        maxZoom: 18,
      }
    ).addTo(map);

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
    if (!map || !selectedCoords) return;

    if (markerRef.current) {
      markerRef.current.remove();
    }

    markerRef.current = L.circleMarker([selectedCoords.lat, selectedCoords.lon], {
      radius: 10,
      color: '#38bdf8',
      weight: 3,
      fillColor: '#10b981',
      fillOpacity: 0.7,
    }).addTo(map);

    map.flyTo([selectedCoords.lat, selectedCoords.lon], 11, { duration: 1.0 });
  }, [selectedCoords]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (geeOverlayRef.current) {
      geeOverlayRef.current.remove();
      geeOverlayRef.current = null;
    }
    if (geeTileUrl) {
      geeOverlayRef.current = L.tileLayer(geeTileUrl, { opacity: 0.75, maxZoom: 18 }).addTo(map);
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
      if (err.name !== 'AbortError') {
        setGeoError(err.message);
      }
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

  return (
    <section aria-labelledby="map-view-heading" className="space-y-4">
      {/* Header / Empty State Explanation */}
      {!selectedCoords && (
        <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-4 space-y-2">
          <div className="flex items-center gap-2 text-cyan-400">
            <Satellite className="w-5 h-5" aria-hidden="true" />
            <h2 id="map-view-heading" className="text-base font-bold text-white">
              Sélectionnez une zone réelle à analyser
            </h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            <strong>État vide initial (zéro donnée simulée) :</strong> utilisez votre GPS mobile, recherchez un lieu réel, touchez la carte satellite ou importez un dossier local contenant vos fichiers <code>.geojson</code>.
          </p>
        </div>
      )}

      {selectedCoords && (
        <h2 id="map-view-heading" className="sr-only">
          Carte satellite interactive
        </h2>
      )}

      {/* Search Form */}
      <form onSubmit={handleSearch} className="flex gap-2" role="search" aria-label="Rechercher un lieu sur Terre">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            id="place-search-input"
            name="place_query"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher une ville, un lac, une ferme..."
            aria-label="Nom du lieu à analyser"
            className="w-full min-h-[48px] pl-10 pr-3 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-400 focus:border-cyan-400"
          />
        </div>
        <button
          type="submit"
          disabled={searching || isLoading}
          aria-label="Lancer la recherche de lieu"
          className="min-h-[48px] px-4 rounded-xl bg-cyan-500 text-slate-950 font-bold text-sm hover:bg-cyan-400 disabled:opacity-50 flex items-center justify-center"
        >
          {searching ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Chercher'}
        </button>
      </form>

      {/* Geocode Results */}
      {results.length > 0 && (
        <ul className="rounded-xl bg-slate-900 border border-slate-800 divide-y divide-slate-800 overflow-hidden" aria-label="Résultats de recherche">
          {results.map((r, i) => (
            <li key={`${r.latitude}-${r.longitude}-${i}`}>
              <button
                type="button"
                onClick={() => {
                  setResults([]);
                  onSelectLocation(r.latitude, r.longitude, r.name.split(',').slice(0, 2).join(','));
                }}
                className="w-full min-h-[48px] px-3.5 py-2.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-xs text-slate-200"
              >
                <MapPin className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
                <span className="line-clamp-2">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Quick Mobile Actions: GPS + Local GeoJSON Directory (showDirectoryPicker + webkitdirectory fallback) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={handleGps}
          disabled={gpsBusy || isLoading}
          aria-label="Utiliser ma position GPS actuelle"
          className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold text-xs flex items-center justify-center gap-2 hover:bg-emerald-500/25 disabled:opacity-50"
        >
          {gpsBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crosshair className="w-4 h-4" aria-hidden="true" />}
          <span>Ma Position GPS</span>
        </button>

        {isNativeFsSupported && (
          <button
            type="button"
            onClick={handlePickNativeFolder}
            disabled={isLoading}
            aria-label="Charger un dossier local de fichiers GeoJSON via showDirectoryPicker"
            className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
          >
            <FolderOpen className="w-4 h-4 text-cyan-400" aria-hidden="true" />
            <span>Dossier GeoJSON</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => fallbackInputRef.current?.click()}
          disabled={isLoading}
          aria-label="Importer un dossier local de secours via webkitdirectory"
          className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
        >
          <UploadCloud className="w-4 h-4 text-sky-400" aria-hidden="true" />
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

      {/* Local GeoJSON Targets Found */}
      {localTargets.length > 0 && (
        <div className="rounded-xl bg-slate-900 border border-cyan-500/30 p-3 space-y-2">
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
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{geoError}</span>
        </div>
      )}

      {/* Real Satellite Map Container */}
      <div className="relative rounded-2xl overflow-hidden border border-slate-800 shadow-2xl">
        <div
          ref={mapContainerRef}
          className="w-full h-[360px] sm:h-[440px]"
          aria-label="Carte satellite mondiale interactive — touchez pour analyser un point"
        />
        <div className="absolute bottom-3 left-3 z-[400] bg-slate-950/85 backdrop-blur border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-200 pointer-events-none">
          Touchez n'importe quel point sur Terre pour lancer l'analyse satellitaire
        </div>
      </div>
    </section>
  );
};
