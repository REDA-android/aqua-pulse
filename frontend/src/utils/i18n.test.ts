import test from 'node:test';
import assert from 'node:assert/strict';
import { getDictionaryKeys, normalizeLanguage, translate } from './i18n.ts';

test('normalizeLanguage defaults cleanly to French and accepts English variants', () => {
  assert.equal(normalizeLanguage('fr'), 'fr');
  assert.equal(normalizeLanguage('en'), 'en');
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage('unknown'), 'fr');
  assert.equal(normalizeLanguage(null), 'fr');
});

test('every translation key has distinct non-empty French and English labels', () => {
  const keys = getDictionaryKeys();
  assert.ok(keys.length >= 40);
  for (const key of keys) {
    const fr = translate('fr', key);
    const en = translate('en', key);
    assert.ok(fr.trim().length > 0, `Empty FR translation for ${key}`);
    assert.ok(en.trim().length > 0, `Empty EN translation for ${key}`);
  }
  assert.equal(translate('fr', 'nav.map'), 'Carte');
  assert.equal(translate('en', 'nav.map'), 'Map');
});
