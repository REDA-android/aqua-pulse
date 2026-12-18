import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAgentBridgeStoresForTest,
  drainPendingActions,
  enqueueAgentActions,
  getAgentState,
  getOrbisAgentManifest,
  normalizeAgentSessionId,
  sanitizeAgentState,
  upsertAgentState,
  validateAndBuildAction,
} from './agentBridge.ts';

test('validateAndBuildAction enforces coordinate, spectral, basemap, and tab constraints', () => {
  const fly = validateAndBuildAction({
    type: 'fly_to',
    latitude: 31.63,
    longitude: -7.99,
    placeName: 'Marrakech',
  });
  assert.equal(fly.type, 'fly_to');
  if (fly.type === 'fly_to') {
    assert.equal(fly.latitude, 31.63);
    assert.equal(fly.longitude, -7.99);
    assert.equal(fly.placeName, 'Marrakech');
    assert.equal(fly.analyze, true);
  }

  assert.throws(() => validateAndBuildAction({ type: 'fly_to', latitude: 95, longitude: 0 }));
  assert.throws(() => validateAndBuildAction({ type: 'set_basemap', basemap: 'unknown' }));
  assert.throws(() => validateAndBuildAction({ type: 'open_tab', tab: 'secret' }));
  assert.throws(() =>
    validateAndBuildAction({ type: 'apply_spectral_index', index: 'bad/index!!' })
  );

  const spec = validateAndBuildAction({
    type: 'apply_spectral_index',
    index: 'ndvi',
    scope: 'zone',
  });
  assert.equal(spec.type, 'apply_spectral_index');
  if (spec.type === 'apply_spectral_index') {
    assert.equal(spec.index, 'NDVI');
    assert.equal(spec.scope, 'zone');
  }
});

test('upsertAgentState and action queue route actions cleanly to active session', () => {
  clearAgentBridgeStoresForTest();

  const saved = upsertAgentState({
    sessionId: 'sess_orbis_1',
    selectedCoords: { lat: 35.68, lon: 139.69, name: 'Tokyo' },
    basemap: 'apple4k',
    viewMode: '3d',
    activeSpectralIndex: 'ndvi',
    activeTab: 'assistant',
  });
  assert.equal(saved.sessionId, 'sess_orbis_1');
  assert.equal(saved.activeSpectralIndex, 'NDVI');
  assert.equal(getAgentState('sess_orbis_1')?.selectedCoords?.name, 'Tokyo');

  // Calling with 'default' resolves to latest active browser session when present
  const queued = enqueueAgentActions('default', [
    { type: 'set_view_mode', viewMode: '3d' },
    { type: 'open_tab', tab: 'satellite' },
  ]);
  assert.equal(queued.length, 2);

  const drained = drainPendingActions('sess_orbis_1');
  assert.equal(drained.actions.length, 2);
  assert.equal(drained.actions[0].type, 'set_view_mode');

  // Queue should now be empty
  assert.equal(drainPendingActions('sess_orbis_1').actions.length, 0);
});

test('sanitizeAgentState and normalizeAgentSessionId clamp untrusted inputs', () => {
  assert.equal(normalizeAgentSessionId('abc../123!@#'), 'abc123');
  const sanitized = sanitizeAgentState({
    sessionId: 'ui_main',
    basemap: 'invalid',
    viewMode: 'invalid',
    activeSpectralIndex: '$$bad',
    activeTab: 'bogus',
  });
  assert.equal(sanitized.basemap, 'apple4k');
  assert.equal(sanitized.viewMode, '2d');
  assert.equal(sanitized.activeSpectralIndex, 'NDWI');
  assert.equal(sanitized.activeTab, 'telemetry');

  const manifest = getOrbisAgentManifest();
  assert.equal(manifest.app, 'Orbis');
  assert.equal(manifest.sdk.python_agent, 'agents/orbis_agent.py');
});
