import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEvaluationResultsToZones,
  countActiveTriggeredAlerts,
  defaultThresholdForMetric,
  mergeWatchedZones,
} from './watchlistStore';
import type { WatchedZoneDoc } from '../types';

test('mergeWatchedZones deduplicates IDs preferring cloud over local and sorts newest first', () => {
  const local: WatchedZoneDoc[] = [
    {
      id: 'z1',
      ownerId: 'local',
      name: 'Barrage Local',
      latitude: 31.6,
      longitude: -8.0,
      metric: 'hydric_risk',
      operator: 'gte',
      threshold: 60,
      severity: 'warning',
      enabled: true,
      updatedAtMs: 1000,
    },
    {
      id: 'z2',
      ownerId: 'local',
      name: 'Lac Local Only',
      latitude: 32.1,
      longitude: -7.5,
      metric: 'spectral_index',
      spectralIndex: 'NDWI',
      operator: 'lt',
      threshold: 0.1,
      severity: 'critical',
      enabled: true,
      updatedAtMs: 3000,
    },
  ];

  const cloud: WatchedZoneDoc[] = [
    {
      id: 'z1',
      ownerId: 'uid_abc',
      name: 'Barrage Cloud',
      latitude: 31.6,
      longitude: -8.0,
      metric: 'hydric_risk',
      operator: 'gte',
      threshold: 65,
      severity: 'critical',
      enabled: true,
      updatedAtMs: 2000,
    },
  ];

  const merged = mergeWatchedZones(cloud, local);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'z2');
  assert.equal(merged[1].id, 'z1');
  assert.equal(merged[1].name, 'Barrage Cloud');
  assert.equal(merged[1].storageSource, 'cloud');
});

test('applyEvaluationResultsToZones updates triggered state and active alert counter accurately', () => {
  const base: WatchedZoneDoc[] = [
    {
      id: 'a',
      ownerId: 'local',
      name: 'Zone A',
      latitude: 31.6,
      longitude: -8.0,
      metric: 'hydric_risk',
      operator: 'gte',
      threshold: 50,
      severity: 'critical',
      enabled: true,
      updatedAtMs: 1000,
    },
    {
      id: 'b',
      ownerId: 'local',
      name: 'Zone B (paused)',
      latitude: 33.5,
      longitude: -7.6,
      metric: 'temp_max_c',
      operator: 'gte',
      threshold: 35,
      severity: 'warning',
      enabled: false,
      updatedAtMs: 1000,
    },
  ];

  const updated = applyEvaluationResultsToZones(base, [
    {
      id: 'a',
      ok: true,
      triggered: true,
      measured_value: 74,
      unit: '/100',
      evaluated_at: '2026-04-12T10:00:00.000Z',
      summary: 'Indice terrain & aléas = 74/100',
    },
    {
      id: 'b',
      ok: true,
      triggered: true,
      measured_value: 39,
      unit: '°C',
      evaluated_at: '2026-04-12T10:00:00.000Z',
      summary: 'T° max = 39°C',
    },
  ]);

  assert.equal(updated[0].lastTriggered, true);
  assert.equal(updated[0].lastValue, 74);
  assert.equal(countActiveTriggeredAlerts(updated), 1);
  assert.equal(defaultThresholdForMetric('spectral_zscore').threshold, -1.5);
});
