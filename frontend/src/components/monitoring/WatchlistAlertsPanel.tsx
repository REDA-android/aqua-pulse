import React, { useEffect, useState } from 'react';
import { Button } from 'glisse';
import { MorphIcon } from 'morphicons/react';
import {
  BellRing,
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
        <div className="orbis-section p-3.5 space-y-2.5">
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
                className="h-6 px-1.5 rounded-md bg-white/[0.05] border border-white/[0.09] text-[10px] text-white"
              >
                <option value={0} className="bg-slate-900 text-white">Manuel</option>
                <option value={5} className="bg-slate-900 text-white">5 min</option>
                <option value={15} className="bg-slate-900 text-white">15 min</option>
              </select>
            </label>
          </div>
        </div>

        {/* Create New Rule Form */}
        <form onSubmit={handleSubmit} className="orbis-section p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-[11px] font-bold text-white">Nouvelle règle de seuil</h4>
            <span className="text-[10px] font-mono text-sky-300 tabular-nums">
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
              className="w-full h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400/60"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 block">Indicateur</span>
              <select
                aria-label="Indicateur surveillé"
                value={metric}
                onChange={(e) => handleMetricChange(e.target.value as WatchMetric)}
                className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs text-white focus:outline-none focus:border-sky-400/60"
              >
                <option value="hydric_risk" className="bg-slate-900 text-white">Aléa terrain &amp; sol (/100)</option>
                <option value="spectral_index" className="bg-slate-900 text-white">Indice spectral STAC</option>
                <option value="spectral_zscore" className="bg-slate-900 text-white">Anomalie Z-score (σ)</option>
                <option value="soil_wetness" className="bg-slate-900 text-white">Humidité sol (%)</option>
                <option value="temp_max_c" className="bg-slate-900 text-white">Température max 7j (°C)</option>
                <option value="precip_7d_mm" className="bg-slate-900 text-white">Pluie cumulée 7j (mm)</option>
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
                  className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs font-mono text-white"
                />
              </label>
            ) : (
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 block">Criticité</span>
                <select
                  aria-label="Niveau de criticité de l'alerte"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as WatchSeverity)}
                  className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs text-white"
                >
                  <option value="info" className="bg-slate-900 text-white">Info</option>
                  <option value="warning" className="bg-slate-900 text-white">Alerte</option>
                  <option value="critical" className="bg-slate-900 text-white">Critique</option>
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
                className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs text-white"
              >
                <option value="lt" className="bg-slate-900 text-white">&lt; inférieur</option>
                <option value="lte" className="bg-slate-900 text-white">≤ inf. ou égal</option>
                <option value="gt" className="bg-slate-900 text-white">&gt; supérieur</option>
                <option value="gte" className="bg-slate-900 text-white">≥ sup. ou égal</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 block">Seuil</span>
              <input
                type="number"
                step="any"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="w-full h-8 px-2 rounded-lg bg-white/[0.04] border border-white/[0.09] text-xs font-mono text-white"
              />
            </label>

            <div className="flex items-end">
              <Button
                type="submit"
                variant="glass"
                tint="#38bdf8"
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
          <div className="orbis-section p-5 text-center text-xs text-slate-400">
            Aucune zone surveillée. Ajoutez une règle ci-dessus pour déclencher des alertes automatiques.
          </div>
        ) : (
          <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
            {watchedZones.map((zone) => {
              const isAlert = zone.enabled && zone.lastTriggered === true;
              const isOk = zone.enabled && zone.lastTriggered === false;
              const statusMeta = !zone.enabled
                ? { label: 'En pause', textCls: 'text-slate-400', dotCls: 'bg-slate-500' }
                : isAlert
                ? { label: 'ALERTE', textCls: 'text-rose-300', dotCls: 'bg-rose-400' }
                : isOk
                ? { label: 'NORMAL', textCls: 'text-emerald-300', dotCls: 'bg-emerald-400' }
                : { label: 'EN ATTENTE', textCls: 'text-sky-300', dotCls: 'bg-sky-400' };

              return (
                <div
                  key={zone.id}
                  data-testid="watched-zone-card"
                  className={`p-3.5 space-y-2 ${isAlert ? 'bg-rose-500/[0.05]' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${statusMeta.textCls}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotCls}`} />
                          <span>{statusMeta.label}</span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          · {zone.storageSource === 'cloud' ? 'Cloud' : 'Local'}
                        </span>
                      </div>
                      <h5 className="text-xs font-bold text-white truncate mt-1">{zone.name}</h5>
                      <p className="text-[10.5px] text-slate-300 font-mono tabular-nums">
                        {formatWatchMetricLabel(zone.metric, zone.spectralIndex)}{' '}
                        {formatWatchOperator(zone.operator)} {zone.threshold}
                      </p>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onJumpToZone(zone.latitude, zone.longitude, zone.name)}
                        title="Voir sur la carte"
                        aria-label={`Centrer la carte sur ${zone.name}`}
                        className="w-7 h-7 rounded-lg hover:bg-sky-500/20 text-sky-300 flex items-center justify-center transition-colors"
                      >
                        <MorphIcon icon={MapPin} size={12} reducedMotion="user" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onEvaluateOne(zone)}
                        disabled={evaluating}
                        title="Évaluer cette règle"
                        aria-label={`Évaluer ${zone.name}`}
                        className="w-7 h-7 rounded-lg hover:bg-emerald-500/20 text-emerald-300 flex items-center justify-center disabled:opacity-40 transition-colors"
                      >
                        <MorphIcon icon={RefreshCw} size={12} reducedMotion="user" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onToggleZone(zone.id, !zone.enabled)}
                        title={zone.enabled ? 'Mettre en pause' : 'Activer'}
                        aria-label={zone.enabled ? `Mettre en pause ${zone.name}` : `Activer ${zone.name}`}
                        className="w-7 h-7 rounded-lg hover:bg-white/[0.1] text-slate-200 flex items-center justify-center transition-colors"
                      >
                        <MorphIcon icon={zone.enabled ? Pause : Play} size={12} reducedMotion="user" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteZone(zone.id)}
                        title="Supprimer"
                        aria-label={`Supprimer ${zone.name}`}
                        className="w-7 h-7 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-200 flex items-center justify-center transition-colors"
                      >
                        <MorphIcon icon={Trash2} size={12} reducedMotion="user" />
                      </button>
                    </div>
                  </div>

                  {zone.lastSummary && (
                    <p className="text-[11px] text-slate-300 border-l border-white/[0.14] pl-2.5">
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
