import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODEL_FAST,
  MODEL_STANDARD,
  buildAssistantRequestConfig,
  extractGroundingSources,
  normalizeAssistantMode,
  sanitizeChatHistory,
} from './aiAssistant.ts';

test('normalizeAssistantMode maps valid modes and falls back to standard', () => {
  assert.equal(normalizeAssistantMode('fast'), 'fast');
  assert.equal(normalizeAssistantMode('search'), 'search');
  assert.equal(normalizeAssistantMode('maps'), 'maps');
  assert.equal(normalizeAssistantMode('unknown'), 'standard');
  assert.equal(normalizeAssistantMode(null), 'standard');
});

test('buildAssistantRequestConfig routes models and never combines googleMaps with googleSearch', () => {
  const fastCfg = buildAssistantRequestConfig('fast');
  assert.equal(fastCfg.model, MODEL_FAST);
  assert.equal(fastCfg.config.tools, undefined);

  const searchCfg = buildAssistantRequestConfig('search');
  assert.equal(searchCfg.model, MODEL_STANDARD);
  assert.deepEqual(searchCfg.config.tools, [{ googleSearch: {} }]);
  assert.equal(searchCfg.config.responseMimeType, undefined);

  const mapsCfg = buildAssistantRequestConfig('maps', {
    placeName: 'Barrage Al Massira',
    latitude: 32.46,
    longitude: -7.52,
  });
  assert.equal(mapsCfg.model, MODEL_STANDARD);
  assert.deepEqual(mapsCfg.config.tools, [{ googleMaps: {} }]);
  assert.equal(mapsCfg.config.responseMimeType, undefined);
  assert.deepEqual(mapsCfg.config.toolConfig, {
    retrievalConfig: {
      latLng: { latitude: 32.46, longitude: -7.52 },
    },
  });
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
