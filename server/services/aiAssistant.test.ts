import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODEL_FAST,
  MODEL_STANDARD,
  buildAssistantRequestConfig,
  extractGroundingSources,
  formatAssistantErrorMessage,
  normalizeAssistantMode,
  resolveEffectiveAssistantMode,
  sanitizeChatHistory,
} from './aiAssistant.ts';

test('normalizeAssistantMode maps valid modes and falls back to standard', () => {
  assert.equal(normalizeAssistantMode('fast'), 'fast');
  assert.equal(normalizeAssistantMode('search'), 'search');
  assert.equal(normalizeAssistantMode('maps'), 'maps');
  assert.equal(normalizeAssistantMode('unknown'), 'standard');
  assert.equal(normalizeAssistantMode(null), 'standard');
});

test('resolveEffectiveAssistantMode routes unified standard queries cleanly to maps, search, or standard', () => {
  assert.equal(
    resolveEffectiveAssistantMode('standard', 'Quels sont les principaux barrages, lacs, rivières ou stations hydrauliques à proximité de cette zone ?'),
    'maps'
  );
  assert.equal(
    resolveEffectiveAssistantMode('standard', 'Quelles sont les dernières actualités hydrologiques et niveaux de sécheresse autour de cette zone ?'),
    'search'
  );
  assert.equal(
    resolveEffectiveAssistantMode('standard', "Propose un plan concret de gestion et d'irrigation sur 7 jours adapté au bilan hydrique actuel de cette zone."),
    'standard'
  );
  assert.equal(
    resolveEffectiveAssistantMode('fast', 'Quels barrages à proximité ?'),
    'fast'
  );
});

test('buildAssistantRequestConfig routes models, omits deprecated Gemini 4 params, and never combines googleMaps with googleSearch', () => {
  const stdCfg = buildAssistantRequestConfig('standard');
  assert.equal(stdCfg.model, MODEL_STANDARD);
  assert.equal(stdCfg.config.temperature, undefined);
  assert.equal(stdCfg.config.maxOutputTokens, undefined);

  const fastCfg = buildAssistantRequestConfig('fast');
  assert.equal(fastCfg.model, MODEL_FAST);
  assert.equal(fastCfg.config.tools, undefined);

  const searchCfg = buildAssistantRequestConfig('search');
  assert.equal(searchCfg.model, MODEL_STANDARD);
  assert.deepEqual(searchCfg.config.tools, [{ googleSearch: {} }]);
  assert.equal(searchCfg.config.responseMimeType, undefined);
  assert.equal(searchCfg.config.temperature, undefined);

  const mapsCfg = buildAssistantRequestConfig('maps', {
    placeName: 'Barrage Al Massira',
    latitude: 32.46,
    longitude: -7.52,
  });
  assert.equal(mapsCfg.model, MODEL_STANDARD);
  assert.deepEqual(mapsCfg.config.tools, [{ googleMaps: {} }]);
  assert.equal(mapsCfg.config.responseMimeType, undefined);
  assert.equal(mapsCfg.config.temperature, undefined);
  assert.deepEqual(mapsCfg.config.toolConfig, {
    retrievalConfig: {
      latLng: { latitude: 32.46, longitude: -7.52 },
    },
  });

  assert.match(
    formatAssistantErrorMessage(new Error('Unexpected token <, <!doctype html is not valid JSON')),
    /temporairement indisponible/i
  );
  assert.match(formatAssistantErrorMessage(new Error('429 RESOURCE_EXHAUSTED')), /Quota Gemini/i);
  assert.match(
    formatAssistantErrorMessage(new Error('{"error":{"code":401,"message":"API key not valid.","status":"UNAUTHENTICATED"}}')),
    /Settings > Secrets/i
  );
  assert.match(
    formatAssistantErrorMessage(new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}')),
    /pic de demande temporaire/i
  );
});

test('extractGroundingSources deduplicates web and maps chunks and preserves review snippets', () => {
  const extracted = extractGroundingSources({
    webSearchQueries: ['niveau barrage al massira 2026'],
    groundingChunks: [
      { web: { uri: 'https://example.org/hydro', title: 'Bulletin Hydrologique' } },
      { web: { uri: 'https://example.org/hydro', title: 'Duplicate' } },
      {
        maps: {
          uri: 'https://maps.google.com/?cid=12345',
          title: 'Barrage Al Massira',
          placeAnswerSources: {
            reviewSnippets: [{ content: 'Grand réservoir hydroélectrique sur l’Oum Er-Rbia.' }],
          },
        },
      },
    ],
  });

  assert.deepEqual(extracted.searchQueries, ['niveau barrage al massira 2026']);
  assert.equal(extracted.sources.length, 2);
  assert.equal(extracted.sources[0].type, 'web');
  assert.equal(extracted.sources[0].title, 'Bulletin Hydrologique');
  assert.equal(extracted.sources[1].type, 'maps');
  assert.equal(extracted.sources[1].title, 'Barrage Al Massira');
  assert.match(extracted.sources[1].snippet || '', /Oum Er-Rbia/);
});

test('sanitizeChatHistory trims, validates roles, and bounds turn count', () => {
  const turns = Array.from({ length: 25 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'model',
    text: `  Message ${i}  `,
  }));
  const cleaned = sanitizeChatHistory([...turns, { role: 'system', text: 'bad' }, { role: 'user', text: '   ' }], 10);
  assert.equal(cleaned.length, 10);
  assert.equal(cleaned[0].text, 'Message 15');
  assert.equal(cleaned[9].text, 'Message 24');
});
