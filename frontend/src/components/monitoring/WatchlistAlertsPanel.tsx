import React, { useEffect, useState } from 'react';
import { Button } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Cloud,
  HardDrive,
  MapPin,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide';
import {
  AoiPolygon,
  WatchedZoneDoc,
  WatchMetric,
  WatchOperator,
  WatchSeverity,
} from '../../types';
import {
  defaultThresholdForMetric,
  formatWatchMetricLabel,
  formatWatchOperator,
} from '../../utils/watchlistStore';

export interface WatchDraftPrefill {
  name?: string;
  latitude?: number;
  longitude?: number;
  metric?: WatchMetric;
  spectralIndex?: string;
  threshold?: number;
  aoiAreaKm2?: number;
  aoiBbox?: [number, number, number, number];
}

interface Props {
  targetCoords: { lat: number; lon: number; name?: string };
  activeSpectralIndex: string;
  activeAoi: AoiPolygon | null;
  prefill?: WatchDraftPrefill | null;
  onConsumePrefill?: () => void;
  isSignedIn: boolean;
  watchedZones: WatchedZoneDoc[];
  evaluating: boolean;
  autoPollMinutes: number;
  onChangeAutoPollMinutes: (mins: number) => void;
  onCreateRule: (input: {
    name: string;
    latitude: number;
    longitude: number;
    metric: WatchMetric;
    spectralIndex?: string;
    operator: WatchOperator;
    threshold: number;
    severity: WatchSeverity;
    aoiAreaKm2?: number;
    aoiBbox?: [number, number, number, number];
  }) => Promise<void>;
  onEvaluateAll: () => Promise<void>;
  onEvaluateOne: (zone: WatchedZoneDoc) => Promise<void>;
  onToggleZone: (zoneId: string, enabled: boolean) => Promise<void>;
  onDeleteZone: (zoneId: string) => Promise<void>;
  onJumpToZone: (lat: number, lon: number, name: string) => void;
}

export const WatchlistAlertsPanel: React.FC<Props> = React.memo(
  ({
    targetCoords,
    activeSpectralIndex,
    activeAoi,
    prefill,
    onConsumePrefill,
    isSignedIn,
    watchedZones,
    evaluating,
    autoPollMinutes,
    onChangeAutoPollMinutes,
    onCreateRule,
    onEvaluateAll,
    onEvaluateOne,
    onToggleZone,
    onDeleteZone,
    onJumpToZone,
  }) => {
    const [name, setName] = useState<string>(
      activeAoi?.name || targetCoords.name || `Zone ${targetCoords.lat.toFixed(2)}, ${targetCoords.lon.toFixed(2)}`
    );
    const [metric, setMetric] = useState<WatchMetric>('hydric_risk');
    const [spectralIndex, setSpectralIndex] = useState<string>(activeSpectralIndex || 'NDWI');
    const [operator, setOperator] = useState<WatchOperator>('gte');
    const [threshold, setThreshold] = useState<string>('65');
    const [severity, setSeverity] = useState<WatchSeverity>('critical');
    const [saving, setSaving] = useState<boolean>(false);
    const [formError, setFormError] = useState<string | null>(null);

    useEffect(() => {
      if (!prefill) return;
      if (prefill.name) setName(prefill.name);
      if (prefill.metric) {
        setMetric(prefill.metric);
        const def = defaultThresholdForMetric(prefill.metric);
        setOperator(def.operator);
        setSeverity(def.severity);
        setThreshold(
          prefill.threshold !== undefined ? String(prefill.threshold) : String(def.threshold)
        );
      }
      if (prefill.spectralIndex) setSpectralIndex(prefill.spectralIndex);
      onConsumePrefill?.();
    }, [prefill, onConsumePrefill]);

    const handleMetricChange = (next: WatchMetric) => {
      setMetric(next);
      const def = defaultThresholdForMetric(next);
      setOperator(def.operator);
      setThreshold(String(def.threshold));
      setSeverity(def.severity);
    };

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      const cleanName = name.trim();
      const numThreshold = Number(threshold);
      if (!cleanName) {
        setFormError('Indiquez un nom pour la zone surveillée.');
        return;
      }
      if (!Number.isFinite(numThreshold)) {
        setFormError('Indiquez un seuil numérique valide.');
        return;
      }

      const lat = activeAoi ? activeAoi.centroid.lat : targetCoords.lat;
      const lon = activeAoi ? activeAoi.centroid.lon : targetCoords.lon;

      setSaving(true);
      try {
        await onCreateRule({
          name: cleanName,
          latitude: lat,
          longitude: lon,
          metric,
          spectralIndex:
            metric === 'spectral_index' || metric === 'spectral_zscore'
              ? spectralIndex.trim() || 'NDWI'
              : undefined,
          operator,
          threshold: numThreshold,
          severity,
          aoiAreaKm2: activeAoi?.areaKm2,
          aoiBbox: activeAoi?.bbox,
        });
      } catch (err: any) {
        setFormError(err?.message || 'Enregistrement impossible.');
      } finally {
        setSaving(false);
      }
    };

    const triggeredCount = watchedZones.filter((z) => z.enabled && z.lastTriggered === true).length;

    return (
      <div className="space-y-3" data-testid="watchlist-alerts-panel">
        {/* Summary & Auto-Polling Header */}
        <div className="spatial-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MorphIcon
                icon={BellRing}
                size={15}
                className={triggeredCount > 0 ? 'text-rose-400' : 'text-emerald-400'}
                reducedMotion="user"
              />
              <div className="min-w-0">
                <h3 className="text-xs font-bold text-white truncate">
                  Surveillance &amp; Alertes par seuils
                </h3>
                <p className="text-[10px] text-slate-400 flex items-center gap-1">
                  <MorphIcon icon={isSignedIn ? Cloud : HardDrive} size={10} reducedMotion="user" />
                  <span>
                    {isSignedIn ? 'Sync Firestore + cache local' : 'Cache local navigateur (hors-ligne)'}
                  </span>
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="filled"
              tint="#0284c7"
              size="sm"
              loading={evaluating}
              disabled={watchedZones.filter((z) => z.enabled).length === 0}
              onClick={() => void onEvaluateAll()}
              icon={<MorphIcon icon={RefreshCw} size={12} reducedMotion="user" />}
              className="aq-glisse-btn shrink-0"
            >
              Évaluer tout
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.08] text-[10.5px]">
            <span className="text-slate-300">
              <strong className={triggeredCount > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                {triggeredCount}
              </strong>{' '}
              alerte(s) active(s) / {watchedZones.length} règle(s)
            </span>

            <label className="inline-flex items-center gap-1.5 text-slate-300">
              <span className="text-[10px] text-slate-400">Auto-check:</span>
              <select
                aria-label="Intervalle de vérification périodique"
                value={autoPollMinutes}
                onChange={(e) => onChangeAutoPollMinutes(Number(e.target.value))}
                className="h-6 px-1.5 rounded-md bg-slate-900/80 border border-white/15 text-[10px] text-white"
              >
                <option value={0}>Manuel</option>
                <option value={5}>5 min</option>
                <option value={15}>15 min</option>
              </select>
            </label>
          </div>
        </div>

        {/* Create New Rule Form */}
        <form onSubmit={handleSubmit} className="spatial-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-[11px] font-bold text-white">Nouvelle règle de seuil</h4>
            <span className="text-[10px] font-mono text-sky-300">
              {(activeAoi ? activeAoi.centroid.lat : targetCoords.lat).toFixed(3)},{' '}
              {(activeAoi ? activeAoi.centroid.lon : targetCoords.lon).toFixed(3)}
            </span>
          </div>

          <label className="block space-y-1">
            <span className="text-[10px] text-slate-400">Nom de la zone</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder="ex. Barrage Al Massira"
              className="w-full h-8 px-2.5 rounded-lg bg-slate-900/80 border border-white/15 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 block">Indicateur</span>
              <select
                aria-label="Indicateur surveillé"
                value={metric}
                onChange={(e) => handleMetricChange(e.target.value as WatchMetric)}
                className="w-full h-8 px-2 rounded-lg bg-slate-900/80 border border-white/15 text-xs text-white"
              >
                <option value="hydric_risk">Aléa terrain &amp; sol (/100)</option>
                <option value="spectral_index">Indice spectral STAC</option>
                <option value="spectral_zscore">Anomalie Z-score (σ)</option>
                <option value="soil_wetness">Humidité sol (%)</option>
                <option value="temp_max_c">Température max 7j (°C)</option>
                <option value="precip_7d_mm">Pluie cumulée 7j (mm)</option>
              </select>
            </label>

            {metric === 'spectral_index' || metric === 'spectral_zscore' ? (
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 block">Code indice</span>
                <input
                  type="text"
                  value={spectralIndex}
                  onChange={(e) => setSpectralIndex(e.target.value)}
                  maxLength={32}
                  placeholder="NDWI"
                  className="w-full h-8 px-2 rounded-lg bg-slate-900/80 border border-white/15 text-xs font-mono text-white"
                />
              </label>
            ) : (
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 block">Criticité</span>
                <select
                  aria-label="Niveau de criticité de l'alerte"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as WatchSeverity)}
                  className="w-full h-8 px-2 rounded-lg bg-slate-900/80 border border-white/15 text-xs text-white"
                >
                  <option value="info">Info</option>
                  <option value="warning">Alerte</option>
                  <option value="critical">Critique</option>
                </select>
              </label>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 block">Condition</span>
              <select
                aria-label="Opérateur de seuil"
                value={operator}
                onChange={(e) => setOperator(e.target.value as WatchOperator)}
                className="w-full h-8 px-2 rounded-lg bg-slate-900/80 border border-white/15 text-xs text-white"
              >
                <option value="lt">&lt; inférieur</option>
                <option value="lte">≤ inf. ou égal</option>
                <option value="gt">&gt; supérieur</option>
                <option value="gte">≥ sup. ou égal</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 block">Seuil</span>
              <input
                type="number"
                step="any"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="w-full h-8 px-2 rounded-lg bg-slate-900/80 border border-white/15 text-xs font-mono text-white"
              />
            </label>

            <div className="flex items-end">
              <Button
                type="submit"
                variant="filled"
                tint="#059669"
                size="sm"
                loading={saving}
                icon={<MorphIcon icon={Plus} size={13} reducedMotion="user" />}
                className="aq-glisse-btn w-full !h-8"
              >
                Ajouter
              </Button>
            </div>
          </div>

          {formError && <p className="text-[11px] text-rose-300">{formError}</p>}
        </form>

        {/* Watched Zones List */}
        {watchedZones.length === 0 ? (
          <div className="spatial-card rounded-2xl p-4 text-center text-xs text-slate-400">
            Aucune zone surveillée. Ajoutez une règle ci-dessus pour déclencher des alertes automatiques.
          </div>
        ) : (
          <div className="space-y-2">
            {watchedZones.map((zone) => {
              const isAlert = zone.enabled && zone.lastTriggered === true;
              const isOk = zone.enabled && zone.lastTriggered === false;
              const statusBadge = !zone.enabled
                ? { label: 'En pause', cls: 'bg-slate-500/20 text-slate-300 border-slate-500/30', icon: Pause }
                : isAlert
                ? { label: 'ALERTE', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40', icon: AlertTriangle }
                : isOk
                ? { label: 'NORMAL', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30', icon: CheckCircle2 }
                : { label: 'EN ATTENTE', cls: 'bg-sky-500/15 text-sky-200 border-sky-400/30', icon: BellRing };

              return (
                <div
                  key={zone.id}
                  data-testid="watched-zone-card"
                  className={`spatial-card rounded-2xl p-3 space-y-2 border ${
                    isAlert ? 'border-rose-400/45 bg-rose-500/[0.06]' : 'border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded-full border ${statusBadge.cls}`}>
                          <MorphIcon icon={statusBadge.icon} size={10} reducedMotion="user" />
                          <span>{statusBadge.label}</span>
                        </span>
                        <span className="text-[9.5px] font-mono text-slate-400">
                          {zone.storageSource === 'cloud' ? 'Cloud' : 'Local'}
                        </span>
                      </div>
                      <h5 className="text-xs font-bold text-white truncate mt-1">{zone.name}</h5>
                      <p className="text-[10.5px] text-slate-300 font-mono">
                        {formatWatchMetricLabel(zone.metric, zone.spectralIndex)}{' '}
                        {formatWatchOperator(zone.operator)} {zone.threshold}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onJumpToZone(zone.latitude, zone.longitude, zone.name)}
                        title="Voir sur la carte"
                        aria-label={`Centrer la carte sur ${zone.name}`}
                        className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-sky-500/20 text-sky-300 flex items-center justify-center"
                      >
                        <MorphIcon icon={MapPin} size={12} reducedMotion="user" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onEvaluateOne(zone)}
                        disabled={evaluating}
                        title="Évaluer cette règle"
                        aria-label={`Évaluer ${zone.name}`}
                        className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center disabled:opacity-40"
                      >
                        <MorphIcon icon={RefreshCw} size={12} reducedMotion="user" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onToggleZone(zone.id, !zone.enabled)}
                        title={zone.enabled ? 'Mettre en pause' : 'Activer'}
                        aria-label={zone.enabled ? `Mettre en pause ${zone.name}` : `Activer ${zone.name}`}
                        className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-slate-200 flex items-center justify-center"
                      >
                        <MorphIcon icon={zone.enabled ? Pause : Play} size={12} reducedMotion="user" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteZone(zone.id)}
                        title="Supprimer"
                        aria-label={`Supprimer ${zone.name}`}
                        className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 flex items-center justify-center"
                      >
                        <MorphIcon icon={Trash2} size={12} reducedMotion="user" />
                      </button>
                    </div>
                  </div>

                  {zone.lastSummary && (
                    <p className="text-[10.5px] text-slate-200/90 bg-black/25 rounded-lg px-2 py-1.5 border border-white/[0.06]">
                      {zone.lastSummary}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);
