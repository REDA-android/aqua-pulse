import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterNewAgentActions,
  formatAgentActionLabel,
  formatAgentToolLabel,
} from './agentActions.ts';

test('formatAgentActionLabel and formatAgentToolLabel render French action/step summaries', () => {
  assert.equal(
    formatAgentActionLabel({
      id: '1',
      createdAt: 1,
      type: 'fly_to',
      latitude: 31.63,
      longitude: -7.99,
      placeName: 'Marrakech',
    }),
    'Carte → Marrakech'
  );
  assert.equal(
    formatAgentActionLabel({
      id: '2',
      createdAt: 1,
      type: 'apply_spectral_index',
      index: 'NDVI',
    }),
    'Indice NDVI'
  );
  assert.equal(
    formatAgentToolLabel({
      id: 's1',
      tool: 'control_orbis_ui',
      status: 'completed',
      summary: 'Vue 3D',
      durationMs: 12,
    }),
    'Action interface'
  );
});

test('filterNewAgentActions deduplicates action IDs cleanly', () => {
  const seen = new Set<string>();
  const batch1 = filterNewAgentActions(
    [
      { id: 'a1', createdAt: 1, type: 'set_view_mode', viewMode: '3d' },
      { id: 'a2', createdAt: 2, type: 'open_tab', tab: 'satellite' },
    ],
    seen
  );
  assert.equal(batch1.length, 2);

  const batch2 = filterNewAgentActions(
    [
      { id: 'a2', createdAt: 2, type: 'open_tab', tab: 'satellite' },
      { id: 'a3', createdAt: 3, type: 'reset_zone' },
    ],
    seen
  );
  assert.equal(batch2.length, 1);
  assert.equal(batch2[0].id, 'a3');
});
