import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgentFallbackSummary,
  buildOrbisAgentSystemInstruction,
  buildOrbisAgentTools,
  extractInteractionText,
  MODEL_AGENT_PRIMARY,
  shouldFallbackAgentModel,
  withTimeout,
} from './orbisAgentRunner.ts';

test('buildOrbisAgentTools declares complete Orbis geospatial and UI control tools', () => {
  const tools = buildOrbisAgentTools();
  const names = tools.map((t) => t.name);
  assert.deepEqual(names, [
    'get_live_app_state',
    'geocode_place',
    'analyze_zone',
    'fetch_earth_science',
    'search_spectral_indices',
    'control_orbis_ui',
  ]);
  for (const tool of tools) {
    assert.equal(tool.type, 'function');
    assert.ok(tool.description.length > 10);
  }
});

test('extractInteractionText concatenates model_output and text steps cleanly and ignores function calls', () => {
  const extracted = extractInteractionText([
    { type: 'function_call', id: '1', name: 'geocode_place', arguments: { query: 'Marrakech' } },
    { type: 'model_output', content: [{ type: 'text', text: 'Analyse terminée pour Marrakech.' }] },
    { type: 'text', text: 'Indice NDVI appliqué.' },
  ]);
  assert.equal(extracted, 'Analyse terminée pour Marrakech.\n\nIndice NDVI appliqué.');
  assert.equal(extractInteractionText([]), '');
});

test('buildOrbisAgentSystemInstruction embeds live coordinate context when provided', () => {
  const instr = buildOrbisAgentSystemInstruction({
    placeName: 'Ouarzazate',
    latitude: 30.92,
    longitude: -6.91,
    spectralIndex: 'NDVI',
  });
  assert.match(instr, /Orbis/);
  assert.match(instr, /Ouarzazate/);
  assert.match(instr, /30\.9200, -6\.9100/);
  assert.match(instr, /NDVI/);
});

test('shouldFallbackAgentModel triggers on 429 quota or 503 overload and preserves auth failures', () => {
  assert.equal(shouldFallbackAgentModel(new Error('Rate limit exceeded (429 too_many_requests)')), true);
  assert.equal(shouldFallbackAgentModel(new Error('503 model overloaded')), true);
  assert.equal(shouldFallbackAgentModel(new Error('401 API_KEY_INVALID')), false);
});

test('MODEL_AGENT_PRIMARY uses fast flash-lite tier and withTimeout enforces hard wall-clock deadlines', async () => {
  assert.equal(MODEL_AGENT_PRIMARY, 'gemini-3.5-flash-lite');
  const fast = await withTimeout(Promise.resolve('ok'), 200, 'test fast');
  assert.equal(fast, 'ok');

  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 60, 'test hung'),
    /Délai dépassé/
  );

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 500, 'test aborted', ac.signal),
    /annulée/
  );
});

test('buildAgentFallbackSummary formats completed steps cleanly when synthesis hits deadline', () => {
  const empty = buildAgentFallbackSummary([], []);
  assert.match(empty, /délai imparti/);

  const populated = buildAgentFallbackSummary(
    [
      { id: '1', tool: 'geocode_place', status: 'completed', summary: 'Marrakech (31.63, -7.99)', durationMs: 40 },
      { id: '2', tool: 'control_orbis_ui', status: 'completed', summary: 'Carte → Marrakech · Vue 3D', durationMs: 1 },
    ],
    []
  );
  assert.match(populated, /Marrakech/);
  assert.match(populated, /control_orbis_ui/);
});
