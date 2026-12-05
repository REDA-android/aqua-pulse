import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInlineMarkdown, parseMarkdownBlocks } from './markdownParser.ts';

test('parseInlineMarkdown formats bold, inline code, and italic without raw symbols', () => {
  const tokens = parseInlineMarkdown(
    'Suivi du **NDWI (Sentinel-2)** sur (`31.6300, -7.9900`) en mode *continu*.'
  );
  assert.deepEqual(tokens, [
    { type: 'text', value: 'Suivi du ' },
    { type: 'bold', value: 'NDWI (Sentinel-2)' },
    { type: 'text', value: ' sur (' },
    { type: 'code', value: '31.6300, -7.9900' },
    { type: 'text', value: ') en mode ' },
    { type: 'italic', value: 'continu' },
    { type: 'text', value: '.' },
  ]);
});

test('parseMarkdownBlocks parses Gemini headings, bold titles, bullet lists, and paragraphs cleanly', () => {
  const sample = [
    '**Diagnostic opérationnel — Zone 31.6300, -7.9900**',
    'Suivi spatial du **NDWI** sur (`31.6300, -7.9900`).',
    '',
    '### Plan de gestion et d’irrigation sur 7 jours',
    '',
    '* **Jours 1–2 :** Zonage et audit',
    '* **Jours 3–5 :** Irrigation fractionnée',
  ].join('\n');

  const blocks = parseMarkdownBlocks(sample);
  assert.equal(blocks.length, 4);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'heading');
  assert.equal(blocks[3].type, 'bullet-list');
  if (blocks[3].type === 'bullet-list') {
    assert.equal(blocks[3].items.length, 2);
    assert.equal(blocks[3].items[0][0].type, 'bold');
    assert.equal(blocks[3].items[0][0].value, 'Jours 1–2 :');
  }
});

test('parseMarkdownBlocks preserves sequential 1, 2, 3 numbering across blank-line separated sections', () => {
  const brief = [
    '1. Diagnostic (Rabat) : Stress faible.',
    '',
    '2. Projection WeatherNext à 7 jours : Bilan équilibré.',
    '',
    '3. Actions terrain prioritaires :',
    '- Action A',
    '- Action B',
  ].join('\n');

  const blocks = parseMarkdownBlocks(brief);
  const ordered = blocks.filter((b) => b.type === 'ordered-list');
  assert.equal(ordered.length, 3);
  assert.deepEqual(
    ordered.map((b) => (b.type === 'ordered-list' ? b.start : 0)),
    [1, 2, 3]
  );
});

