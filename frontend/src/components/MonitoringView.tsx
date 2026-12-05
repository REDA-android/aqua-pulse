import React, { useMemo, useState } from 'react';
import { SegmentedControl } from 'glisse';
import {
  AoiDrawMode,
  AoiPolygon,
  BiDateCompareState,
  WatchedZoneDoc,
  WatchMetric,
  WatchOperator,
  WatchSeverity,
} from '../types';
import { MultiDateSeriesPanel } from './monitoring/MultiDateSeriesPanel';
import { AoiZonalPanel } from './monitoring/AoiZonalPanel';
import { WatchDraftPrefill, WatchlistAlertsPanel } from './monitoring/WatchlistAlertsPanel';
import { countActiveTriggeredAlerts } from '../utils/watchlistStore';

export type MonitoringSubTab = 'series' | 'aoi' | 'alerts';

interface Props {
  subTab: MonitoringSubTab;
  onChangeSubTab: (sub: MonitoringSubTab) => void;
  targetCoords: { lat: number; lon: number; name?: string };
  activeSpectralIndex: string;
  biDateCompare: BiDateCompareState | null;
  onActivateBiDateCompare: (compare: BiDateCompareState | null) => void;
  aoiDrawMode: AoiDrawMode;
  onChangeAoiDrawMode: (mode: AoiDrawMode) => void;
  activeAoi: AoiPolygon | null;
  onChangeAoi: (aoi: AoiPolygon | null) => void;
  onImportGeoJsonFile: (file: File) => void;
  isSignedIn: boolean;
  watchedZones: WatchedZoneDoc[];
  evaluatingAlerts: boolean;
  autoPollMinutes: number;
  onChangeAutoPollMinutes: (mins: number) => void;
  onCreateWatchRule: (input: {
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
  onEvaluateAllAlerts: () => Promise<void>;
  onEvaluateOneAlert: (zone: WatchedZoneDoc) => Promise<void>;
  onToggleWatchZone: (zoneId: string, enabled: boolean) => Promise<void>;
  onDeleteWatchZone: (zoneId: string) => Promise<void>;
  onJumpToZone: (lat: number, lon: number, name: string) => void;
}

export const MonitoringView: React.FC<Props> = React.memo(
  ({
    subTab,
    onChangeSubTab,
    targetCoords,
    activeSpectralIndex,
    biDateCompare,
    onActivateBiDateCompare,
    aoiDrawMode,
    onChangeAoiDrawMode,
    activeAoi,
    onChangeAoi,
    onImportGeoJsonFile,
    isSignedIn,
    watchedZones,
    evaluatingAlerts,
    autoPollMinutes,
    onChangeAutoPollMinutes,
    onCreateWatchRule,
    onEvaluateAllAlerts,
    onEvaluateOneAlert,
    onToggleWatchZone,
    onDeleteWatchZone,
    onJumpToZone,
  }) => {
    const [watchPrefill, setWatchPrefill] = useState<WatchDraftPrefill | null>(null);
    const activeAlertCount = useMemo(
      () => countActiveTriggeredAlerts(watchedZones),
      [watchedZones]
    );

    const subTabItems = useMemo(
      () => [
        { value: 'series', label: 'Séries' },
        { value: 'aoi', label: activeAoi ? 'AOI •' : 'AOI' },
        {
          value: 'alerts',
          label: activeAlertCount > 0 ? `Alertes (${activeAlertCount})` : 'Alertes',
        },
      ],
      [activeAoi, activeAlertCount]
    );

    const handleCreateAlertFromAoi = (
      aoi: AoiPolygon,
      indexCode: string,
      meanVal: number | null
    ) => {
      setWatchPrefill({
        name: aoi.name,
        latitude: aoi.centroid.lat,
        longitude: aoi.centroid.lon,
        metric: 'spectral_index',
        spectralIndex: indexCode,
        threshold: meanVal !== null ? Number((meanVal - 0.08).toFixed(2)) : 0.15,
        aoiAreaKm2: aoi.areaKm2,
        aoiBbox: aoi.bbox,
      });
      onChangeSubTab('alerts');
    };

    return (
      <div className="space-y-3" data-testid="monitoring-view">
        <div className="aq-cqi-host">
          <SegmentedControl
            size="sm"
            items={subTabItems}
            value={subTab}
            onValueChange={(val) => onChangeSubTab(val as MonitoringSubTab)}
            aria-label="Sous-modules de veille géospatiale"
            className="aq-seg-3"
          />
        </div>

        {subTab === 'series' && (
          <MultiDateSeriesPanel
            targetCoords={targetCoords}
            activeSpectralIndex={activeSpectralIndex}
            biDateCompare={biDateCompare}
            onActivateBiDateCompare={onActivateBiDateCompare}
          />
        )}

        {subTab === 'aoi' && (
          <AoiZonalPanel
            targetCoords={targetCoords}
            activeSpectralIndex={activeSpectralIndex}
            aoiDrawMode={aoiDrawMode}
            onChangeAoiDrawMode={onChangeAoiDrawMode}
            activeAoi={activeAoi}
            onChangeAoi={onChangeAoi}
            onImportGeoJsonFile={onImportGeoJsonFile}
            onCreateAlertFromAoi={handleCreateAlertFromAoi}
          />
        )}

        {subTab === 'alerts' && (
          <WatchlistAlertsPanel
            targetCoords={targetCoords}
            activeSpectralIndex={activeSpectralIndex}
            activeAoi={activeAoi}
            prefill={watchPrefill}
            onConsumePrefill={() => setWatchPrefill(null)}
            isSignedIn={isSignedIn}
            watchedZones={watchedZones}
            evaluating={evaluatingAlerts}
            autoPollMinutes={autoPollMinutes}
            onChangeAutoPollMinutes={onChangeAutoPollMinutes}
            onCreateRule={onCreateWatchRule}
            onEvaluateAll={onEvaluateAllAlerts}
            onEvaluateOne={onEvaluateOneAlert}
            onToggleZone={onToggleWatchZone}
            onDeleteZone={onDeleteWatchZone}
            onJumpToZone={onJumpToZone}
          />
        )}
      </div>
    );
  }
);
