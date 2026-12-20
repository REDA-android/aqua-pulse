import test from 'node:test';
import assert from 'node:assert/strict';
import { isModuleImportError } from './lazyWithRetry.ts';

test('isModuleImportError detects Safari, Chrome, and Firefox stale dynamic import errors', () => {
  assert.equal(isModuleImportError(new TypeError('Importing a module script failed.')), true);
  assert.equal(
    isModuleImportError(new TypeError('Failed to fetch dynamically imported module: https://example.com/a.js')),
    true
  );
  assert.equal(
    isModuleImportError(new Error('error loading dynamically imported module: /chunk.js')),
    true
  );
  assert.equal(isModuleImportError(new Error('Loading chunk 42 failed.')), true);
  assert.equal(isModuleImportError(new Error('Normal runtime exception')), false);
});
